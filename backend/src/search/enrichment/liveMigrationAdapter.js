'use strict';

/**
 * Controlled Live Mongoose Migration Adapter (Phase 3.3B)
 *
 * Security, Metadata-Only & Resource Safety Guarantees:
 * - Dedicated migration credentials (`JESFI_MIGRATION_MONGODB_URI`) ONLY — never reuses
 *   production `MONGODB_URI`, never loads `.env`, never reuses read-only `JESFI_AUDIT_MONGODB_URI`.
 * - Exact cluster hostname (`cluster0.hxkq0ai.mongodb.net`) and database (`test`) verification.
 * - Requires a fresh, verified Extended-JSON backup manifest (`isComplete: true`, matching
 *   cluster/DB/collection, valid SHA-256, non-stale age) before permitting live writes.
 * - Explicit field-level write firewall: ONLY `$set`/`$unset` on `searchMeta` / `searchMeta.*`
 *   permitted; blocks `replaceOne`, bulk overwrites, pricing, stock, availability, shop/town,
 *   and `catalogSource` modifications even if DB role is collection-scoped `readWrite`.
 * - Conservative M0/Render defaults (`autoIndex: false`, `autoCreate: false`, `autoSearchIndex: false`,
 *   `bufferCommands: false`, `maxPoolSize: 2`, bounded `maxTimeMS`, sequential operations).
 */

const fs = require('fs');
const mongoose = require('mongoose');
const {
  verifyExpectedClusterIdentity,
  inspectUriStructureSafely,
  classifyAuditDriverError
} = require('../../../scripts/audit-catalog-search-readiness');
const {
  RECOMMENDED_MIGRATION_INDEXES,
  canTransitionRunStatus,
  validateRunDocument,
  validateJournalEntryDocument,
  getEnrichmentMigrationModels
} = require('./enrichmentMigrationModels');
const {
  PRODUCT_PROJECTION,
  PILOT_MAX_WRITES,
  CONSERVATIVE_LIVE_MAX_BATCH_SIZE,
  validateMutationSnapshotWithMongoose,
  redactTargetDbIdentity
} = require('./enrichmentMigrationService');

const EXPECTED_CLUSTER_HOST = 'cluster0.hxkq0ai.mongodb.net';
const EXPECTED_DATABASE = 'test';
const EXPECTED_PRODUCT_COLLECTION = 'products';
const DEFAULT_MAX_BACKUP_AGE_HOURS = 24;
const DEFAULT_OPERATION_TIMEOUT_MS = 10000;

const ALLOWED_PRODUCT_UPDATE_OPERATORS = new Set(['$set', '$unset']);
const ALLOWED_SEARCH_META_SUBPATHS = new Set([
  'searchMeta',
  'searchMeta.taxonomyIds',
  'searchMeta.primaryTaxonomyId',
  'searchMeta.brand',
  'searchMeta.productType',
  'searchMeta.aliases',
  'searchMeta.tags',
  'searchMeta.attributes',
  'searchMeta.taxonomyVersion',
  'searchMeta.enrichmentVersion',
  'searchMeta.inputFingerprint',
  'searchMeta.source',
  'searchMeta.confidence',
  'searchMeta.isManuallyVerified',
  'searchMeta.isStale',
  'searchMeta.staleReason',
  'searchMeta.updatedAt'
]);

/**
 * Enforces field-level metadata-only update restrictions independently of MongoDB user roles.
 * Blocks full document replacement, `$inc`/`$rename`, and ANY field outside `searchMeta`.
 */
