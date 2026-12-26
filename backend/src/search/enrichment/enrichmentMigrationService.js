'use strict';

/**
 * Durable Search Metadata Migration, Write-Ahead Recovery & Conditional Rollback Service (Phase 2C.2)
 *
 * SAFETY & ARCHITECTURAL GUARANTEES:
 * - Default mode is strictly `DRY_RUN` (zero product/run/journal/collection/index mutations).
 * - Actual live database mutations remain PERMANENTLY DISABLED during Phase 2C.2 regardless of CLI flags.
 * - Executes ONLY against explicit offline injected adapters (`adapter.__isOfflineTestAdapter === true`)
 *   for `APPLY`, `RESUME`, and `ROLLBACK`, using actual Mongoose schema validation & update casting checks.
 * - Write-Ahead Journal protocol (`PREPARED_WRITE` persisted BEFORE Product mutation, Outcome persisted
 *   BEFORE `lastCommittedProductId` checkpoint advancement) handles Crashes A–E idempotently.
 * - Single-executor lease protection prevents concurrent backfill/rollback races.
 */

const crypto = require('crypto');
const mongoose = require('mongoose');
const Product = require('../../models/Product');
const {
  TAXONOMY_VERSION
} = require('../taxonomy/taxonomyService');
const {
  ENRICHMENT_VERSION,
  PLAN_ACTIONS,
  CLASSIFICATION_OUTCOMES,
  buildEnrichmentFingerprint,
  planProductEnrichment,
  buildConditionalUpdateOperation
} = require('./enrichmentService');
const {
  PROTECTED_PROVENANCE_SOURCES,
  isProtectedMetadataSource,
  validateGeneratedSearchMetaForPersistence
} = require('./productMetadataLifecycleService');
const {
  MIGRATION_OPERATION_TYPES,
  MIGRATION_MODES,
  RUN_STATUSES,
  JOURNAL_ENTRY_STATUSES,
  canTransitionRunStatus,
  stripDisallowedSnapshotKeys,
  validateRunDocument,
  validateJournalEntryDocument
} = require('./enrichmentMigrationModels');
const { matchMongoFilter } = require('../../../fixtures/searchTestHarness');

const DEFAULT_MIGRATION_BATCH_SIZE = 25;
const MAX_MIGRATION_BATCH_SIZE = 200;
const PILOT_MAX_WRITES = 10;
const CONSERVATIVE_LIVE_MAX_BATCH_SIZE = 25;
const MAX_TRANSIENT_RETRIES = 2;
const DEFAULT_LEASE_TTL_MS = 5 * 60 * 1000;
const MAX_MANUAL_REVIEW_REPORT_ENTRIES = 1000;

const PRODUCT_PROJECTION = '_id shop name description category unit brand stock variants colorVariants catalogSource isInternalSlipGenerated legacyCatalogSource searchMeta updatedAt';

function isInternalOrSuspectProvenance(product = {}) {
  if (!product) return false;
  if (product.catalogSource === 'shopping_slip_internal') return true;
  if (product.isInternalSlipGenerated === true || product.legacyCatalogSource === 'shopping_slip_internal') return true;
  if (product.catalogSource !== 'merchant_catalog' && product.name === 'Shopping Slip Order' && product.unit === '1 slip') {
    return true;
  }
  return false;
}

function redactTargetDbIdentity(input = {}) {
  const { targetUri = '', targetDbName = '' } = input;
  if (targetUri && typeof targetUri === 'string') {
    const cleanNameMatch = targetUri.match(/\/([a-zA-Z0-9_-]+)(?:\?|$)/);
    const dbPart = targetDbName || (cleanNameMatch ? cleanNameMatch[1] : 'unknown_db');
    const hostMatch = targetUri.match(/@([^/?]+)/);
    const hostPart = hostMatch ? hostMatch[1] : (targetUri.includes('localhost') || targetUri.includes('127.0.0.1') ? 'local' : 'cluster');
    return `db:${dbPart}@${hostPart}`;
  }
  return `db:${String(targetDbName || 'offline_sandbox').replace(/[^a-zA-Z0-9_.-]/g, '')}`;
}

function isProductionTargetBlocked(input = {}) {
  const { targetUri = '', deploymentEnv = '' } = input;
  if (String(deploymentEnv).toLowerCase() === 'production') return true;
  if (!targetUri || typeof targetUri !== 'string') return false;
  const low = targetUri.toLowerCase();
  if (low.includes('mongodb+srv://') || low.includes('mongodb.net')) return true;
  if (!low.includes('localhost') && !low.includes('127.0.0.1') && !low.includes('offline')) return true;
  return false;
}

function validateTargetAndAuthorization({ mode, targetConfig = {}, adapter }) {
  const normalizedMode = mode || MIGRATION_MODES.DRY_RUN;
  if (!Object.values(MIGRATION_MODES).includes(normalizedMode)) {
    throw new Error(`Unsupported execution mode '${mode}'.`);
  }

  const targetDbIdentity = redactTargetDbIdentity(targetConfig);
  const requiresWrite = normalizedMode === MIGRATION_MODES.APPLY ||
    normalizedMode === MIGRATION_MODES.RESUME ||
    normalizedMode === MIGRATION_MODES.ROLLBACK;

  // Hard safety lock: live DB writes remain disabled unless an authorized controlled live adapter
  // explicitly passes strict Phase 3.3B target, credential, backup-manifest & planHash validation.
  if (requiresWrite) {
    if (adapter && adapter.__isControlledLiveMigrationAdapter === true) {
      if (targetConfig.allowControlledLiveMigration !== true || typeof adapter.validateLiveAuthorization !== 'function') {
        throw new Error('LIVE_WRITE_DISABLED: Controlled live migration writes require explicit allowControlledLiveMigration authorization.');
      }
      adapter.validateLiveAuthorization(normalizedMode, targetConfig);
      if (normalizedMode === MIGRATION_MODES.APPLY && !targetConfig.planHash) {
        throw new Error('PLAN_HASH_REQUIRED: APPLY mode requires an explicit reviewed planHash confirmation.');
      }
      return { normalizedMode, targetDbIdentity };
    }

    if (!adapter || adapter.__isOfflineTestAdapter !== true) {
      throw new Error('LIVE_WRITE_DISABLED: Production and real MongoDB migration writes are permanently disabled in Phase 2C.2.');
    }
    if (isProductionTargetBlocked(targetConfig)) {
      throw new Error('PRODUCTION_TARGET_BLOCKED: Live writes cannot target production Atlas URIs or deployment environments.');
    }
    if (!targetConfig.targetDbName || targetConfig.targetDbName !== targetConfig.expectedTargetDbName) {
      throw new Error('TARGET_CONFIRMATION_FAILED: targetDbName must explicitly match expectedTargetDbName.');
    }
    if (!targetConfig.writeAuthorization || targetConfig.writeAuthorization !== 'OFFLINE_TEST_AUTHORIZED') {
      throw new Error('WRITE_AUTHORIZATION_REQUIRED: Explicit maintenance write authorization missing.');
    }
    if (normalizedMode === MIGRATION_MODES.APPLY && !targetConfig.planHash) {
      throw new Error('PLAN_HASH_REQUIRED: APPLY mode requires an explicit reviewed planHash confirmation.');
    }
  }

  return { normalizedMode, targetDbIdentity };
}

const PLAN_HASH_VERSION = 'v2_full';

function canonicalizeForHash(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeForHash(item));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v !== undefined) {
        out[key] = canonicalizeForHash(v);
      }
    }
    return out;
  }
  return value;
}

function extractPreviousMetaRevision(product = {}) {
  const sm = product && product.searchMeta;
  if (!sm || typeof sm !== 'object') return null;
  const cleanUpdatedAt = sm.updatedAt
    ? (sm.updatedAt instanceof Date ? sm.updatedAt.toISOString() : new Date(sm.updatedAt).toISOString())
    : null;
  return canonicalizeForHash({
    inputFingerprint: sm.inputFingerprint || null,
    taxonomyVersion: sm.taxonomyVersion || null,
    enrichmentVersion: sm.enrichmentVersion || null,
    primaryTaxonomyId: sm.primaryTaxonomyId || null,
    taxonomyIds: Array.isArray(sm.taxonomyIds) ? [...sm.taxonomyIds].sort() : [],
    source: sm.source || null,
    isManuallyVerified: sm.isManuallyVerified === undefined ? null : Boolean(sm.isManuallyVerified),
    isStale: sm.isStale === undefined ? null : Boolean(sm.isStale),
    updatedAt: cleanUpdatedAt && cleanUpdatedAt !== 'Invalid Date' ? cleanUpdatedAt : null
  });
}

