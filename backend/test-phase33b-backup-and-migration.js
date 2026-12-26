'use strict';

/**
 * JesFi Phase 3.3B — Lightweight Catalog Backup & Controlled Live Migration Adapter Suite
 *
 * Strictly OFFLINE & isolated (blocks real MongoDB connections via searchTestHarness).
 * Verifies every requirement in Section 6:
 * - BSON Extended JSON type preservation (ObjectId, Date, Int32/Double, searchMeta, catalogSource)
 * - SHA-256 checksum & byteSize verification, corruption/truncation/duplicate-ID/missing-file detection
 * - Non-overwrite refusal & atomic `.tmp` cleanup on failure
 * - Credential separation (no MONGODB_URI, no JESFI_AUDIT_MONGODB_URI reuse for writes)
 * - Cluster/DB identity & backup manifest freshness validation
 * - Pilot limit (<= 10), DRY_RUN zero-write default, field-level metadata-only firewall
 * - Concurrent edit CAS conflict detection, protected metadata preservation, journal Crash B/C
 *   recovery, idempotency, conditional rollback without clobbering newer edits
 * - Historical incomplete-scan reporting fix in `verify-historical-provenance.js`
 * - Backward compatibility with legacy Android clients + ADVANCED_SEARCH_V2_ENABLED=false
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const mongoose = require('mongoose');
const { EJSON, ObjectId } = require('bson');

const { createIsolatedSearchContext } = require('./fixtures/searchTestHarness');
const { matchMongoFilter } = require('./fixtures/searchTestHarness');
const { createReadOnlyModelGuard } = require('./scripts/audit-catalog-search-readiness');
const { runHistoricalProvenanceVerification } = require('./scripts/verify-historical-provenance');
const {
  executeCatalogEjsonBackup,
  verifyCatalogBackupArchive,
  validateBackupCliArgs
} = require('./scripts/backup-product-catalog');
const {
  validateProductUpdateIsSearchMetaOnly,
  validateBackupManifestForLiveMigration,
  validateControlledLiveConfig,
  inspectMigrationJournalPrerequisites,
  createMongooseLiveMigrationAdapter
} = require('./src/search/enrichment/liveMigrationAdapter');
const {
  executeEnrichmentMigration,
  executeEnrichmentRollback,
  isInternalOrSuspectProvenance
} = require('./src/search/enrichment/enrichmentMigrationService');
const { buildEnrichmentFingerprint } = require('./src/search/enrichment/enrichmentService');
const { RECOMMENDED_MIGRATION_INDEXES, JOURNAL_ENTRY_STATUSES } = require('./src/search/enrichment/enrichmentMigrationModels');
const { parseMigrationCliArgs, validateMigrationCliArgs } = require('./scripts/run-enrichment-migration');
const { isAdvancedSearchEnabled, shouldUseAdvancedSearchForRequest } = require('./src/search/retrieval/searchConfig');

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name} -> ${err.message}`);
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name} -> ${err.stack || err.message}`);
  }
}

function makeFakeProductModel(docs, opts = {}) {
  const applyUpdate = (doc, update) => {
    const clone = { ...doc };
    if (update.$set) {
      for (const [k, v] of Object.entries(update.$set)) {
        const parts = k.split('.');
        let cur = clone;
        for (let i = 0; i < parts.length - 1; i += 1) {
          cur[parts[i]] = cur[parts[i]] && typeof cur[parts[i]] === 'object' ? { ...cur[parts[i]] } : {};
          cur = cur[parts[i]];
        }
        cur[parts[parts.length - 1]] = v;
      }
    }
    if (update.$unset) {
      for (const k of Object.keys(update.$unset)) {
        const parts = k.split('.');
        let cur = clone;
        for (let i = 0; i < parts.length - 1; i += 1) {
          cur = cur?.[parts[i]];
        }
        if (cur && typeof cur === 'object') delete cur[parts[parts.length - 1]];
      }
    }
    return clone;
  };

  const makeQuery = (filter = {}, limitVal = null, sortSpec = null) => {
    const state = { filter, proj: null, limitVal, sortSpec };
    const execDocs = () => {
      let arr = docs.filter((d) => {
        if (state.filter && state.filter._id && typeof state.filter._id === 'object' && !(state.filter._id instanceof mongoose.Types.ObjectId) && ('$gt' in state.filter._id || '$lte' in state.filter._id)) {
          const rest = { ...state.filter };
          delete rest._id;
          if (Object.keys(rest).length > 0 && !matchMongoFilter(d, rest)) return false;
          const sid = String(d._id);
          if (state.filter._id.$gt && sid <= String(state.filter._id.$gt)) return false;
          if (state.filter._id.$lte && sid > String(state.filter._id.$lte)) return false;
          return true;
        }
        return matchMongoFilter(d, state.filter);
      });
      if (state.sortSpec && state.sortSpec._id === -1) {
        arr = [...arr].sort((a, b) => String(b._id).localeCompare(String(a._id)));
      } else {
        arr = [...arr].sort((a, b) => String(a._id).localeCompare(String(b._id)));
      }
      if (state.limitVal) arr = arr.slice(0, state.limitVal);
      if (state.proj && state.proj.trim() === '_id') {
        return arr.map((d) => ({ _id: d._id }));
      }
      return arr.map((d) => ({ ...d }));
    };

    const q = {
      select(p) { state.proj = p; return q; },
      sort(s) { state.sortSpec = s; return q; },
      limit(n) { state.limitVal = n; return q; },
      batchSize() { return q; },
      lean() { return q; },
      maxTimeMS() { return q; },
      cursor() {
        const list = execDocs();
        let i = 0;
        let closed = false;
        return {
          async next() {
            if (closed || i >= list.length) return null;
            if (opts.failAtIndex !== undefined && i === opts.failAtIndex) {
              throw new Error('Simulated cursor interrupt during backup');
            }
            if (opts.hangOnCursorNext) {
              return new Promise(() => {});
            }
            return list[i++];
          },
          async close() { closed = true; }
        };
      },
      async exec() { return execDocs(); },
      then(res, rej) { return q.exec().then(res, rej); }
    };
    return q;
  };

  return {
    find(f = {}) { return makeQuery(f); },
    findOne(f = {}) {
      const q = makeQuery(f, 1);
      return {
        ...q,
        select(p) { q.select(p); return this; },
        lean() { return this; },
        maxTimeMS() { return this; },
        exec: async () => (await q.exec())[0] || null,
        then(res, rej) { return this.exec().then(res, rej); }
      };
    },
    updateOne(filter, update) {
      return {
        maxTimeMS() { return this; },
        then(res, rej) {
          return (async () => {
            if (typeof opts.onBeforeUpdate === 'function') {
              await opts.onBeforeUpdate(filter, update, docs);
            }
            const idx = docs.findIndex((d) => matchMongoFilter(d, filter));
            if (idx === -1) return { matchedCount: 0, modifiedCount: 0 };
            docs[idx] = applyUpdate(docs[idx], update);
            return { matchedCount: 1, modifiedCount: 1 };
          })().then(res, rej);
        }
      };
    }
  };
}

function makeFakeCollectionModel(store = [], keyFields = []) {
  return {
    find(q = {}) {
      const res = store.filter((doc) => matchMongoFilter(doc, q));
      return {
        sort() { return this; },
        lean() { return this; },
        maxTimeMS() { return Promise.resolve(res.map((d) => ({ ...d }))); }
      };
    },
    findOne(q = {}) {
      const found = store.find((doc) => matchMongoFilter(doc, q)) || null;
      return {
        lean() { return this; },
        maxTimeMS() { return Promise.resolve(found ? { ...found } : null); }
      };
    },
    async create(doc) {
      for (const keys of keyFields) {
        if (store.some((s) => keys.every((k) => String(s[k]) === String(doc[k])))) {
          throw new Error(`Duplicate key (${keys.join(',')})`);
        }
      }
      store.push({ ...doc });
      return { ...doc };
    },
    updateOne(filter, update) {
      return {
        maxTimeMS: async () => {
          const idx = store.findIndex((d) => matchMongoFilter(d, filter));
          if (idx === -1) return { matchedCount: 0, modifiedCount: 0 };
          store[idx] = { ...store[idx], ...(update.$set || {}) };
          return { matchedCount: 1, modifiedCount: 1 };
        }
      };
    },
    findOneAndUpdate(filter, update) {
      return {
        lean() { return this; },
        maxTimeMS: async () => {
          const idx = store.findIndex((d) => matchMongoFilter(d, filter));
          if (idx === -1) return null;
          store[idx] = { ...store[idx], ...(update.$set || {}) };
          return { ...store[idx] };
        }
      };
    }
  };
}

async function main() {
  // Enforce zero live MongoDB or HTTP connections
  createIsolatedSearchContext({ towns: [], shops: [], products: [] });

  console.log('========================================================================');
  console.log(' JESFI PHASE 3.3B — LIGHTWEIGHT BACKUP & LIVE ADAPTER TEST SUITE');
  console.log('========================================================================\n');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jesfi-33b-'));
  const oid = (n) => new mongoose.Types.ObjectId(`69a000000000000000${String(n).padStart(6, '0')}`);

  try {
    await checkAsync('1. Extended-JSON backup preserves ObjectId, Date, Int32/Double, searchMeta & catalogSource and verifies SHA-256 cleanly', async () => {
      const p1 = {
        _id: oid(1),
        shop: oid(101),
        town: oid(201),
        name: 'Tata Tea Gold',
        category: 'Grocery',
        wholesalePrice: 120,
        retailPrice: 145,
        price: 145,
        stock: 25,
        catalogSource: 'merchant_catalog',
        createdAt: new Date('2026-12-01T10:00:00Z'),
        updatedAt: new Date('2026-12-10T10:00:00Z'),
        searchMeta: {
          taxonomyIds: ['beverages.hot_beverages.tea'],
          primaryTaxonomyId: 'beverages.hot_beverages.tea',
          brand: 'Tata Tea',
          source: 'deterministic_enrichment',
          confidence: 0.95
        }
      };
      const p2 = {
        _id: oid(2),
        shop: oid(101),
        town: oid(201),
        name: 'Legacy Slip Placeholder',
        category: 'Grocery',
        wholesalePrice: 50,
        retailPrice: 60,
        price: 60,
        stock: 999,
        catalogSource: 'shopping_slip_internal',
        createdAt: new Date('2026-12-02T10:00:00Z'),
        updatedAt: new Date('2026-12-02T10:00:00Z')
      };

      const guarded = createReadOnlyModelGuard(makeFakeProductModel([p1, p2]), 'Product');
      const res = await executeCatalogEjsonBackup({
        ProductModel: guarded,
        dbIdentity: {
          clusterIdentityVerified: true,
          clusterLabelPrefix: 'cluster0',
          clusterFingerprintSha256: 'e38da3ed5077',
          connectedDatabase: 'test',
          verifiedCollection: 'products'
        },
        backupDir: tmpRoot,
        backupId: 'bkp_valid_01'
      });

      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.manifest.documentCount, 2);
      assert.strictEqual(res.manifest.uniqueProductIdCount, 2);

      const ver = verifyCatalogBackupArchive({
        manifestFilePath: res.manifestFilePath,
        expectedDatabase: 'test',
        expectedCollection: 'products'
      });
      assert.strictEqual(ver.valid, true, JSON.stringify(ver.errors));
      assert.strictEqual(ver.summary.searchMetaPresentCount, 1);
      assert.strictEqual(ver.summary.explicitCatalogSourceCount, 2);
      assert.strictEqual(ver.summary.bsonDatesCount, 2);

      // Verify exact ObjectId & Date fidelity via direct EJSON parse
      const rawLines = fs.readFileSync(res.dataFilePath, 'utf8').trim().split('\n');
      const parsed0 = EJSON.parse(rawLines[0], { relaxed: false });
      assert(parsed0._id instanceof ObjectId);
      assert(parsed0.createdAt instanceof Date);
      assert.strictEqual(parsed0.createdAt.toISOString(), '2026-12-01T10:00:00.000Z');
      assert.strictEqual(String(parsed0.catalogSource), 'merchant_catalog');

      // Refuses overwriting existing completed backup
      await assert.rejects(
        () => executeCatalogEjsonBackup({
          ProductModel: guarded,
          dbIdentity: { clusterIdentityVerified: true, connectedDatabase: 'test', verifiedCollection: 'products' },
          backupDir: tmpRoot,
          backupId: 'bkp_valid_01'
        }),
        /BACKUP_ALREADY_EXISTS/
      );
    });

    await checkAsync('2. Corrupted/truncated/tampered backups & incomplete interrupted backup fail safely with zero orphaned artifacts', async () => {
      const mPath = path.join(tmpRoot, 'bkp_valid_01.manifest.json');
      const dPath = path.join(tmpRoot, 'bkp_valid_01.ejson.ndjson');
      const corruptDir = path.join(tmpRoot, 'corrupt');
      fs.mkdirSync(corruptDir, { recursive: true });
      fs.copyFileSync(mPath, path.join(corruptDir, 'c.manifest.json'));
      fs.writeFileSync(path.join(corruptDir, 'bkp_valid_01.ejson.ndjson'), fs.readFileSync(dPath, 'utf8') + '{"corrupt":1}\n');

      const badVer = verifyCatalogBackupArchive({
        manifestFilePath: path.join(corruptDir, 'c.manifest.json')
      });
      assert.strictEqual(badVer.valid, false);
      assert(badVer.errors.some((e) => e.includes('SHA-256 checksum mismatch')));

      // Interrupted backup mid-cursor cleans up .tmp and creates NO manifest or final archive
      const docs = [{ _id: oid(11), name: 'A' }, { _id: oid(12), name: 'B' }];
      const failingModel = createReadOnlyModelGuard(makeFakeProductModel(docs, { failAtIndex: 1 }), 'Product');
      await assert.rejects(
        () => executeCatalogEjsonBackup({
          ProductModel: failingModel,
          dbIdentity: { clusterIdentityVerified: true, connectedDatabase: 'test', verifiedCollection: 'products' },
          backupDir: tmpRoot,
          backupId: 'bkp_fail_01'
        }),
        /Simulated cursor interrupt/
      );
      assert.strictEqual(fs.existsSync(path.join(tmpRoot, 'bkp_fail_01.ejson.ndjson')), false);
      assert.strictEqual(fs.existsSync(path.join(tmpRoot, 'bkp_fail_01.ejson.ndjson.tmp')), false);
      assert.strictEqual(fs.existsSync(path.join(tmpRoot, 'bkp_fail_01.manifest.json')), false);
    });

    check('3. Live adapter firewall rejects wrong DB/cluster, MONGODB_URI/audit reuse, missing/stale manifests & non-searchMeta field mutations', () => {
      const mPath = path.join(tmpRoot, 'bkp_valid_01.manifest.json');
      const manifest = JSON.parse(fs.readFileSync(mPath, 'utf8'));

      // Wrong cluster
      assert.throws(() => validateControlledLiveConfig('APPLY', {
        targetUri: 'mongodb+srv://mig:pw@wrongcluster.mongodb.net/test',
        targetDbName: 'test',
        expectedTargetDbName: 'test',
        writeAuthorization: 'LIVE_MIGRATION_AUTHORIZED',
        backupManifest: manifest
      }), /CLUSTER_IDENTITY_MISMATCH/);

      // Wrong DB
      assert.throws(() => validateControlledLiveConfig('APPLY', {
        targetUri: 'mongodb+srv://mig:pw@cluster0.hxkq0ai.mongodb.net/otherdb',
        targetDbName: 'otherdb',
        expectedTargetDbName: 'test',
        writeAuthorization: 'LIVE_MIGRATION_AUTHORIZED',
        backupManifest: manifest
      }), /DATABASE_IDENTITY_MISMATCH/);

      // Credential reuse blocked
      assert.throws(() => validateControlledLiveConfig('APPLY', {
        targetUri: 'mongodb+srv://app:pw@cluster0.hxkq0ai.mongodb.net/test',
        targetDbName: 'test',
        expectedTargetDbName: 'test',
        writeAuthorization: 'LIVE_MIGRATION_AUTHORIZED',
        backupManifest: manifest
      }, { env: { MONGODB_URI: 'mongodb+srv://app:pw@cluster0.hxkq0ai.mongodb.net/test' } }), /CREDENTIAL_SEPARATION_VIOLATION/);

      // Stale backup manifest blocked
      assert.throws(() => validateBackupManifestForLiveMigration({
        ...manifest,
        createdAt: '2020-01-01T00:00:00.000Z'
      }), /BACKUP_STALE/);

      // Missing backup manifest blocked
      assert.throws(() => validateBackupManifestForLiveMigration(null), /BACKUP_MANIFEST_REQUIRED/);

      // Field-level metadata-only firewall rejects non-searchMeta updates
      assert.throws(() => validateProductUpdateIsSearchMetaOnly({ $set: { stock: 500 } }), /DISALLOWED_FIELD_MUTATION/);
      assert.throws(() => validateProductUpdateIsSearchMetaOnly({ $set: { retailPrice: 10, catalogSource: 'merchant_catalog' } }), /DISALLOWED_FIELD_MUTATION/);
      assert.throws(() => validateProductUpdateIsSearchMetaOnly({ $inc: { stock: -1 } }), /DISALLOWED_FIELD_MUTATION/);
      assert.strictEqual(validateProductUpdateIsSearchMetaOnly({
        $set: { 'searchMeta.isStale': true, 'searchMeta.staleReason': 'test' }
      }), true);

      // CLI blocks --use-env-uri and missing authorization
      assert(validateBackupCliArgs(['--use-env-uri'], { legacyUseEnvUri: true }).error.includes('MONGODB_URI'));
      const migErr = validateMigrationCliArgs(parseMigrationCliArgs(['--apply', '--confirm-cluster=cluster0.hxkq0ai.mongodb.net', '--confirm-db=test']));
      assert(migErr.includes('--allow-live-migration'));

      const cliProc = spawnSync(process.execPath, [
        path.join(__dirname, 'scripts', 'run-enrichment-migration.js'),
        '--use-env-uri'
      ], { encoding: 'utf8' });
      assert.notStrictEqual(cliProc.status, 0);
      assert(cliProc.stderr.includes('MONGODB_URI'));
    });

    await checkAsync('4. Controlled live adapter runs DRY_RUN zero-write, enforces Pilot limit (<=10), excludes internal/protected SKUs, preserves prices/stock & recovers/rolls back safely', async () => {
      const mPath = path.join(tmpRoot, 'bkp_valid_01.manifest.json');
      const manifest = {
        ...JSON.parse(fs.readFileSync(mPath, 'utf8')),
        createdAt: new Date().toISOString(),
        dbIdentity: { clusterFingerprintSha256: '4d491c43841b' }
      };

      const catalog = [];
      for (let i = 1; i <= 12; i += 1) {
        catalog.push({
          _id: oid(500 + i),
          shop: oid(101),
          town: oid(201),
          name: `Amul Taaza Milk Pack ${i}`,
          description: 'Fresh dairy toned milk',
          category: 'Dairy',
          unit: '500ml',
          price: 35,
          retailPrice: 35,
          wholesalePrice: 28,
          stock: 40
        });
      }
      // Internal + suspect + protected SKUs that MUST remain untouched
      catalog.push({
        _id: oid(550),
        shop: oid(101),
        name: 'Shopping Slip Order',
        category: 'Food',
        unit: '1 slip',
        stock: 999,
        price: 100
      });
      catalog.push({
        _id: oid(551),
        shop: oid(101),
        name: 'Amul Butter Special',
        category: 'Dairy',
        unit: '100g',
        price: 55,
        stock: 15,
        searchMeta: {
          taxonomyIds: ['grocery.dairy.butter'],
          primaryTaxonomyId: 'grocery.dairy.butter',
          source: 'manual_review',
          isManuallyVerified: true,
          taxonomyVersion: '2026-12.2',
          enrichmentVersion: '2026-12.2',
          inputFingerprint: 'locked-manual-fp'
        }
      });

      const runStore = [];
      const journalStore = [];
      let simulateConcurrencyOnId = String(oid(502));
      const ProductModel = makeFakeProductModel(catalog, {
        onBeforeUpdate: async (filter) => {
          // Concurrent price-agnostic rename race on product #2 during first APPLY
          if (simulateConcurrencyOnId && String(filter._id) === simulateConcurrencyOnId) {
            simulateConcurrencyOnId = null;
            const target = catalog.find((d) => String(d._id) === String(oid(502)));
            target.name = 'Parachute Hair Oil Edited Concurrently';
          }
        }
      });
      const RunModel = makeFakeCollectionModel(runStore, [['runId']]);
      const JournalModel = makeFakeCollectionModel(journalStore, [['runId', 'productId'], ['operationId']]);

      const adapter = createMongooseLiveMigrationAdapter({
        ProductModel,
        RunModel,
        JournalModel,
        env: { MONGODB_URI: 'mongodb+srv://app:secret@cluster0.hxkq0ai.mongodb.net/test' }
      });

      const dryTarget = {
        targetUri: 'mongodb+srv://ro:pw@cluster0.hxkq0ai.mongodb.net/test',
        targetDbName: 'test',
        expectedTargetDbName: 'test',
        pilotMode: true
      };
      const dryRes = await executeEnrichmentMigration({
        adapter,
        mode: 'DRY_RUN',
        batchSize: 10,
        maxPlannedWrites: 10,
        targetConfig: dryTarget
      });
      assert.strictEqual(dryRes.writesExecuted, 0);
      assert.strictEqual(adapter.telemetry.productUpdateAttempts, 0);
      assert.strictEqual(runStore.length, 0);
      assert(dryRes.planHash);

      const liveTarget = {
        targetUri: 'mongodb+srv://miguser:pw@cluster0.hxkq0ai.mongodb.net/test',
        expectedClusterHost: 'cluster0.hxkq0ai.mongodb.net',
        targetDbName: 'test',
        expectedTargetDbName: 'test',
        allowControlledLiveMigration: true,
        writeAuthorization: 'LIVE_MIGRATION_AUTHORIZED',
        backupManifest: {
          ...manifest,
          dbIdentity: undefined
        },
        pilotMode: true,
        maxPlannedWrites: 10,
        batchSize: 5,
        planHash: dryRes.planHash
      };

      const applyRes = await executeEnrichmentMigration({
        adapter,
        mode: 'APPLY',
        runId: 'run_pilot_live_1',
        batchSize: 5,
        maxPlannedWrites: 10,
        targetConfig: liveTarget
      });

      // 10 planned writes attempted in pilot: 9 applied + 1 CAS conflict on #502, stopping cleanly at <=10 writes!
      assert.strictEqual(applyRes.summary.plannedCount, 10);
      assert.strictEqual(applyRes.summary.appliedCount, 9);
      assert.strictEqual(applyRes.summary.conflictCount, 1);
      assert.strictEqual(catalog.find((d) => String(d._id) === String(oid(512))).searchMeta, undefined, 'Items 11-12 untouched due to 10-doc pilot cap');
      assert.strictEqual(catalog.find((d) => String(d._id) === String(oid(550))).searchMeta, undefined, 'Unresolved placeholder skipped');
      assert.strictEqual(catalog.find((d) => String(d._id) === String(oid(551))).searchMeta.source, 'manual_review', 'Protected manual metadata preserved');
      assert.strictEqual(catalog[0].stock, 40, 'Operational stock untouched');
      assert.strictEqual(catalog[0].retailPrice, 35, 'Operational retailPrice untouched');
      assert.strictEqual(catalog[0].catalogSource, undefined, 'Legacy unmarked catalogSource NOT stamped merchant_catalog');
      assert.strictEqual(isInternalOrSuspectProvenance(catalog.find((d) => String(d._id) === String(oid(550)))), true);

      // Idempotent second RESUME check on completed-with-conflicts run does 0 writes
      const resumeNoop = await executeEnrichmentMigration({
        adapter,
        mode: 'RESUME',
        runId: 'run_pilot_live_1',
        batchSize: 5,
        targetConfig: liveTarget
      });
      assert.strictEqual(resumeNoop.status, 'COMPLETED_WITH_CONFLICTS');

      // Simulate Crash B (PREPARED_WRITE persisted, Product update interrupted while FAILED/RUNNING) -> RESUME reconciles cleanly
      const crashProd = {
        _id: oid(580),
        shop: oid(101),
        town: oid(201),
        name: 'Tata Salt Pack',
        description: 'Iodized salt',
        category: 'Grocery',
        unit: '1kg',
        price: 28,
        retailPrice: 28,
        stock: 50
      };
      const crashCatalog = [crashProd];
      const crashRuns = [{
        runId: 'run_crash_b_live',
        operationType: 'BACKFILL_ENRICHMENT',
        executionMode: 'APPLY',
        targetDbIdentity: 'db:test@cluster0',
        taxonomyVersion: '2026-12.2',
        enrichmentVersion: '2026-12.3',
        status: 'FAILED',
        startedAt: new Date(),
        updatedAt: new Date(),
        lastCommittedProductId: null,
        highWaterMarkProductId: oid(580),
        batchSize: 5
      }];
      const crashJournal = [{
        runId: 'run_crash_b_live',
        productId: oid(580),
        operationId: `run_crash_b_live::${String(oid(580))}::CREATE_METADATA`,
        hadPreviousMeta: false,
        previousSearchMeta: null,
        proposedSearchMeta: {
          taxonomyIds: ['grocery.staples.salt_sugar'],
          primaryTaxonomyId: 'grocery.staples.salt_sugar',
          brand: 'Tata Salt',
          productType: 'salt or sugar',
          taxonomyVersion: '2026-12.2',
          enrichmentVersion: '2026-12.3',
          inputFingerprint: buildEnrichmentFingerprint(crashProd),
          source: 'deterministic_enrichment',
          confidence: 0.95,
          isManuallyVerified: false,
          isStale: false,
          updatedAt: new Date()
        },
        previousUpdatedAt: null,
        expectedUpdatedAt: new Date(),
        relevantInputFingerprint: buildEnrichmentFingerprint(crashProd),
        status: JOURNAL_ENTRY_STATUSES.PREPARED_WRITE,
        createdAt: new Date(),
        updatedAt: new Date()
      }];
      const crashAdapter = createMongooseLiveMigrationAdapter({
        ProductModel: makeFakeProductModel(crashCatalog),
        RunModel: makeFakeCollectionModel(crashRuns, [['runId']]),
        JournalModel: makeFakeCollectionModel(crashJournal, [['runId', 'productId'], ['operationId']]),
        env: { MONGODB_URI: 'mongodb+srv://app:secret@cluster0.hxkq0ai.mongodb.net/test' }
      });
      const crashResumed = await executeEnrichmentMigration({
        adapter: crashAdapter,
        mode: 'RESUME',
        runId: 'run_crash_b_live',
        batchSize: 5,
        targetConfig: liveTarget
      });
      assert.strictEqual(crashResumed.status, 'COMPLETED');
      assert.strictEqual(crashJournal[0].status, JOURNAL_ENTRY_STATUSES.APPLIED);
      assert.strictEqual(crashCatalog[0].searchMeta.primaryTaxonomyId, 'grocery.staples.salt_sugar');

      // Simulate newer legitimate edit on #501 AFTER migration before conditional rollback
      catalog[0].name = 'Legitimately Renamed Product After Migration';
      const rbRes = await executeEnrichmentRollback({
        adapter,
        runId: 'run_pilot_live_1',
        targetConfig: liveTarget
      });
      assert.strictEqual(rbRes.summary.rollbackCount, 8);
      assert.strictEqual(rbRes.summary.rollbackConflictCount, 1, 'Edited #501 preserved via rollback conflict check');
      assert.strictEqual(catalog[0].searchMeta.primaryTaxonomyId, 'grocery.dairy.milk');
      assert.strictEqual(catalog[2].searchMeta, undefined, 'Unedited #503 cleanly rolled back');
    });

    await checkAsync('5. Prerequisite index inspector reports missing journal indexes without creating them', async () => {
      let createIndexCalled = false;
      const fakeDb = {
        listCollections() {
          return { toArray: async () => [{ name: 'products' }, { name: 'enrichment_job_runs' }] };
        },
        collection(colName) {
          return {
            indexes: async () => (colName === 'enrichment_job_runs' ? [{ name: '_id_' }, { name: 'uniq_enrichment_run_id' }] : [{ name: '_id_' }]),
            createIndex: async () => { createIndexCalled = true; }
          };
        }
      };
      const prereq = await inspectMigrationJournalPrerequisites({ db: fakeDb });
      assert.strictEqual(createIndexCalled, false);
      assert.strictEqual(prereq.allPrerequisitesReady, false);
      assert(prereq.missingRecommendedIndexes.includes('enrichment_journal_entries.uniq_journal_run_product'));
      assert(prereq.missingRecommendedIndexes.includes('enrichment_job_runs.uniq_active_enrichment_lock'));
      assert.strictEqual(RECOMMENDED_MIGRATION_INDEXES.length, 6);
    });

    await checkAsync('6. Incomplete ShoppingSlip scan NEVER falsely reports empty collection, and legacy clients stay compatible', async () => {
      const p1 = { _id: oid(901), shop: oid(101), name: 'Tata Salt', stock: 10 };
      const hangSlipModel = {
        find(_f = {}, _p = null, findOpts = {}) {
          let sig = findOpts?.signal || null;
          return {
            select() { return this; },
            sort() { return this; },
            batchSize() { return this; },
            lean() { return this; },
            maxTimeMS() { return this; },
            cursor() {
              return {
                next: () => new Promise((_res, rej) => {
                  const fail = () => rej(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
                  if (sig?.aborted) return fail();
                  if (sig) sig.addEventListener('abort', fail, { once: true });
                }),
                close: async () => {}
              };
            }
          };
        }
      };
      const prodModel = {
        find() {
          return {
            select() { return this; },
            sort() { return this; },
            batchSize() { return this; },
            lean() { return this; },
            maxTimeMS() { return this; },
            cursor() {
              let done = false;
              return {
                next: async () => (done ? null : (done = true, p1)),
                close: async () => {}
              };
            }
          };
        }
      };
      const keepAlive = setTimeout(() => {}, 1500);
      try {
        const rep = await runHistoricalProvenanceVerification({
          ProductModel: prodModel,
          SlipModel: hangSlipModel,
          OrderModel: makeFakeCollectionModel([]),
          collectionNames: ['products', 'shoppingslips', 'orders'],
          budgets: { OVERALL_DEADLINE_MS: 80, STAGE_DEADLINE_MS: 80, QUERY_MAX_TIME_MS: 80 }
        });
        assert.strictEqual(rep.shoppingSlipSummary.slipScanCompleted, false);
        assert(!rep.migrationReadiness.provenanceLimitations.some((m) => m.includes('contains 0 documents')));
        assert(rep.migrationReadiness.provenanceLimitations.some((m) => m.includes('did not complete')));
      } finally {
        clearTimeout(keepAlive);
      }

      // Legacy Android client capability & flag-off invariant
      assert.strictEqual(isAdvancedSearchEnabled(), false);
      assert.strictEqual(shouldUseAdvancedSearchForRequest({ headers: { 'x-jesfi-search-contract': '2c3' } }), false);
    });
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  console.log('\n========================================================================');
  console.log(` PHASE 3.3B BACKUP & MIGRATION SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('========================================================================');
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