function validateProductUpdateIsSearchMetaOnly(update) {
  if (!update || typeof update !== 'object' || Array.isArray(update)) {
    throw new Error('DISALLOWED_FIELD_MUTATION: Product update must be an atomic operator object.');
  }
  const topKeys = Object.keys(update);
  if (topKeys.length === 0) {
    throw new Error('DISALLOWED_FIELD_MUTATION: Empty Product update rejected.');
  }
  for (const op of topKeys) {
    if (!ALLOWED_PRODUCT_UPDATE_OPERATORS.has(op)) {
      throw new Error(`DISALLOWED_FIELD_MUTATION: Update operator '${op}' is forbidden during search metadata migration.`);
    }
    const payload = update[op];
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error(`DISALLOWED_FIELD_MUTATION: Invalid operator payload under '${op}'.`);
    }
    for (const fieldPath of Object.keys(payload)) {
      if (!ALLOWED_SEARCH_META_SUBPATHS.has(fieldPath)) {
        throw new Error(
          `DISALLOWED_FIELD_MUTATION: Product field '${fieldPath}' cannot be modified by metadata migration.`
        );
      }
    }
  }
  if (update.$set && update.$set.searchMeta !== undefined && update.$set.searchMeta !== null) {
    const valRes = validateMutationSnapshotWithMongoose(update.$set.searchMeta);
    if (!valRes.valid) {
      throw new Error(`DISALLOWED_FIELD_MUTATION: Invalid searchMeta payload: ${valRes.reason}`);
    }
  }
  return true;
}

/**
 * Validates that a verified backup manifest exists, is complete, matches target identity,
 * and is within allowed freshness bounds before permitting any live migration write.
 */
function validateBackupManifestForLiveMigration(
  manifestInput,
  {
    expectedDatabase = EXPECTED_DATABASE,
    expectedCollection = EXPECTED_PRODUCT_COLLECTION,
    expectedClusterFingerprint = null,
    maxAgeHours = DEFAULT_MAX_BACKUP_AGE_HOURS,
    nowFn = () => Date.now()
  } = {}
) {
  let manifest = manifestInput;
  if (typeof manifestInput === 'string' && manifestInput.trim()) {
    if (!fs.existsSync(manifestInput)) {
      throw new Error(`BACKUP_MANIFEST_MISSING: Manifest file '${manifestInput}' does not exist.`);
    }
    manifest = JSON.parse(fs.readFileSync(manifestInput, 'utf8'));
  }

  if (!manifest || typeof manifest !== 'object') {
    throw new Error('BACKUP_MANIFEST_REQUIRED: Verified backup manifest is mandatory before live migration writes.');
  }
  if (manifest?.completeness?.isComplete !== true || manifest?.completeness?.truncated || manifest?.completeness?.timedOut) {
    throw new Error('BACKUP_MANIFEST_INCOMPLETE: Backup manifest completeness check failed.');
  }
  if (manifest.database !== expectedDatabase || manifest.collection !== expectedCollection) {
    throw new Error(
      `BACKUP_TARGET_MISMATCH: Manifest (${manifest.database}.${manifest.collection}) does not match (${expectedDatabase}.${expectedCollection}).`
    );
  }
  if (
    expectedClusterFingerprint &&
    manifest.dbIdentity?.clusterFingerprintSha256 &&
    manifest.dbIdentity.clusterFingerprintSha256 !== expectedClusterFingerprint
  ) {
    throw new Error('BACKUP_CLUSTER_MISMATCH: Backup manifest cluster fingerprint does not match target cluster.');
  }
  if (!manifest.sha256 || !/^[a-f0-9]{64}$/i.test(String(manifest.sha256))) {
    throw new Error('BACKUP_CHECKSUM_INVALID: Manifest missing valid SHA-256 digest.');
  }
  if (!Number.isInteger(manifest.documentCount) || manifest.documentCount <= 0) {
    throw new Error('BACKUP_EMPTY_INVALID: Manifest documentCount must be > 0.');
  }
  const createdMs = Date.parse(manifest.createdAt || '');
  if (!Number.isFinite(createdMs)) {
    throw new Error('BACKUP_TIMESTAMP_INVALID: Manifest createdAt timestamp invalid.');
  }
  const ageHours = (nowFn() - createdMs) / (1000 * 60 * 60);
  if (ageHours < -0.25 || ageHours > maxAgeHours) {
    throw new Error(
      `BACKUP_STALE: Backup manifest age (${ageHours.toFixed(2)}h) exceeds limit (${maxAgeHours}h). Re-run verified backup.`
    );
  }
  return manifest;
}

/**
 * Validates exact cluster, DB, credential separation, backup manifest, and pilot/batch bounds.
 */