function canonicalizeProposedMutation(action, proposedMeta = null) {
  if (!proposedMeta || typeof proposedMeta !== 'object') {
    return canonicalizeForHash({ action: action || null });
  }
  const attrs = Array.isArray(proposedMeta.attributes)
    ? proposedMeta.attributes
        .map((a) => ({ key: String(a?.key || ''), value: String(a?.value || '') }))
        .sort((a, b) => `${a.key}:${a.value}`.localeCompare(`${b.key}:${b.value}`))
    : [];
  return canonicalizeForHash({
    action: action || null,
    primaryTaxonomyId: proposedMeta.primaryTaxonomyId || null,
    taxonomyIds: Array.isArray(proposedMeta.taxonomyIds) ? [...proposedMeta.taxonomyIds] : [],
    brand: proposedMeta.brand || null,
    productType: proposedMeta.productType || null,
    aliases: Array.isArray(proposedMeta.aliases) ? [...proposedMeta.aliases] : [],
    tags: Array.isArray(proposedMeta.tags) ? [...proposedMeta.tags] : [],
    attributes: attrs,
    taxonomyVersion: proposedMeta.taxonomyVersion || TAXONOMY_VERSION,
    enrichmentVersion: proposedMeta.enrichmentVersion || ENRICHMENT_VERSION,
    inputFingerprint: proposedMeta.inputFingerprint || null,
    source: proposedMeta.source || null,
    confidence: proposedMeta.confidence !== undefined && proposedMeta.confidence !== null
      ? Number(proposedMeta.confidence)
      : null
  });
}

function normalizePlannedItemForHash(item = {}) {
  const productId = String(item.productId || '');
  const action = item.action || null;
  const relevantInputFingerprint = item.relevantInputFingerprint || null;
  const previousMetaRevision = item.previousMetaRevision !== undefined
    ? canonicalizeForHash(item.previousMetaRevision)
    : (item.previousSearchMeta ? extractPreviousMetaRevision({ searchMeta: item.previousSearchMeta }) : null);
  const intendedMutation = item.intendedMutation !== undefined
    ? canonicalizeForHash(item.intendedMutation)
    : canonicalizeProposedMutation(action, item.proposedMeta || null);

  return canonicalizeForHash({
    productId,
    action,
    relevantInputFingerprint,
    previousMetaRevision,
    intendedMutation
  });
}

function computePlanHash(plannedItems = [], metadata = {}) {
  const normalizedItems = Array.isArray(plannedItems)
    ? plannedItems.map((p) => normalizePlannedItemForHash(p))
    : [];
  normalizedItems.sort((a, b) => {
    const cmpId = String(a.productId || '').localeCompare(String(b.productId || ''));
    if (cmpId !== 0) return cmpId;
    return String(a.action || '').localeCompare(String(b.action || ''));
  });

  const extraMeta = metadata && typeof metadata === 'object' ? { ...metadata } : {};
  const executionScope = extraMeta.executionScope || 'FULL';
  const maxPlannedWrites = extraMeta.maxPlannedWrites !== undefined ? extraMeta.maxPlannedWrites : null;
  const targetCollection = extraMeta.targetCollection || 'products';
  const payload = canonicalizeForHash({
    planHashVersion: PLAN_HASH_VERSION,
    mode: extraMeta.mode || MIGRATION_MODES.APPLY,
    targetDbIdentity: extraMeta.targetDbIdentity || 'offline',
    targetCollection,
    executionScope,
    maxPlannedWrites,
    operationType: extraMeta.operationType || MIGRATION_OPERATION_TYPES.BACKFILL_ENRICHMENT,
    taxonomyVersion: extraMeta.taxonomyVersion || TAXONOMY_VERSION,
    enrichmentVersion: extraMeta.enrichmentVersion || ENRICHMENT_VERSION,
    includeUnclassifiedWrites: Boolean(extraMeta.includeUnclassifiedWrites),
    plannedCount: normalizedItems.length,
    items: normalizedItems,
    extra: Object.keys(extraMeta)
      .filter((k) => ![
        'mode', 'targetDbIdentity', 'targetCollection', 'executionScope',
        'maxPlannedWrites', 'operationType', 'taxonomyVersion',
        'enrichmentVersion', 'includeUnclassifiedWrites'
      ].includes(k))
      .reduce((acc, k) => {
        acc[k] = extraMeta[k];
        return acc;
      }, {})
  });

  const digest = crypto.createHash('sha256');
  digest.update(JSON.stringify(payload));
  return `${PLAN_HASH_VERSION}_${digest.digest('hex').slice(0, 32)}`;
}

/**
 * Enforces allowed searchMeta casting + cross-field rules using actual Mongoose schema
 * cleanly BEFORE executing a write, preventing silent `updateOne` bypasses.
 */
function validateMutationSnapshotWithMongoose(searchMeta) {
  if (!searchMeta) return { valid: true, reason: null };
  const serverCheck = validateGeneratedSearchMetaForPersistence(searchMeta);
  if (!serverCheck.valid) return serverCheck;

  const smPath = Product.schema.path('searchMeta');
  if (smPath && typeof smPath.cast === 'function') {
    try {
      const subdoc = smPath.cast(searchMeta);
      const syncErr = typeof subdoc?.validateSync === 'function' ? subdoc.validateSync() : null;
      if (syncErr) {
        return { valid: false, reason: syncErr.message };
      }
    } catch (castErr) {
      return { valid: false, reason: castErr.message || 'Mongoose searchMeta casting error' };
    }
  }
  return { valid: true, reason: null };
}

/**
 * Offline persistence adapter simulating MongoDB collections, strict journal schema validation,
 * conditional product CAS writes, cursor iteration, lease checks, and fault/crash injection hooks.
 */