function validateControlledLiveConfig(mode, targetConfig = {}, { env = process.env, nowFn = () => Date.now() } = {}) {
  const targetUri = String(targetConfig.targetUri || '').trim();
  const uriInfo = inspectUriStructureSafely(targetUri);
  if (!uriInfo.present || uriInfo.scheme === 'invalid') {
    throw new Error('MIGRATION_URI_INVALID: Dedicated JESFI_MIGRATION_MONGODB_URI is missing or invalid.');
  }
  if (env.MONGODB_URI && targetUri === String(env.MONGODB_URI).trim()) {
    throw new Error('CREDENTIAL_SEPARATION_VIOLATION: Migration URI must NOT reuse production MONGODB_URI.');
  }
  if (env.JESFI_AUDIT_MONGODB_URI && targetUri === String(env.JESFI_AUDIT_MONGODB_URI).trim()) {
    throw new Error('CREDENTIAL_SEPARATION_VIOLATION: Migration URI must NOT reuse read-only JESFI_AUDIT_MONGODB_URI.');
  }

  const expectedCluster = targetConfig.expectedClusterHost || EXPECTED_CLUSTER_HOST;
  const clusterCheck = verifyExpectedClusterIdentity(targetUri, expectedCluster);
  if (!clusterCheck.matched) {
    throw new Error(`CLUSTER_IDENTITY_MISMATCH: ${clusterCheck.reason}`);
  }

  const expectedDb = targetConfig.expectedTargetDbName || EXPECTED_DATABASE;
  const resolvedDb = uriInfo.explicitDbInPath || uriInfo.resolvedDefaultDbName;
  if (targetConfig.targetDbName !== expectedDb || resolvedDb !== expectedDb) {
    throw new Error(
      `DATABASE_IDENTITY_MISMATCH: Expected DB '${expectedDb}', got target='${targetConfig.targetDbName}' uriDb='${resolvedDb}'.`
    );
  }

  const requiresWrite = mode === 'APPLY' || mode === 'RESUME' || mode === 'ROLLBACK';
  if (requiresWrite) {
    if (targetConfig.writeAuthorization !== 'LIVE_MIGRATION_AUTHORIZED') {
      throw new Error('WRITE_AUTHORIZATION_REQUIRED: Explicit LIVE_MIGRATION_AUTHORIZED confirmation required.');
    }
    validateBackupManifestForLiveMigration(targetConfig.backupManifest, {
      expectedDatabase: expectedDb,
      expectedCollection: EXPECTED_PRODUCT_COLLECTION,
      expectedClusterFingerprint: uriInfo.clusterFingerprintSha256,
      maxAgeHours: targetConfig.maxBackupAgeHours || DEFAULT_MAX_BACKUP_AGE_HOURS,
      nowFn
    });
    if (targetConfig.pilotMode !== false && Number(targetConfig.maxPlannedWrites || PILOT_MAX_WRITES) > PILOT_MAX_WRITES) {
      throw new Error(`PILOT_LIMIT_EXCEEDED: Pilot mode maxPlannedWrites cannot exceed ${PILOT_MAX_WRITES}.`);
    }
    if (Number(targetConfig.batchSize || 1) > CONSERVATIVE_LIVE_MAX_BATCH_SIZE) {
      throw new Error(
        `BATCH_LIMIT_EXCEEDED: Live M0 batchSize cannot exceed ${CONSERVATIVE_LIVE_MAX_BATCH_SIZE}.`
      );
    }
  }

  return {
    targetDbIdentity: redactTargetDbIdentity({ targetUri, targetDbName: expectedDb }),
    uriInfo
  };
}

/**
 * Checks read-only whether migration journal collections & recommended indexes exist
 * without ever calling createIndex or auto-creating collections.
 */
async function inspectMigrationJournalPrerequisites({ db }) {
  const cols = await db.listCollections({}, { nameOnly: true }).toArray();
  const names = cols.map((c) => c.name);
  const hasRunsCollection = names.includes('enrichment_job_runs');
  const hasJournalCollection = names.includes('enrichment_journal_entries');

  const existingIndexes = {
    enrichment_job_runs: hasRunsCollection ? (await db.collection('enrichment_job_runs').indexes()).map((i) => i.name) : [],
    enrichment_journal_entries: hasJournalCollection ? (await db.collection('enrichment_journal_entries').indexes()).map((i) => i.name) : []
  };

  const missingRecommendedIndexes = RECOMMENDED_MIGRATION_INDEXES.filter(
    (rec) => !existingIndexes[rec.collection]?.includes(rec.options.name)
  ).map((rec) => `${rec.collection}.${rec.options.name}`);

  return {
    hasRunsCollection,
    hasJournalCollection,
    existingIndexes,
    missingRecommendedIndexes,
    allPrerequisitesReady: hasRunsCollection && hasJournalCollection && missingRecommendedIndexes.length === 0
  };
}