function createOfflineMigrationAdapter({
  products = [],
  runs = [],
  journalEntries = [],
  faultHook = null
} = {}) {
  const seenJournalKeys = new Set(journalEntries.map((j) => `${j.runId}::${String(j.productId)}`));
  const seenOpIds = new Set(journalEntries.map((j) => j.operationId));

  function cloneVal(v) {
    if (v === null || v === undefined || typeof v !== 'object') return v;
    if (v instanceof Date) return new Date(v.getTime());
    if (v instanceof mongoose.Types.ObjectId || v._bsontype === 'ObjectId') return new mongoose.Types.ObjectId(String(v));
    if (Array.isArray(v)) return v.map(cloneVal);
    const out = {};
    for (const [k, val] of Object.entries(v)) out[k] = cloneVal(val);
    return out;
  }

  function applySafeUpdate(doc, update) {
    const next = cloneVal(doc);
    if (update.$set) {
      for (const [k, val] of Object.entries(update.$set)) {
        const parts = k.split('.');
        let cur = next;
        for (let i = 0; i < parts.length - 1; i += 1) {
          if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
          cur = cur[parts[i]];
        }
        cur[parts[parts.length - 1]] = cloneVal(val);
      }
    }
    if (update.$unset) {
      for (const k of Object.keys(update.$unset)) {
        const parts = k.split('.');
        let cur = next;
        for (let i = 0; i < parts.length - 1; i += 1) {
          cur = cur?.[parts[i]];
        }
        if (cur && typeof cur === 'object') delete cur[parts[parts.length - 1]];
      }
    }
    next._id = doc._id;
    return next;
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

  return {
    __isOfflineTestAdapter: true,
    telemetry,
    stores: { products, runs, journalEntries },

    async getMaxProductId() {
      if (products.length === 0) return null;
      const sorted = [...products].sort((a, b) => String(a._id).localeCompare(String(b._id)));
      return sorted[sorted.length - 1]._id;
    },

    openProductCursor({ afterId = null, maxId = null, batchSize = DEFAULT_MIGRATION_BATCH_SIZE } = {}) {
      telemetry.cursorsOpened += 1;
      let ordered = [...products]
        .filter((p) => {
          const sid = String(p._id);
          if (afterId && sid <= String(afterId)) return false;
          if (maxId && sid > String(maxId)) return false;
          return true;
        })
        .sort((a, b) => String(a._id).localeCompare(String(b._id)));
      let idx = 0;
      let closed = false;
      const projFields = new Set(PRODUCT_PROJECTION.split(/\s+/));

      return {
        batchSize,
        async next() {
          if (closed || idx >= ordered.length) return null;
          if (typeof faultHook === 'function') {
            await faultHook({ phase: 'cursor_next', index: idx, doc: ordered[idx] });
          }
          const raw = ordered[idx++];
          const projected = {};
          for (const key of projFields) {
            if (raw[key] !== undefined) projected[key] = cloneVal(raw[key]);
          }
          return projected;
        },
        async close() {
          if (!closed) {
            closed = true;
            telemetry.cursorsClosed += 1;
          }
        }
      };
    },

    async findProductById(productId) {
      const found = products.find((p) => String(p._id) === String(productId));
      return found ? cloneVal(found) : null;
    },

    async updateProductConditional(filter, update, context = {}) {
      if (typeof faultHook === 'function') {
        await faultHook({ phase: 'before_product_update', filter, update, ...context });
      }
      telemetry.productUpdateAttempts += 1;
      if (update.$set && update.$set.searchMeta) {
        const valRes = validateMutationSnapshotWithMongoose(update.$set.searchMeta);
        if (!valRes.valid) {
          throw new Error(`Refused invalid searchMeta persistence: ${valRes.reason}`);
        }
      }
      const idx = products.findIndex((p) => matchMongoFilter(p, filter));
      if (idx === -1) {
        telemetry.productUpdateConflicts += 1;
        return { matchedCount: 0, modifiedCount: 0 };
      }
      products[idx] = applySafeUpdate(products[idx], update);
      telemetry.productUpdateApplied += 1;
      if (typeof faultHook === 'function') {
        await faultHook({ phase: 'after_product_update', productId: String(products[idx]._id), ...context });
      }
      return { matchedCount: 1, modifiedCount: 1 };
    },

    async findRun(runId) {
      const found = runs.find((r) => r.runId === runId);
      return found ? cloneVal(found) : null;
    },

    async findActiveRunConflict(excludeRunId, now = new Date()) {
      const active = runs.find((r) =>
        r.runId !== excludeRunId &&
        (r.status === RUN_STATUSES.RUNNING || r.status === RUN_STATUSES.ROLLING_BACK) &&
        (!r.leaseExpiresAt || new Date(r.leaseExpiresAt).getTime() > now.getTime())
      );
      return active ? cloneVal(active) : null;
    },

    async createRun(runDoc) {
      if (runs.some((r) => r.runId === runDoc.runId)) {
        throw new Error(`Duplicate runId '${runDoc.runId}'`);
      }
      if (
        (runDoc.status === RUN_STATUSES.RUNNING || runDoc.status === RUN_STATUSES.ROLLING_BACK) &&
        runs.some((r) => r.targetDbIdentity === runDoc.targetDbIdentity && (r.status === RUN_STATUSES.RUNNING || r.status === RUN_STATUSES.ROLLING_BACK))
      ) {
        throw new Error(`CONCURRENT_RUN_BLOCKED: Active migration lock already held for target '${runDoc.targetDbIdentity}'.`);
      }
      const check = validateRunDocument(runDoc);
      if (!check.valid) throw new Error(`Invalid EnrichmentJobRun: ${check.error}`);
      telemetry.runWrites += 1;
      runs.push(cloneVal(runDoc));
      return cloneVal(runDoc);
    },

    async acquireRunLockAndCreate(runDoc) {
      const lockedDoc = { ...cloneVal(runDoc), status: RUN_STATUSES.RUNNING };
      if (runs.some((r) => r.runId === lockedDoc.runId)) {
        throw new Error(`Duplicate runId '${lockedDoc.runId}'`);
      }
      if (runs.some((r) => r.targetDbIdentity === lockedDoc.targetDbIdentity && (r.status === RUN_STATUSES.RUNNING || r.status === RUN_STATUSES.ROLLING_BACK))) {
        throw new Error(`CONCURRENT_RUN_BLOCKED: Active migration lock already held for target '${lockedDoc.targetDbIdentity}'.`);
      }
      const check = validateRunDocument(lockedDoc);
      if (!check.valid) throw new Error(`Invalid EnrichmentJobRun: ${check.error}`);
      telemetry.runWrites += 1;
      runs.push(cloneVal(lockedDoc));
      return cloneVal(lockedDoc);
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
      const idx = runs.findIndex((r) => r.runId === runId);
      if (idx === -1) throw new Error(`${executionMode}_ERROR: Run '${runId}' does not exist.`);
      const current = runs[idx];
      const hasOtherActive = runs.some((r) =>
        r.runId !== runId &&
        r.targetDbIdentity === current.targetDbIdentity &&
        (r.status === RUN_STATUSES.RUNNING || r.status === RUN_STATUSES.ROLLING_BACK)
      );
      if (hasOtherActive) {
        throw new Error(`CONCURRENT_RUN_BLOCKED: Another active migration holds the lock while acquiring '${runId}'.`);
      }
      const safeAllowed = fromAllowedStatuses.filter((s) => s !== RUN_STATUSES.RUNNING && s !== RUN_STATUSES.ROLLING_BACK);
      const isRecoverableStale = Boolean(
        forceRecoverStale &&
        (current.status === RUN_STATUSES.RUNNING || (toStatus === RUN_STATUSES.ROLLING_BACK && current.status === RUN_STATUSES.ROLLING_BACK)) &&
        (!current.leaseExpiresAt || new Date(current.leaseExpiresAt).getTime() <= now.getTime())
      );
      if (!safeAllowed.includes(current.status) && !isRecoverableStale) {
        if (current.status === RUN_STATUSES.RUNNING || current.status === RUN_STATUSES.ROLLING_BACK) {
          throw new Error(
            `CONCURRENT_RUN_BLOCKED: Run '${runId}' is in '${current.status}' state (owner='${current.leaseOwner || 'unknown'}'). Confirm previous executor stopped and pass explicit recovery flag if stale.`
          );
        }
        throw new Error(`Illegal run state transition: ${current.status} -> ${toStatus}`);
      }
      const next = {
        ...cloneVal(current),
        status: toStatus,
        executionMode,
        leaseOwner: executorId,
        leaseAcquiredAt: cloneVal(now),
        leaseExpiresAt: cloneVal(leaseExpiresAt),
        updatedAt: cloneVal(now)
      };
      const check = validateRunDocument(next);
      if (!check.valid) throw new Error(`Invalid EnrichmentJobRun update: ${check.error}`);
      telemetry.runWrites += 1;
      runs[idx] = next;
      return cloneVal(next);
    },

    async renewRunLease(runId, { executorId, patch = {}, now = new Date(), leaseExpiresAt }) {
      const idx = runs.findIndex((r) =>
        r.runId === runId &&
        (r.status === RUN_STATUSES.RUNNING || r.status === RUN_STATUSES.ROLLING_BACK) &&
        r.leaseOwner === executorId
      );
      if (idx === -1) {
        throw new Error(`LEASE_OWNERSHIP_LOST: Executor '${executorId}' no longer owns active lease for '${runId}'.`);
      }
      const next = {
        ...cloneVal(runs[idx]),
        ...cloneVal(patch),
        updatedAt: cloneVal(now),
        leaseExpiresAt: cloneVal(leaseExpiresAt)
      };
      const check = validateRunDocument(next);
      if (!check.valid) throw new Error(`Invalid EnrichmentJobRun update: ${check.error}`);
      telemetry.runWrites += 1;
      if (patch.lastCommittedProductId !== undefined) {
        if (typeof faultHook === 'function') {
          await faultHook({ phase: 'before_checkpoint_advance', runId, checkpoint: patch.lastCommittedProductId });
        }
        telemetry.checkpointWrites += 1;
      }
      runs[idx] = next;
      return cloneVal(next);
    },

    async releaseRunLease(runId, { executorId, toStatus, patch = {}, now = new Date() }) {
      const idx = runs.findIndex((r) =>
        r.runId === runId &&
        (r.status === RUN_STATUSES.RUNNING || r.status === RUN_STATUSES.ROLLING_BACK) &&
        r.leaseOwner === executorId
      );
      if (idx === -1) return { modifiedCount: 0, lostOwnership: true };
      const next = {
        ...cloneVal(runs[idx]),
        ...cloneVal(patch),
        status: toStatus,
        leaseOwner: null,
        leaseExpiresAt: null,
        updatedAt: cloneVal(now)
      };
      const check = validateRunDocument(next);
      if (!check.valid) throw new Error(`Invalid EnrichmentJobRun update: ${check.error}`);
      telemetry.runWrites += 1;
      runs[idx] = next;
      return { modifiedCount: 1, lostOwnership: false, run: cloneVal(next) };
    },

    async updateRun(runId, patch, expectedLeaseOwner = null) {
      const idx = runs.findIndex((r) => r.runId === runId && (!expectedLeaseOwner || r.leaseOwner === expectedLeaseOwner));
      if (idx === -1) return { modifiedCount: 0 };
      const next = { ...cloneVal(runs[idx]), ...cloneVal(patch) };
      if (next.status !== runs[idx].status && !canTransitionRunStatus(runs[idx].status, next.status)) {
        throw new Error(`Illegal run state transition: ${runs[idx].status} -> ${next.status}`);
      }
      const check = validateRunDocument(next);
      if (!check.valid) throw new Error(`Invalid EnrichmentJobRun update: ${check.error}`);
      telemetry.runWrites += 1;
      if (patch.lastCommittedProductId !== undefined) {
        if (typeof faultHook === 'function') {
          await faultHook({ phase: 'before_checkpoint_advance', runId, checkpoint: patch.lastCommittedProductId });
        }
        telemetry.checkpointWrites += 1;
      }
      runs[idx] = next;
      return { modifiedCount: 1 };
    },

    async createJournalEntry(entryDoc) {
      if (typeof faultHook === 'function') {
        await faultHook({ phase: 'before_journal_write', entry: entryDoc });
      }
      const compoundKey = `${entryDoc.runId}::${String(entryDoc.productId)}`;
      if (seenJournalKeys.has(compoundKey)) {
        throw new Error(`Duplicate journal entry for (runId, productId) '${compoundKey}'`);
      }
      if (seenOpIds.has(entryDoc.operationId)) {
        throw new Error(`Duplicate journal operationId '${entryDoc.operationId}'`);
      }
      const check = validateJournalEntryDocument(entryDoc);
      if (!check.valid) throw new Error(`Invalid EnrichmentJournalEntry: ${check.error}`);
      seenJournalKeys.add(compoundKey);
      seenOpIds.add(entryDoc.operationId);
      telemetry.journalWrites += 1;
      const stored = cloneVal(entryDoc);
      journalEntries.push(stored);
      if (typeof faultHook === 'function') {
        await faultHook({ phase: 'after_journal_write', entry: stored });
      }
      return cloneVal(stored);
    },

    async updateJournalStatus(runId, productId, patch) {
      const idx = journalEntries.findIndex((j) => j.runId === runId && String(j.productId) === String(productId));
      if (idx === -1) return { modifiedCount: 0 };
      const next = { ...cloneVal(journalEntries[idx]), ...cloneVal(patch) };
      const check = validateJournalEntryDocument(next);
      if (!check.valid) throw new Error(`Invalid EnrichmentJournalEntry update: ${check.error}`);
      telemetry.journalWrites += 1;
      journalEntries[idx] = next;
      return { modifiedCount: 1 };
    },

    async findJournalEntries(filter = {}) {
      return journalEntries
        .filter((j) => {
          if (filter.runId && j.runId !== filter.runId) return false;
          if (filter.productId && String(j.productId) !== String(filter.productId)) return false;
          if (filter.statusIn && !filter.statusIn.includes(j.status)) return false;
          return true;
        })
        .map(cloneVal);
    }
  };
}

function buildManualReviewEntry({ product, plan, classificationResult }) {
  const pid = String(product._id || '');
  const outcome = classificationResult?.outcome || plan?.outcome || CLASSIFICATION_OUTCOMES.AMBIGUOUS;
  return {
    productId: pid,
    name: String(product.name || '').slice(0, 120),
    shopId: product.shop ? String(product.shop) : null,
    provenance: product.catalogSource || 'legacy_unmarked',
    outcome,
    reasonCode: outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS ? 'AMBIGUOUS_CLASSIFICATION' : 'REVIEW_REQUIRED_STALE_OR_CONFLICT',
    proposedAction: 'MANUAL_CATEGORY_REVIEW',
    evidenceSummary: String(plan?.reason || classificationResult?.reason || 'Requires manual review').slice(0, 200)
  };
}

function formatManualReviewCsv(entries = []) {
  const escapeCsv = (val) => `"${String(val === null || val === undefined ? '' : val).replace(/"/g, '""')}"`;
  const headers = ['productId', 'name', 'shopId', 'provenance', 'outcome', 'reasonCode', 'proposedAction', 'evidenceSummary'];
  const lines = [headers.join(',')];
  for (const row of entries) {
    lines.push(headers.map((h) => escapeCsv(row[h])).join(','));
  }
  return lines.join('\n');
}

function buildEnrichmentCasFilter(product, plan) {
  const op = buildConditionalUpdateOperation(product, plan);
  if (!op) return null;
  // Reinforce provenance protection explicitly without overriding exact equality checks
  const nonProtectedClause = {
    'searchMeta.isManuallyVerified': { $ne: true },
    'searchMeta.source': { $nin: Array.from(PROTECTED_PROVENANCE_SOURCES) }
  };
  const filter = { ...op.filter };
  filter.$and = [...(Array.isArray(filter.$and) ? filter.$and : []), nonProtectedClause];
  return { filter, update: op.update };
}

function buildExactRollbackCasOperation(entry) {
  if (!entry || entry.status !== JOURNAL_ENTRY_STATUSES.APPLIED && entry.status !== JOURNAL_ENTRY_STATUSES.PREPARED_ROLLBACK) {
    return null;
  }
  const appliedMeta = entry.proposedSearchMeta;
  if (!appliedMeta || !appliedMeta.inputFingerprint) return null;

  const filter = {
    _id: entry.productId,
    catalogSource: { $ne: 'shopping_slip_internal' },
    'searchMeta.isManuallyVerified': { $ne: true },
    'searchMeta.source': { $nin: Array.from(PROTECTED_PROVENANCE_SOURCES) },
    'searchMeta.inputFingerprint': appliedMeta.inputFingerprint,
    'searchMeta.taxonomyVersion': appliedMeta.taxonomyVersion,
    'searchMeta.enrichmentVersion': appliedMeta.enrichmentVersion
  };
  if (entry.expectedUpdatedAt) {
    const d = entry.expectedUpdatedAt instanceof Date ? entry.expectedUpdatedAt : new Date(entry.expectedUpdatedAt);
    if (!Number.isNaN(d.getTime())) {
      filter['searchMeta.updatedAt'] = d;
    }
  }

  let update;
  if (entry.hadPreviousMeta && entry.previousSearchMeta) {
    update = { $set: { searchMeta: stripDisallowedSnapshotKeys(entry.previousSearchMeta) } };
  } else {
    update = { $unset: { searchMeta: '' } };
  }

  return { filter, update };
}

function serializeProductDatesEqual(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const da = a instanceof Date ? a.getTime() : new Date(a).getTime();
  const db = b instanceof Date ? b.getTime() : new Date(b).getTime();
  return Number.isFinite(da) && Number.isFinite(db) && da === db;
}

async function reconcilePreparedEntries({ adapter, runId, counters, now, leaseOwner }) {
  const prepared = await adapter.findJournalEntries({
    runId,
    statusIn: [JOURNAL_ENTRY_STATUSES.PREPARED_WRITE]
  });

  const reconciledIds = new Set();
  for (const entry of prepared) {
    reconciledIds.add(String(entry.productId));
    counters.processedCount += 1;
    counters.plannedCount += 1;
    const liveProduct = await adapter.findProductById(entry.productId);
    if (!liveProduct) {
      await adapter.updateJournalStatus(runId, entry.productId, {
        status: JOURNAL_ENTRY_STATUSES.CONFLICT_SKIPPED,
        updatedAt: now(),
        failureReason: 'Product deleted before write reconciliation'
      });
      counters.conflictCount += 1;
      continue;
    }
    if (liveProduct.catalogSource === 'shopping_slip_internal' || isProtectedMetadataSource(liveProduct.searchMeta)) {
      await adapter.updateJournalStatus(runId, entry.productId, {
        status: JOURNAL_ENTRY_STATUSES.CONFLICT_SKIPPED,
        updatedAt: now(),
        failureReason: 'Product became internal or protected prior to reconciliation'
      });
      counters.conflictCount += 1;
      continue;
    }

    const liveMeta = liveProduct.searchMeta || null;
    const expected = entry.proposedSearchMeta;
    // Crash C reconciliation: verify whether THIS exact mutation already landed on Product
    if (
      liveMeta &&
      expected &&
      liveMeta.inputFingerprint === expected.inputFingerprint &&
      liveMeta.primaryTaxonomyId === expected.primaryTaxonomyId &&
      serializeProductDatesEqual(liveMeta.updatedAt, entry.expectedUpdatedAt)
    ) {
      await adapter.updateJournalStatus(runId, entry.productId, {
        status: JOURNAL_ENTRY_STATUSES.APPLIED,
        updatedAt: now(),
        failureReason: null
      });
      counters.appliedCount += 1;
      continue;
    }

    // Crash B reconciliation: mutation did NOT land; verify inputs still match snapshot and retry CAS once
    const liveInputFp = buildEnrichmentFingerprint(liveProduct);
    if (liveInputFp !== entry.relevantInputFingerprint) {
      await adapter.updateJournalStatus(runId, entry.productId, {
        status: JOURNAL_ENTRY_STATUSES.CONFLICT_SKIPPED,
        updatedAt: now(),
        failureReason: 'Classification inputs changed concurrently before Crash B recovery'
      });
      counters.conflictCount += 1;
      continue;
    }

    const synthPlan = {
      action: entry.hadPreviousMeta ? PLAN_ACTIONS.UPDATE_METADATA : PLAN_ACTIONS.CREATE_METADATA,
      previousMeta: entry.previousSearchMeta,
      proposedMeta: expected
    };
    const casOp = buildEnrichmentCasFilter(liveProduct, synthPlan);
    if (!casOp) {
      await adapter.updateJournalStatus(runId, entry.productId, {
        status: JOURNAL_ENTRY_STATUSES.CONFLICT_SKIPPED,
        updatedAt: now(),
        failureReason: 'Unable to construct CAS predicate during recovery'
      });
      counters.conflictCount += 1;
      continue;
    }

    const res = await adapter.updateProductConditional(casOp.filter, casOp.update, {
      runId,
      productId: String(entry.productId),
      phaseTag: 'crash_b_reconcile',
      leaseOwner
    });
    if (res.modifiedCount > 0) {
      await adapter.updateJournalStatus(runId, entry.productId, {
        status: JOURNAL_ENTRY_STATUSES.APPLIED,
        updatedAt: now(),
        failureReason: null
      });
      counters.appliedCount += 1;
    } else {
      await adapter.updateJournalStatus(runId, entry.productId, {
        status: JOURNAL_ENTRY_STATUSES.CONFLICT_SKIPPED,
        updatedAt: now(),
        failureReason: 'CAS precondition failed during Crash B recovery'
      });
      counters.conflictCount += 1;
    }
  }
  return reconciledIds;
}

async function executeWithRetry(fn, maxRetries = MAX_TRANSIENT_RETRIES) {
  let attempt = 0;
  while (true) {
    try {
      return await fn(attempt);
    } catch (err) {
      const isTransient = err && err.isTransient === true;
      if (!isTransient || attempt >= maxRetries) {
        throw err;
      }
      attempt += 1;
    }
  }
}

/**
 * Executes Stages 1–10 for DRY_RUN, APPLY, RESUME, or VERIFY.
 */
async function executeEnrichmentMigration({
  adapter,
  mode = MIGRATION_MODES.DRY_RUN,
  operationType = MIGRATION_OPERATION_TYPES.BACKFILL_ENRICHMENT,
  runId = `mig_${crypto.randomBytes(5).toString('hex')}`,
  executorId = `exec_${process.pid}_${crypto.randomBytes(8).toString('hex')}`,
  batchSize = DEFAULT_MIGRATION_BATCH_SIZE,
  maxPlannedWrites = null,
  batchDelayMs = 0,
  targetConfig = {},
  includeUnclassifiedWrites = false,
  clock = () => new Date()
}) {
  if (!adapter) {
    throw new Error('executeEnrichmentMigration requires an explicit persistence adapter.');
  }

  const { normalizedMode, targetDbIdentity } = validateTargetAndAuthorization({
    mode,
    targetConfig,
    adapter
  });

  const rawMaxWrites = Number.isInteger(maxPlannedWrites) && maxPlannedWrites > 0 ? maxPlannedWrites : null;
  const isPilotScope = Boolean(
    targetConfig.pilotMode === true ||
    (rawMaxWrites !== null && rawMaxWrites <= PILOT_MAX_WRITES)
  );
  const effectiveMaxPlannedWrites = isPilotScope ? (rawMaxWrites || PILOT_MAX_WRITES) : rawMaxWrites;
  if (isPilotScope && effectiveMaxPlannedWrites > PILOT_MAX_WRITES) {
    throw new Error(`PILOT_LIMIT_EXCEEDED: Pilot mode cannot authorize more than ${PILOT_MAX_WRITES} writes.`);
  }
  const executionScope = isPilotScope ? 'PILOT' : 'FULL';
  const targetCollection = targetConfig.targetCollection || 'products';

  if (
    normalizedMode === MIGRATION_MODES.DRY_RUN ||
    normalizedMode === MIGRATION_MODES.VERIFY
  ) {
    return executeReadOnlyMigrationPlan({
      adapter,
      mode: normalizedMode,
      operationType,
      runId,
      batchSize,
      targetDbIdentity,
      targetCollection,
      executionScope,
      maxPlannedWrites: normalizedMode === MIGRATION_MODES.DRY_RUN ? effectiveMaxPlannedWrites : null,
      includeUnclassifiedWrites,
      clock
    });
  }

  if (normalizedMode === MIGRATION_MODES.ROLLBACK) {
    return executeEnrichmentRollback({
      adapter,
      runId,
      executorId,
      targetConfig,
      clock
    });
  }

  const maxAllowedBatch = adapter.__isControlledLiveMigrationAdapter
    ? CONSERVATIVE_LIVE_MAX_BATCH_SIZE
    : MAX_MIGRATION_BATCH_SIZE;
  const safeBatchSize = Math.min(maxAllowedBatch, Math.max(1, Number(batchSize) || DEFAULT_MIGRATION_BATCH_SIZE));
  const safeMaxPlannedWrites = effectiveMaxPlannedWrites;
  const safeBatchDelayMs = Math.min(5000, Math.max(0, Number(batchDelayMs) || 0));

  let runDoc;
  let afterId = null;
  let highWaterMarkProductId = null;
  const counters = {
    processedCount: 0,
    plannedCount: 0,
    appliedCount: 0,
    skippedCount: 0,
    conflictCount: 0,
    failedCount: 0,
    reviewRequiredCount: 0
  };
  const manualReviewEntries = [];

  if (normalizedMode === MIGRATION_MODES.RESUME) {
    const existingRun = await adapter.findRun(runId);
    if (!existingRun) throw new Error(`RESUME_ERROR: Run '${runId}' does not exist.`);
    if (
      existingRun.status === RUN_STATUSES.COMPLETED ||
      existingRun.status === RUN_STATUSES.COMPLETED_WITH_CONFLICTS ||
      existingRun.status === RUN_STATUSES.ROLLED_BACK
    ) {
      return {
        runId,
        mode: normalizedMode,
        status: existingRun.status,
        resumedFromCheckpoint: existingRun.lastCommittedProductId,
        summary: { ...existingRun },
        manualReviewReport: manualReviewEntries
      };
    }

    runDoc = await adapter.acquireExistingRunLease({
      runId,
      fromAllowedStatuses: [RUN_STATUSES.PAUSED, RUN_STATUSES.FAILED, RUN_STATUSES.PLANNED],
      toStatus: RUN_STATUSES.RUNNING,
      executionMode: MIGRATION_MODES.RESUME,
      executorId,
      now: clock(),
      leaseExpiresAt: new Date(clock().getTime() + DEFAULT_LEASE_TTL_MS),
      forceRecoverStale: Boolean(targetConfig.confirmPreviousExecutorStopped)
    });
    afterId = runDoc.lastCommittedProductId;
    highWaterMarkProductId = runDoc.highWaterMarkProductId;
    counters.processedCount = runDoc.processedCount || 0;
    counters.plannedCount = runDoc.plannedCount || 0;
    counters.appliedCount = runDoc.appliedCount || 0;
    counters.skippedCount = runDoc.skippedCount || 0;
    counters.conflictCount = runDoc.conflictCount || 0;
    counters.failedCount = runDoc.failedCount || 0;
    counters.reviewRequiredCount = runDoc.reviewRequiredCount || 0;
  } else {
    highWaterMarkProductId = await adapter.getMaxProductId();
    const conflictRun = await adapter.findActiveRunConflict(runId, clock());
    if (conflictRun) {
      throw new Error(`CONCURRENT_RUN_BLOCKED: Run '${conflictRun.runId}' holds an active lease (${conflictRun.status}).`);
    }
    const reviewedPlan = await executeReadOnlyMigrationPlan({
      adapter,
      mode: MIGRATION_MODES.DRY_RUN,
      operationType,
      runId: `${runId}__preflight`,
      batchSize: safeBatchSize,
      targetDbIdentity,
      targetCollection,
      executionScope,
      maxPlannedWrites: safeMaxPlannedWrites,
      includeUnclassifiedWrites,
      maxId: highWaterMarkProductId,
      clock
    });
    if (String(targetConfig.planHash || '') !== reviewedPlan.planHash) {
      throw new Error(
        `PLAN_HASH_MISMATCH: Reviewed plan hash '${String(targetConfig.planHash || '')}' does not match current ${executionScope} catalog plan '${reviewedPlan.planHash}'. Run a fresh DRY_RUN review before APPLY.`
      );
    }

    const initialRun = {
      runId,
      operationType,
      executionMode: MIGRATION_MODES.APPLY,
      targetDbIdentity,
      executionScope,
      planHash: reviewedPlan.planHash,
      taxonomyVersion: TAXONOMY_VERSION,
      enrichmentVersion: ENRICHMENT_VERSION,
      status: RUN_STATUSES.RUNNING,
      startedAt: clock(),
      updatedAt: clock(),
      completedAt: null,
      lastCommittedProductId: null,
      highWaterMarkProductId,
      leaseOwner: executorId,
      leaseAcquiredAt: clock(),
      leaseExpiresAt: new Date(clock().getTime() + DEFAULT_LEASE_TTL_MS),
      batchSize: safeBatchSize,
      ...counters,
      rollbackCount: 0,
      rollbackConflictCount: 0,
      rollbackSkippedCount: 0,
      errorSummary: null
    };
    await adapter.acquireRunLockAndCreate(initialRun);
  }

  // Reconcile any interrupted Write-Ahead entries from Crash B/C/D before continuing stream
  const reconciledIds = await reconcilePreparedEntries({
    adapter,
    runId,
    counters,
    now: clock,
    leaseOwner: executorId
  });
  const existingAppliedEntries = await adapter.findJournalEntries({
    runId,
    statusIn: [JOURNAL_ENTRY_STATUSES.APPLIED, JOURNAL_ENTRY_STATUSES.CONFLICT_SKIPPED]
  });
  for (const e of existingAppliedEntries) reconciledIds.add(String(e.productId));

  const cursor = adapter.openProductCursor({
    afterId,
    maxId: highWaterMarkProductId,
    batchSize: safeBatchSize
  });

  try {
    let pendingBatch = [];

    const processBatch = async (batch) => {
      if (batch.length > adapter.telemetry.maxBatchObserved) {
        adapter.telemetry.maxBatchObserved = batch.length;
      }
      if (batch.length > 0 && typeof adapter.renewRunLease === 'function') {
        await adapter.renewRunLease(runId, {
          executorId,
          patch: {},
          now: clock(),
          leaseExpiresAt: new Date(clock().getTime() + DEFAULT_LEASE_TTL_MS)
        });
      }

      let reachedWriteCap = false;
      let lastProcessedInBatch = null;
      for (const product of batch) {
        if (safeMaxPlannedWrites !== null && counters.plannedCount >= safeMaxPlannedWrites) {
          reachedWriteCap = true;
          break;
        }
        const pidStr = String(product._id);
        if (reconciledIds.has(pidStr)) {
          continue;
        }
        counters.processedCount += 1;
        lastProcessedInBatch = product._id;

        if (isInternalOrSuspectProvenance(product)) {
          counters.skippedCount += 1;
          continue;
        }

        const plan = planProductEnrichment(product, { clock });
        if (
          plan.action === PLAN_ACTIONS.SKIP_INTERNAL ||
          plan.action === PLAN_ACTIONS.SKIP_PROTECTED ||
          plan.action === PLAN_ACTIONS.NO_CHANGE
        ) {
          counters.skippedCount += 1;
          continue;
        }

        if (plan.outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS || plan.action === PLAN_ACTIONS.REVIEW_REQUIRED) {
          counters.reviewRequiredCount += 1;
          if (manualReviewEntries.length < MAX_MANUAL_REVIEW_REPORT_ENTRIES) {
            manualReviewEntries.push(buildManualReviewEntry({ product, plan }));
          }
          continue;
        }

        if (plan.action === PLAN_ACTIONS.SKIP_UNCLASSIFIED && !includeUnclassifiedWrites) {
          counters.skippedCount += 1;
          continue;
        }

        const effectiveAction = plan.action === PLAN_ACTIONS.SKIP_UNCLASSIFIED
          ? PLAN_ACTIONS.CREATE_METADATA
          : plan.action;
        const proposedMeta = stripDisallowedSnapshotKeys({
          ...plan.proposedMeta,
          isStale: false,
          updatedAt: clock()
        });
        delete proposedMeta.staleReason;

        const valCheck = validateMutationSnapshotWithMongoose(proposedMeta);
        if (!valCheck.valid) {
          counters.failedCount += 1;
          continue;
        }

        counters.plannedCount += 1;
        const prevMetaClean = product.searchMeta ? stripDisallowedSnapshotKeys(product.searchMeta) : null;
        const operationId = `${runId}::${pidStr}::${effectiveAction}`;
        const prevUpdatedAt = prevMetaClean?.updatedAt
          ? (prevMetaClean.updatedAt instanceof Date ? prevMetaClean.updatedAt : new Date(prevMetaClean.updatedAt))
          : null;
        const expectedUpdatedAt = proposedMeta.updatedAt instanceof Date
          ? proposedMeta.updatedAt
          : new Date(proposedMeta.updatedAt);

        // STAGE 5: Write-Ahead Journal Entry persisted BEFORE touching Product
        await adapter.createJournalEntry({
          runId,
          productId: product._id,
          operationId,
          hadPreviousMeta: Boolean(prevMetaClean),
          previousSearchMeta: prevMetaClean,
          proposedSearchMeta: proposedMeta,
          previousUpdatedAt: prevUpdatedAt && !Number.isNaN(prevUpdatedAt.getTime()) ? prevUpdatedAt : null,
          expectedUpdatedAt,
          relevantInputFingerprint: plan.fingerprint,
          status: JOURNAL_ENTRY_STATUSES.PREPARED_WRITE,
          createdAt: clock(),
          updatedAt: clock(),
          failureReason: null
        });

        // STAGE 6: Conditional CAS Product Update with bounded transient retries
        const effectivePlan = { ...plan, action: effectiveAction, proposedMeta };
        const casOp = buildEnrichmentCasFilter(product, effectivePlan);
        if (!casOp) {
          await adapter.updateJournalStatus(runId, product._id, {
            status: JOURNAL_ENTRY_STATUSES.CONFLICT_SKIPPED,
            updatedAt: clock(),
            failureReason: 'Missing CAS filter predicate'
          });
          counters.conflictCount += 1;
          continue;
        }

        try {
          const writeRes = await executeWithRetry(() => adapter.updateProductConditional(casOp.filter, casOp.update, {
            runId,
            productId: pidStr,
            leaseOwner: executorId
          }));
          if (writeRes.modifiedCount > 0) {
            await adapter.updateJournalStatus(runId, product._id, {
              status: JOURNAL_ENTRY_STATUSES.APPLIED,
              updatedAt: clock(),
              failureReason: null
            });
            counters.appliedCount += 1;
          } else {
            await adapter.updateJournalStatus(runId, product._id, {
              status: JOURNAL_ENTRY_STATUSES.CONFLICT_SKIPPED,
              updatedAt: clock(),
              failureReason: 'CAS conflict: product or metadata modified concurrently'
            });
            counters.conflictCount += 1;
          }
        } catch (writeErr) {
          if (writeErr && writeErr.isProcessCrash) {
            throw writeErr;
          }
          await adapter.updateJournalStatus(runId, product._id, {
            status: JOURNAL_ENTRY_STATUSES.FAILED,
            updatedAt: clock(),
            failureReason: String(writeErr?.message || 'Product CAS update failed').slice(0, 230)
          });
          counters.failedCount += 1;
        }
      }

      // STAGE 8: Persist checkpoint & renew lease atomically using executor ownership
      const checkpointId = lastProcessedInBatch || (batch.length > 0 ? batch[batch.length - 1]._id : null);
      if (checkpointId) {
        await adapter.renewRunLease(runId, {
          executorId,
          patch: {
            lastCommittedProductId: checkpointId,
            ...counters
          },
          now: clock(),
          leaseExpiresAt: new Date(clock().getTime() + DEFAULT_LEASE_TTL_MS)
        });
      }
      if (safeBatchDelayMs > 0 && !reachedWriteCap) {
        await new Promise((resolve) => setTimeout(resolve, safeBatchDelayMs));
      }
      return reachedWriteCap;
    };

    while (true) {
      if (safeMaxPlannedWrites !== null && counters.plannedCount >= safeMaxPlannedWrites) {
        break;
      }
      const doc = await cursor.next();
      if (!doc) break;
      pendingBatch.push(doc);
      if (pendingBatch.length >= safeBatchSize) {
        const chunk = pendingBatch;
        pendingBatch = [];
        const stopNow = await processBatch(chunk);
        if (stopNow) break;
      }
    }
    if (pendingBatch.length > 0 && !(safeMaxPlannedWrites !== null && counters.plannedCount >= safeMaxPlannedWrites)) {
      await processBatch(pendingBatch);
    }

    const finalStatus = counters.conflictCount > 0 || counters.failedCount > 0
      ? RUN_STATUSES.COMPLETED_WITH_CONFLICTS
      : RUN_STATUSES.COMPLETED;

    await adapter.releaseRunLease(runId, {
      executorId,
      toStatus: finalStatus,
      patch: {
        completedAt: clock(),
        ...counters
      },
      now: clock()
    });

    return {
      runId,
      mode: normalizedMode,
      executionScope,
      status: finalStatus,
      summary: { ...counters },
      manualReviewReport: manualReviewEntries
    };
  } catch (err) {
    await adapter.releaseRunLease(runId, {
      executorId,
      toStatus: RUN_STATUSES.FAILED,
      patch: {
        errorSummary: String(err?.message || 'Migration aborted').slice(0, 290),
        ...counters
      },
      now: clock()
    });
    throw err;
  } finally {
    if (cursor && typeof cursor.close === 'function') {
      await cursor.close();
    }
  }
}

async function executeReadOnlyMigrationPlan({
  adapter,
  mode,
  operationType,
  runId,
  batchSize,
  targetDbIdentity,
  targetCollection = 'products',
  executionScope = 'FULL',
  maxPlannedWrites = null,
  includeUnclassifiedWrites,
  maxId = null,
  clock
}) {
  const safeBatchSize = Math.min(MAX_MIGRATION_BATCH_SIZE, Math.max(1, Number(batchSize) || DEFAULT_MIGRATION_BATCH_SIZE));
  const cursor = adapter.openProductCursor({ batchSize: safeBatchSize, ...(maxId ? { maxId } : {}) });
  const counters = {
    processedCount: 0,
    plannedCount: 0,
    appliedCount: 0,
    skippedCount: 0,
    conflictCount: 0,
    failedCount: 0,
    reviewRequiredCount: 0,
    verifiedCount: 0,
    mismatchCount: 0
  };
  const plannedItems = [];
  const manualReviewEntries = [];

  try {
    let pending = [];
    const inspectBatch = (batch) => {
      if (batch.length > adapter.telemetry.maxBatchObserved) {
        adapter.telemetry.maxBatchObserved = batch.length;
      }
      for (const product of batch) {
        if (mode === MIGRATION_MODES.DRY_RUN && maxPlannedWrites !== null && plannedItems.length >= maxPlannedWrites) {
          break;
        }
        counters.processedCount += 1;
        if (isInternalOrSuspectProvenance(product)) {
          if (mode === MIGRATION_MODES.VERIFY) counters.verifiedCount += 1;
          else counters.skippedCount += 1;
          continue;
        }
        const plan = planProductEnrichment(product, { clock });

        if (mode === MIGRATION_MODES.VERIFY) {
          if (plan.action === PLAN_ACTIONS.NO_CHANGE || plan.action === PLAN_ACTIONS.SKIP_INTERNAL || plan.action === PLAN_ACTIONS.SKIP_PROTECTED) {
            counters.verifiedCount += 1;
          } else {
            counters.mismatchCount += 1;
          }
          continue;
        }

        if (
          plan.action === PLAN_ACTIONS.SKIP_INTERNAL ||
          plan.action === PLAN_ACTIONS.SKIP_PROTECTED ||
          plan.action === PLAN_ACTIONS.NO_CHANGE
        ) {
          counters.skippedCount += 1;
          continue;
        }
        if (plan.outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS || plan.action === PLAN_ACTIONS.REVIEW_REQUIRED) {
          counters.reviewRequiredCount += 1;
          if (manualReviewEntries.length < MAX_MANUAL_REVIEW_REPORT_ENTRIES) {
            manualReviewEntries.push(buildManualReviewEntry({ product, plan }));
          }
          continue;
        }
        if (plan.action === PLAN_ACTIONS.SKIP_UNCLASSIFIED && !includeUnclassifiedWrites) {
          counters.skippedCount += 1;
          continue;
        }

        counters.plannedCount += 1;
        const effectiveAction = plan.action === PLAN_ACTIONS.SKIP_UNCLASSIFIED
          ? PLAN_ACTIONS.CREATE_METADATA
          : plan.action;
        plannedItems.push({
          productId: String(product._id),
          action: effectiveAction,
          relevantInputFingerprint: plan.fingerprint,
          previousMetaRevision: extractPreviousMetaRevision(product),
          intendedMutation: canonicalizeProposedMutation(effectiveAction, plan.proposedMeta)
        });
      }
    };

    while (true) {
      if (mode === MIGRATION_MODES.DRY_RUN && maxPlannedWrites !== null && plannedItems.length >= maxPlannedWrites) {
        break;
      }
      const doc = await cursor.next();
      if (!doc) break;
      pending.push(doc);
      if (pending.length >= safeBatchSize) {
        const chunk = pending;
        pending = [];
        inspectBatch(chunk);
      }
    }
    if (pending.length > 0 && !(mode === MIGRATION_MODES.DRY_RUN && maxPlannedWrites !== null && plannedItems.length >= maxPlannedWrites)) {
      inspectBatch(pending);
    }
  } finally {
    if (cursor && typeof cursor.close === 'function') {
      await cursor.close();
    }
  }

  const planScopeMode = mode === MIGRATION_MODES.VERIFY ? MIGRATION_MODES.VERIFY : MIGRATION_MODES.APPLY;
  return {
    runId,
    mode,
    operationType,
    targetDbIdentity,
    targetCollection,
    executionScope,
    maxPlannedWrites: mode === MIGRATION_MODES.DRY_RUN ? maxPlannedWrites : null,
    authorizedProductIds: plannedItems.map((p) => p.productId),
    planHash: computePlanHash(plannedItems, {
      mode: planScopeMode,
      targetDbIdentity,
      targetCollection,
      executionScope,
      maxPlannedWrites: mode === MIGRATION_MODES.DRY_RUN ? maxPlannedWrites : null,
      operationType,
      includeUnclassifiedWrites: Boolean(includeUnclassifiedWrites)
    }),
    writesExecuted: 0,
    summary: counters,
    manualReviewReport: manualReviewEntries,
    manualReviewCsv: formatManualReviewCsv(manualReviewEntries)
  };
}

/**
 * Executes conditional non-destructive rollback for `runId` based strictly on applied durable journal entries.
 */
async function executeEnrichmentRollback({
  adapter,
  runId,
  executorId = `exec_rb_${process.pid}_${crypto.randomBytes(8).toString('hex')}`,
  targetConfig = {},
  clock = () => new Date()
}) {
  validateTargetAndAuthorization({
    mode: MIGRATION_MODES.ROLLBACK,
    targetConfig,
    adapter
  });

  const runDoc = await adapter.findRun(runId);
  if (!runDoc) {
    throw new Error(`ROLLBACK_ERROR: Run '${runId}' not found.`);
  }

  if (runDoc.status === RUN_STATUSES.ROLLED_BACK) {
    return {
      runId,
      mode: MIGRATION_MODES.ROLLBACK,
      status: RUN_STATUSES.ROLLED_BACK,
      summary: {
        rollbackCount: runDoc.rollbackCount || 0,
        rollbackConflictCount: runDoc.rollbackConflictCount || 0,
        rollbackSkippedCount: runDoc.rollbackSkippedCount || 0
      }
    };
  }

  await adapter.acquireExistingRunLease({
    runId,
    fromAllowedStatuses: [
      RUN_STATUSES.PAUSED,
      RUN_STATUSES.FAILED,
      RUN_STATUSES.COMPLETED,
      RUN_STATUSES.COMPLETED_WITH_CONFLICTS,
      RUN_STATUSES.ROLLBACK_PARTIAL
    ],
    toStatus: RUN_STATUSES.ROLLING_BACK,
    executionMode: MIGRATION_MODES.ROLLBACK,
    executorId,
    now: clock(),
    leaseExpiresAt: new Date(clock().getTime() + DEFAULT_LEASE_TTL_MS),
    forceRecoverStale: Boolean(targetConfig.confirmPreviousExecutorStopped)
  });

  const entries = await adapter.findJournalEntries({
    runId,
    statusIn: [JOURNAL_ENTRY_STATUSES.APPLIED, JOURNAL_ENTRY_STATUSES.PREPARED_ROLLBACK]
  });

  let rollbackCount = runDoc.rollbackCount || 0;
  let rollbackConflictCount = runDoc.rollbackConflictCount || 0;
  let rollbackSkippedCount = runDoc.rollbackSkippedCount || 0;

  try {
    for (const entry of entries) {
      const liveProduct = await adapter.findProductById(entry.productId);
      if (!liveProduct) {
        await adapter.updateJournalStatus(runId, entry.productId, {
          status: JOURNAL_ENTRY_STATUSES.ROLLBACK_SKIPPED,
          updatedAt: clock(),
          failureReason: 'Product deleted prior to rollback; not recreated'
        });
        rollbackSkippedCount += 1;
        continue;
      }

      if (liveProduct.catalogSource === 'shopping_slip_internal' || isProtectedMetadataSource(liveProduct.searchMeta)) {
        await adapter.updateJournalStatus(runId, entry.productId, {
          status: JOURNAL_ENTRY_STATUSES.ROLLBACK_CONFLICT,
          updatedAt: clock(),
          failureReason: 'Protected or internal provenance blocks rollback'
        });
        rollbackConflictCount += 1;
        continue;
      }

      // Check Crash E: if already rolled back previously before journal updated
      if (entry.status === JOURNAL_ENTRY_STATUSES.PREPARED_ROLLBACK) {
        const liveMeta = liveProduct.searchMeta || null;
        const alreadyRestored = entry.hadPreviousMeta
          ? Boolean(liveMeta && liveMeta.inputFingerprint === entry.previousSearchMeta?.inputFingerprint && serializeProductDatesEqual(liveMeta.updatedAt, entry.previousUpdatedAt))
          : !liveMeta;
        if (alreadyRestored) {
          await adapter.updateJournalStatus(runId, entry.productId, {
            status: JOURNAL_ENTRY_STATUSES.ROLLED_BACK,
            updatedAt: clock(),
            failureReason: null
          });
          rollbackCount += 1;
          continue;
        }
      }

      // Ensure live classification inputs still match what this migration enriched
      if (buildEnrichmentFingerprint(liveProduct) !== entry.relevantInputFingerprint) {
        await adapter.updateJournalStatus(runId, entry.productId, {
          status: JOURNAL_ENTRY_STATUSES.ROLLBACK_CONFLICT,
          updatedAt: clock(),
          failureReason: 'Classification inputs modified since migration'
        });
        rollbackConflictCount += 1;
        continue;
      }

      // Mark PREPARED_ROLLBACK before executing product rollback CAS
      await adapter.updateJournalStatus(runId, entry.productId, {
        status: JOURNAL_ENTRY_STATUSES.PREPARED_ROLLBACK,
        updatedAt: clock()
      });

      const casOp = buildExactRollbackCasOperation({ ...entry, status: JOURNAL_ENTRY_STATUSES.APPLIED });
      if (!casOp) {
        await adapter.updateJournalStatus(runId, entry.productId, {
          status: JOURNAL_ENTRY_STATUSES.ROLLBACK_CONFLICT,
          updatedAt: clock(),
          failureReason: 'Invalid rollback CAS predicate'
        });
        rollbackConflictCount += 1;
        continue;
      }

      if (typeof adapter.renewRunLease === 'function') {
        await adapter.renewRunLease(runId, {
          executorId,
          patch: {},
          now: clock(),
          leaseExpiresAt: new Date(clock().getTime() + DEFAULT_LEASE_TTL_MS)
        });
      }

      const rbRes = await adapter.updateProductConditional(casOp.filter, casOp.update, {
        runId,
        productId: String(entry.productId),
        phaseTag: 'rollback',
        leaseOwner: executorId
      });
      if (rbRes.modifiedCount > 0) {
        await adapter.updateJournalStatus(runId, entry.productId, {
          status: JOURNAL_ENTRY_STATUSES.ROLLED_BACK,
          updatedAt: clock(),
          failureReason: null
        });
        rollbackCount += 1;
      } else {
        await adapter.updateJournalStatus(runId, entry.productId, {
          status: JOURNAL_ENTRY_STATUSES.ROLLBACK_CONFLICT,
          updatedAt: clock(),
          failureReason: 'Metadata superseded by newer write or edit'
        });
        rollbackConflictCount += 1;
      }
    }

    const finalStatus = rollbackConflictCount > 0
      ? RUN_STATUSES.ROLLBACK_PARTIAL
      : RUN_STATUSES.ROLLED_BACK;

    await adapter.releaseRunLease(runId, {
      executorId,
      toStatus: finalStatus,
      patch: {
        completedAt: clock(),
        rollbackCount,
        rollbackConflictCount,
        rollbackSkippedCount
      },
      now: clock()
    });

    return {
      runId,
      mode: MIGRATION_MODES.ROLLBACK,
      status: finalStatus,
      summary: {
        rollbackCount,
        rollbackConflictCount,
        rollbackSkippedCount
      }
    };
  } catch (err) {
    await adapter.releaseRunLease(runId, {
      executorId,
      toStatus: RUN_STATUSES.FAILED,
      patch: {
        errorSummary: String(err?.message || 'Rollback aborted').slice(0, 290),
        rollbackCount,
        rollbackConflictCount,
        rollbackSkippedCount
      },
      now: clock()
    });
    throw err;
  }
}

module.exports = {
  DEFAULT_MIGRATION_BATCH_SIZE,
  MAX_MIGRATION_BATCH_SIZE,
  PILOT_MAX_WRITES,
  CONSERVATIVE_LIVE_MAX_BATCH_SIZE,
  MAX_TRANSIENT_RETRIES,
  PRODUCT_PROJECTION,
  isInternalOrSuspectProvenance,
  redactTargetDbIdentity,
  isProductionTargetBlocked,
  validateTargetAndAuthorization,
  validateMutationSnapshotWithMongoose,
  PLAN_HASH_VERSION,
  extractPreviousMetaRevision,
  canonicalizeProposedMutation,
  computePlanHash,
  createOfflineMigrationAdapter,
  executeEnrichmentMigration,
  executeEnrichmentRollback,
  buildManualReviewEntry,
  formatManualReviewCsv,
  buildExactRollbackCasOperation
};