/**
 * Wraps injected or isolated Mongoose models on a dedicated verified connection into the
 * exact persistence adapter interface consumed by `executeEnrichmentMigration` and
 * `executeEnrichmentRollback`.
 */
function createMongooseLiveMigrationAdapter({
  ProductModel,
  RunModel,
  JournalModel,
  operationTimeoutMs = DEFAULT_OPERATION_TIMEOUT_MS,
  env = process.env,
  nowFn = () => Date.now()
}) {
  if (!ProductModel || !RunModel || !JournalModel) {
    throw new Error('createMongooseLiveMigrationAdapter requires ProductModel, RunModel, and JournalModel.');
  }

  const telemetry = {
    productUpdateAttempts: 0,
    productUpdateApplied: 0,
    productUpdateConflicts: 0,
    journalWrites: 0,
    runWrites: 0,
    checkpointWrites: 0,
    cursorsOpened: 0,
    cursorsClosed: 0,
    maxBatchObserved: 0
  };

  const tagTransientIfApplicable = (err) => {
    const cls = classifyAuditDriverError(err, 'migration_db_op');
    if (cls.isNetwork || cls.isTimeout) {
      err.isTransient = true;
    }
    return err;
  };

  return {
    __isControlledLiveMigrationAdapter: true,
    telemetry,

    validateLiveAuthorization(mode, targetConfig) {
      return validateControlledLiveConfig(mode, targetConfig, { env, nowFn });
    },

    async getMaxProductId() {
      const top = await ProductModel.find({})
        .sort({ _id: -1 })
        .limit(1)
        .select('_id')
        .lean()
        .maxTimeMS(operationTimeoutMs);
      const first = Array.isArray(top) ? top[0] : null;
      return first ? first._id : null;
    },

    openProductCursor({ afterId = null, maxId = null, batchSize = CONSERVATIVE_LIVE_MAX_BATCH_SIZE } = {}) {
      telemetry.cursorsOpened += 1;
      const filter = {};
      if (afterId || maxId) {
        filter._id = {};
        if (afterId) filter._id.$gt = afterId;
        if (maxId) filter._id.$lte = maxId;
      }
      const boundedBatch = Math.min(CONSERVATIVE_LIVE_MAX_BATCH_SIZE, Math.max(1, Number(batchSize) || 10));
      const cursor = ProductModel.find(filter)
        .sort({ _id: 1 })
        .select(PRODUCT_PROJECTION)
        .batchSize(boundedBatch)
        .lean()
        .maxTimeMS(operationTimeoutMs)
        .cursor({ batchSize: boundedBatch });

      let closed = false;
      return {
        batchSize: boundedBatch,
        async next() {
          if (closed) return null;
          return cursor.next();
        },
        async close() {
          if (!closed) {
            closed = true;
            telemetry.cursorsClosed += 1;
            if (typeof cursor.close === 'function') {
              await cursor.close().catch(() => {});
            }
          }
        }
      };
    },

    async findProductById(productId) {
      return ProductModel.findOne({ _id: productId })
        .select(PRODUCT_PROJECTION)
        .lean()
        .maxTimeMS(operationTimeoutMs);
    },

    async updateProductConditional(filter, update) {
      // Explicit adapter-level field firewall regardless of Atlas user role
      validateProductUpdateIsSearchMetaOnly(update);
      telemetry.productUpdateAttempts += 1;
      try {
        const res = await ProductModel.updateOne(filter, update).maxTimeMS(operationTimeoutMs);
        const matchedCount = Number(res?.matchedCount ?? res?.n ?? 0);
        const modifiedCount = Number(res?.modifiedCount ?? res?.nModified ?? 0);
        if (modifiedCount > 0) telemetry.productUpdateApplied += 1;
        else telemetry.productUpdateConflicts += 1;
        return { matchedCount, modifiedCount };
      } catch (err) {
        throw tagTransientIfApplicable(err);
      }
    },

    async findRun(runId) {
      return RunModel.findOne({ runId }).lean().maxTimeMS(operationTimeoutMs);
    },

    async findActiveRunConflict(excludeRunId, now = new Date()) {
      return RunModel.findOne({
        runId: { $ne: excludeRunId },
        status: { $in: ['RUNNING', 'ROLLING_BACK'] },
        $or: [{ leaseExpiresAt: null }, { leaseExpiresAt: { $gt: now } }]
      })
        .lean()
        .maxTimeMS(operationTimeoutMs);
    },

    async createRun(runDoc) {
      const check = validateRunDocument(runDoc);
      if (!check.valid) throw new Error(`Invalid EnrichmentJobRun: ${check.error}`);
      telemetry.runWrites += 1;
      try {
        const created = await RunModel.create(runDoc);
        return typeof created?.toObject === 'function' ? created.toObject() : runDoc;
      } catch (err) {
        if (err && (err.code === 11000 || /E11000|duplicate key/i.test(String(err.message || '')))) {
          throw new Error(`CONCURRENT_RUN_BLOCKED: Active migration lock already held for target '${runDoc.targetDbIdentity}'.`);
        }
        throw tagTransientIfApplicable(err);
      }
    },

    async acquireRunLockAndCreate(runDoc) {
      const lockedDoc = { ...runDoc, status: 'RUNNING' };
      const check = validateRunDocument(lockedDoc);
      if (!check.valid) throw new Error(`Invalid EnrichmentJobRun: ${check.error}`);
      telemetry.runWrites += 1;
      try {
        const created = await RunModel.create(lockedDoc);
        return typeof created?.toObject === 'function' ? created.toObject() : lockedDoc;
      } catch (err) {
        if (err && (err.code === 11000 || /E11000|duplicate key/i.test(String(err.message || '')))) {
          throw new Error(`CONCURRENT_RUN_BLOCKED: Active migration lock already held for target '${lockedDoc.targetDbIdentity}'.`);
        }
        throw tagTransientIfApplicable(err);
      }
    },

    async acquireExistingRunLease({
      runId,
      fromAllowedStatuses = [],
      toStatus,
      executionMode,
      executorId,
      now = new Date(),
      leaseExpiresAt,
      forceRecoverStale = false
    }) {
      if (!executorId) throw new Error('LEASE_ERROR: executorId is required for atomic lease acquisition.');
      const safeAllowed = fromAllowedStatuses.filter((s) => s !== 'RUNNING' && s !== 'ROLLING_BACK');
      const filter = { runId };
      if (forceRecoverStale) {
        const recoverableActive = toStatus === 'ROLLING_BACK' ? ['RUNNING', 'ROLLING_BACK'] : ['RUNNING'];
        filter.$or = [
          ...(safeAllowed.length > 0 ? [{ status: { $in: safeAllowed } }] : []),
          {
            status: { $in: recoverableActive },
            $or: [{ leaseExpiresAt: null }, { leaseExpiresAt: { $lte: now } }]
          }
        ];
      } else {
        filter.status = { $in: safeAllowed };
      }

      const patch = {
        status: toStatus,
        executionMode,
        leaseOwner: executorId,
        leaseAcquiredAt: now,
        leaseExpiresAt,
        updatedAt: now
      };
      telemetry.runWrites += 1;
      try {
        const updated = await RunModel.findOneAndUpdate(
          filter,
          { $set: patch },
          { new: true }
        ).lean().maxTimeMS(operationTimeoutMs);

        if (updated) return updated;
      } catch (err) {
        if (err && (err.code === 11000 || /E11000|duplicate key/i.test(String(err.message || '')))) {
          throw new Error(`CONCURRENT_RUN_BLOCKED: Another active migration holds the lock while acquiring '${runId}'.`);
        }
        throw tagTransientIfApplicable(err);
      }

      const existing = await RunModel.findOne({ runId }).lean().maxTimeMS(operationTimeoutMs);
      if (!existing) {
        throw new Error(`${executionMode}_ERROR: Run '${runId}' does not exist.`);
      }
      if (existing.status === 'RUNNING' || existing.status === 'ROLLING_BACK') {
        throw new Error(
          `CONCURRENT_RUN_BLOCKED: Run '${runId}' is in '${existing.status}' state (owner='${existing.leaseOwner || 'unknown'}'). Confirm previous executor stopped and pass explicit recovery flag if stale.`
        );
      }
      throw new Error(`Illegal run state transition: ${existing.status} -> ${toStatus}`);
    },

    async renewRunLease(runId, { executorId, patch = {}, now = new Date(), leaseExpiresAt }) {
      if (!executorId) throw new Error('LEASE_OWNERSHIP_LOST: Missing executorId.');
      const setPayload = { ...patch, updatedAt: now, leaseExpiresAt };
      telemetry.runWrites += 1;
      if (patch.lastCommittedProductId !== undefined) telemetry.checkpointWrites += 1;
      const updated = await RunModel.findOneAndUpdate(
        {
          runId,
          status: { $in: ['RUNNING', 'ROLLING_BACK'] },
          leaseOwner: executorId
        },
        { $set: setPayload },
        { new: true }
      ).lean().maxTimeMS(operationTimeoutMs);
      if (!updated) {
        throw new Error(`LEASE_OWNERSHIP_LOST: Executor '${executorId}' no longer owns active lease for '${runId}'.`);
      }
      return updated;
    },

    async releaseRunLease(runId, { executorId, toStatus, patch = {}, now = new Date() }) {
      if (!executorId) return { modifiedCount: 0, lostOwnership: true };
      const setPayload = {
        ...patch,
        status: toStatus,
        leaseOwner: null,
        leaseExpiresAt: null,
        updatedAt: now
      };
      telemetry.runWrites += 1;
      const updated = await RunModel.findOneAndUpdate(
        {
          runId,
          status: { $in: ['RUNNING', 'ROLLING_BACK'] },
          leaseOwner: executorId
        },
        { $set: setPayload },
        { new: true }
      ).lean().maxTimeMS(operationTimeoutMs);
      if (!updated) return { modifiedCount: 0, lostOwnership: true };
      return { modifiedCount: 1, lostOwnership: false, run: updated };
    },

    async updateRun(runId, patch, expectedLeaseOwner = null) {
      const current = await RunModel.findOne({ runId }).lean().maxTimeMS(operationTimeoutMs);
      if (!current) return { modifiedCount: 0 };
      if (expectedLeaseOwner && current.leaseOwner !== expectedLeaseOwner) {
        return { modifiedCount: 0 };
      }
      if (patch.status && patch.status !== current.status && !canTransitionRunStatus(current.status, patch.status)) {
        throw new Error(`Illegal run state transition: ${current.status} -> ${patch.status}`);
      }
      const nextPreview = { ...current, ...patch };
      const check = validateRunDocument(nextPreview);
      if (!check.valid) throw new Error(`Invalid EnrichmentJobRun update: ${check.error}`);

      const filter = { runId };
      if (expectedLeaseOwner) filter.leaseOwner = expectedLeaseOwner;
      const res = await RunModel.updateOne(filter, { $set: patch }).maxTimeMS(operationTimeoutMs);
      telemetry.runWrites += 1;
      if (patch.lastCommittedProductId !== undefined) telemetry.checkpointWrites += 1;
      return { modifiedCount: Number(res?.modifiedCount ?? res?.nModified ?? 0) };
    },

    async createJournalEntry(entryDoc) {
      const check = validateJournalEntryDocument(entryDoc);
      if (!check.valid) throw new Error(`Invalid EnrichmentJournalEntry: ${check.error}`);
      telemetry.journalWrites += 1;
      const created = await JournalModel.create(entryDoc);
      return typeof created?.toObject === 'function' ? created.toObject() : entryDoc;
    },

    async updateJournalStatus(runId, productId, patch) {
      const current = await JournalModel.findOne({ runId, productId }).lean().maxTimeMS(operationTimeoutMs);
      if (!current) return { modifiedCount: 0 };
      const check = validateJournalEntryDocument({ ...current, ...patch });
      if (!check.valid) throw new Error(`Invalid EnrichmentJournalEntry update: ${check.error}`);
      const res = await JournalModel.updateOne({ runId, productId }, { $set: patch }).maxTimeMS(operationTimeoutMs);
      telemetry.journalWrites += 1;
      return { modifiedCount: Number(res?.modifiedCount ?? res?.nModified ?? 0) };
    },

    async findJournalEntries(filter = {}) {
      const q = {};
      if (filter.runId) q.runId = filter.runId;
      if (filter.productId) q.productId = filter.productId;
      if (Array.isArray(filter.statusIn) && filter.statusIn.length > 0) {
        q.status = { $in: filter.statusIn };
      }
      return JournalModel.find(q).sort({ _id: 1 }).lean().maxTimeMS(operationTimeoutMs);
    }
  };
}

/**
 * Opens an isolated Mongoose connection strictly for migration (`JESFI_MIGRATION_MONGODB_URI` ONLY)
 * with `autoIndex: false, autoCreate: false, autoSearchIndex: false, bufferCommands: false`.
 */
async function openVerifiedMigrationConnection({
  migrationUri,
  confirmCluster = EXPECTED_CLUSTER_HOST,
  confirmDb = EXPECTED_DATABASE,
  env = process.env,
  createConnectionFn = (uri, opts) => mongoose.createConnection(uri, opts)
}) {
  const uri = String(migrationUri || '').trim();
  const uriInfo = inspectUriStructureSafely(uri);
  if (!uriInfo.present || uriInfo.scheme === 'invalid') {
    throw new Error('Missing or invalid JESFI_MIGRATION_MONGODB_URI.');
  }
  if (env.MONGODB_URI && uri === String(env.MONGODB_URI).trim()) {
    throw new Error('CREDENTIAL_SEPARATION_VIOLATION: Migration URI must NOT reuse production MONGODB_URI.');
  }
  if (env.JESFI_AUDIT_MONGODB_URI && uri === String(env.JESFI_AUDIT_MONGODB_URI).trim()) {
    throw new Error('CREDENTIAL_SEPARATION_VIOLATION: Migration URI must NOT reuse read-only JESFI_AUDIT_MONGODB_URI.');
  }
  const clusterCheck = verifyExpectedClusterIdentity(uri, confirmCluster);
  if (!clusterCheck.matched) {
    throw new Error(`Cluster identity mismatch: ${clusterCheck.reason}`);
  }
  const resolvedDb = uriInfo.explicitDbInPath || uriInfo.resolvedDefaultDbName;
  if (resolvedDb !== confirmDb) {
    throw new Error(`URI database '${resolvedDb}' does not match expected '${confirmDb}'.`);
  }

  let conn = await createConnectionFn(uri, {
    connectTimeoutMS: 10000,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 20000,
    maxPoolSize: 2,
    autoIndex: false,
    autoCreate: false,
    autoSearchIndex: false,
    bufferCommands: false,
    readPreference: 'primary'
  });
  if (conn && typeof conn.asPromise === 'function') {
    conn = await conn.asPromise();
  }
  if ((conn?.name || resolvedDb) !== confirmDb) {
    await conn.close(true).catch(() => {});
    throw new Error(`Connected DB '${conn?.name}' does not match '${confirmDb}'.`);
  }

  const productSchema = new mongoose.Schema({}, {
    strict: false,
    autoIndex: false,
    autoCreate: false,
    autoSearchIndex: false,
    bufferCommands: false
  });
  const ProductModel = conn.models.MigrationProduct || conn.model('MigrationProduct', productSchema, EXPECTED_PRODUCT_COLLECTION);
  const { EnrichmentJobRun, EnrichmentJournalEntry } = getEnrichmentMigrationModels(conn);
  const prereqs = await inspectMigrationJournalPrerequisites({ db: conn.db });

  return {
    conn,
    uriInfo,
    prerequisites: prereqs,
    models: {
      ProductModel,
      RunModel: EnrichmentJobRun,
      JournalModel: EnrichmentJournalEntry
    }
  };
}

module.exports = {
  EXPECTED_CLUSTER_HOST,
  EXPECTED_DATABASE,
  EXPECTED_PRODUCT_COLLECTION,
  DEFAULT_MAX_BACKUP_AGE_HOURS,
  DEFAULT_OPERATION_TIMEOUT_MS,
  ALLOWED_PRODUCT_UPDATE_OPERATORS,
  ALLOWED_SEARCH_META_SUBPATHS,
  validateProductUpdateIsSearchMetaOnly,
  validateBackupManifestForLiveMigration,
  validateControlledLiveConfig,
  inspectMigrationJournalPrerequisites,
  createMongooseLiveMigrationAdapter,
  openVerifiedMigrationConnection
};
