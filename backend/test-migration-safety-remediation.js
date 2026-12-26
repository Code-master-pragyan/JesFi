'use strict';

/**
 * JesFi Phase 3.6.2A — Production Migration Safety Remediation Regression Suite
 *
 * Strictly OFFLINE & isolated (blocks real MongoDB connections via searchTestHarness).
 * Tests atomic execution locking, lease ownership, stale-executor rejection,
 * pilot vs full-plan authorization separation, timestamp/version preservation,
 * and idempotent rollback across all 20 Phase 3.6.2A test scenarios.
 */

const assert = require('assert');
const mongoose = require('mongoose');
const { installGlobalIsolationGuards } = require('./fixtures/searchTestHarness');
installGlobalIsolationGuards();

const {
  PILOT_MAX_WRITES,
  executeEnrichmentMigration,
  executeEnrichmentRollback
} = require('./src/search/enrichment/enrichmentMigrationService');
const {
  MIGRATION_MODES,
  RUN_STATUSES,
  RECOMMENDED_MIGRATION_INDEXES
} = require('./src/search/enrichment/enrichmentMigrationModels');
const {
  EXPECTED_CLUSTER_HOST,
  EXPECTED_DATABASE,
  validateProductUpdateIsSearchMetaOnly,
  createMongooseLiveMigrationAdapter
} = require('./src/search/enrichment/liveMigrationAdapter');
const { parseMigrationCliArgs, validateMigrationCliArgs } = require('./scripts/run-enrichment-migration');

let passed = 0;
let failed = 0;
let assertions = 0;

function oid(n) {
  return new mongoose.Types.ObjectId(String(n).padStart(24, '0'));
}

function makeProduct(n, overrides = {}) {
  return {
    _id: oid(n),
    name: `Amul Taaza Toned Milk 500ml ${n}`,
    category: 'Dairy',
    description: 'Fresh toned milk tetra pack',
    unit: '500 ml',
    brand: 'Amul',
    price: 30,
    wholesalePrice: 25,
    stock: 20,
    isAvailable: true,
    catalogSource: 'merchant_catalog',
    __v: 3,
    updatedAt: new Date('2026-12-01T10:00:00.000Z'),
    ...overrides
  };
}

function makeValidBackupManifest(nowMs = Date.now()) {
  return {
    backupVersion: '1.0.0',
    database: EXPECTED_DATABASE,
    collection: 'products',
    createdAt: new Date(nowMs - 60 * 1000).toISOString(),
    documentCount: 60,
    sha256: '4115d600f82ca4bd3510cd9ec5158b5ecef83809e65049df69ed5a538334f1dc',
    completeness: { isComplete: true, truncated: false, timedOut: false }
  };
}

function makeLiveTargetConfig({
  pilotMode = true,
  maxPlannedWrites = pilotMode ? 10 : null,
  planHash = '',
  confirmPreviousExecutorStopped = false,
  nowMs = Date.now()
} = {}) {
  return {
    targetUri: `mongodb+srv://mig:pass@${EXPECTED_CLUSTER_HOST}/${EXPECTED_DATABASE}`,
    expectedClusterHost: EXPECTED_CLUSTER_HOST,
    targetDbName: EXPECTED_DATABASE,
    expectedTargetDbName: EXPECTED_DATABASE,
    allowControlledLiveMigration: true,
    writeAuthorization: 'LIVE_MIGRATION_AUTHORIZED',
    backupManifest: makeValidBackupManifest(nowMs),
    maxBackupAgeHours: 24,
    pilotMode,
    maxPlannedWrites,
    batchSize: pilotMode ? 10 : 25,
    planHash,
    confirmPreviousExecutorStopped
  };
}

/**
 * Shared in-memory Mongoose-like model store that enforces MongoDB's unique and
 * partial unique indexes (`uniq_enrichment_run_id`, `uniq_active_enrichment_lock`,
 * `uniq_journal_run_product`, `uniq_journal_operation_id`) atomically.
 */
function createSharedMongoSim({ products = [], hook = null } = {}) {
  const runs = [];
  const journals = [];

  function clone(v) {
    if (v === null || v === undefined || typeof v !== 'object') return v;
    if (v instanceof Date) return new Date(v.getTime());
    if (v instanceof mongoose.Types.ObjectId || v._bsontype === 'ObjectId') return new mongoose.Types.ObjectId(String(v));
    if (Array.isArray(v)) return v.map(clone);
    const o = {};
    for (const [k, val] of Object.entries(v)) o[k] = clone(val);
    return o;
  }

  function getPath(obj, path) {
    return path.split('.').reduce((acc, p) => (acc && acc[p] !== undefined ? acc[p] : undefined), obj);
  }

  function matches(doc, filter = {}) {
    for (const [k, cond] of Object.entries(filter)) {
      if (k === '$or') {
        if (!Array.isArray(cond) || !cond.some((sub) => matches(doc, sub))) return false;
        continue;
      }
      if (k === '$and') {
        if (!Array.isArray(cond) || !cond.every((sub) => matches(doc, sub))) return false;
        continue;
      }
      const val = getPath(doc, k);
      const cmp = (v) => {
        if (v instanceof Date) return v.getTime();
        if (v && (v instanceof mongoose.Types.ObjectId || v._bsontype === 'ObjectId')) return String(v);
        return v;
      };
      if (cond && typeof cond === 'object' && !(cond instanceof Date) && !(cond instanceof mongoose.Types.ObjectId) && !Array.isArray(cond)) {
        if ('$ne' in cond && String(val) === String(cond.$ne)) return false;
        if ('$gt' in cond && !(cmp(val) > cmp(cond.$gt))) return false;
        if ('$lte' in cond && !(cmp(val) <= cmp(cond.$lte))) return false;
        if ('$in' in cond) {
          const ok = cond.$in.some((x) => x === undefined ? val === undefined : String(val) === String(x));
          if (!ok) return false;
        }
        if ('$nin' in cond && cond.$nin.some((x) => String(val) === String(x))) return false;
        if ('$exists' in cond && (cond.$exists ? val === undefined : val !== undefined)) return false;
        if ('$size' in cond && (!Array.isArray(val) || val.length !== cond.$size)) return false;
      } else if (cond instanceof Date) {
        if (!(val instanceof Date) || val.getTime() !== cond.getTime()) return false;
      } else if (cond instanceof mongoose.Types.ObjectId) {
        if (String(val) !== String(cond)) return false;
      } else if (val !== cond) {
        return false;
      }
    }
    return true;
  }

  function applyUpdate(doc, update) {
    const next = clone(doc);
    if (update.$set) {
      for (const [k, val] of Object.entries(update.$set)) {
        const parts = k.split('.');
        let cur = next;
        for (let i = 0; i < parts.length - 1; i += 1) {
          if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
          cur = cur[parts[i]];
        }
        cur[parts[parts.length - 1]] = clone(val);
      }
    }
    if (update.$unset) {
      for (const k of Object.keys(update.$unset)) {
        const parts = k.split('.');
        let cur = next;
        for (let i = 0; i < parts.length - 1; i += 1) cur = cur?.[parts[i]];
        if (cur && typeof cur === 'object') delete cur[parts[parts.length - 1]];
      }
    }
    return next;
  }

  function makeQuery(fn) {
    let sortSpec = null;
    let limitNum = null;
    const exec = async () => {
      let res = await fn();
      if (Array.isArray(res) && sortSpec && sortSpec._id === -1) {
        res = [...res].sort((a, b) => String(b._id).localeCompare(String(a._id)));
      }
      if (Array.isArray(res) && limitNum !== null) {
        res = res.slice(0, limitNum);
      }
      return res;
    };
    const q = {
      sort(s) { sortSpec = s; return q; },
      limit(n) { limitNum = n; return q; },
      select() { return q; },
      batchSize() { return q; },
      lean() { return q; },
      maxTimeMS() { return q; },
      cursor() {
        let rows = null;
        let idx = 0;
        return {
          async next() {
            if (!rows) rows = await exec();
            return idx < rows.length ? clone(rows[idx++]) : null;
          },
          async close() {}
        };
      },
      then(resolve, reject) {
        return exec().then(resolve, reject);
      }
    };
    return q;
  }

  function enforceRunUniqueIndexes(candidate, ignoreIdx = -1) {
    if (runs.some((r, idx) => idx !== ignoreIdx && r.runId === candidate.runId)) {
      const err = new Error('E11000 duplicate key error collection: enrichment_job_runs index: uniq_enrichment_run_id');
      err.code = 11000;
      throw err;
    }
    if (
      (candidate.status === RUN_STATUSES.RUNNING || candidate.status === RUN_STATUSES.ROLLING_BACK) &&
      runs.some((r, idx) =>
        idx !== ignoreIdx &&
        r.targetDbIdentity === candidate.targetDbIdentity &&
        (r.status === RUN_STATUSES.RUNNING || r.status === RUN_STATUSES.ROLLING_BACK)
      )
    ) {
      const err = new Error('E11000 duplicate key error collection: enrichment_job_runs index: uniq_active_enrichment_lock');
      err.code = 11000;
      throw err;
    }
  }

  const ProductModel = {
    find(filter = {}) {
      return makeQuery(async () => [...products].filter((p) => matches(p, filter)).sort((a, b) => String(a._id).localeCompare(String(b._id))));
    },
    findOne(filter = {}) {
      return makeQuery(async () => {
        const hit = products.find((p) => matches(p, filter));
        return hit ? clone(hit) : null;
      });
    },
    updateOne(filter, update) {
      return makeQuery(async () => {
        if (hook) await hook({ phase: 'product_update', filter, update });
        const idx = products.findIndex((p) => matches(p, filter));
        if (idx === -1) return { matchedCount: 0, modifiedCount: 0 };
        products[idx] = applyUpdate(products[idx], update);
        return { matchedCount: 1, modifiedCount: 1 };
      });
    }
  };

  const RunModel = {
    findOne(filter = {}) {
      return makeQuery(async () => {
        const hit = runs.find((r) => matches(r, filter));
        return hit ? clone(hit) : null;
      });
    },
    async create(doc) {
      if (hook) await hook({ phase: 'run_create', doc });
      const copy = clone(doc);
      enforceRunUniqueIndexes(copy, -1);
      runs.push(copy);
      return clone(copy);
    },
    findOneAndUpdate(filter, update) {
      return makeQuery(async () => {
        if (hook) await hook({ phase: 'run_findOneAndUpdate', filter, update });
        const idx = runs.findIndex((r) => matches(r, filter));
        if (idx === -1) return null;
        const next = applyUpdate(runs[idx], update);
        enforceRunUniqueIndexes(next, idx);
        runs[idx] = next;
        return clone(next);
      });
    },
    updateOne(filter, update) {
      return makeQuery(async () => {
        const idx = runs.findIndex((r) => matches(r, filter));
        if (idx === -1) return { matchedCount: 0, modifiedCount: 0 };
        const next = applyUpdate(runs[idx], update);
        enforceRunUniqueIndexes(next, idx);
        runs[idx] = next;
        return { matchedCount: 1, modifiedCount: 1 };
      });
    }
  };

  const JournalModel = {
    find(filter = {}) {
      return makeQuery(async () => journals.filter((j) => matches(j, filter)));
    },
    findOne(filter = {}) {
      return makeQuery(async () => {
        const hit = journals.find((j) => matches(j, filter));
        return hit ? clone(hit) : null;
      });
    },
    async create(doc) {
      if (hook) await hook({ phase: 'journal_create', doc });
      const copy = clone(doc);
      if (journals.some((j) => (j.runId === copy.runId && String(j.productId) === String(copy.productId)) || j.operationId === copy.operationId)) {
        const err = new Error('E11000 duplicate key error collection: enrichment_journal_entries');
        err.code = 11000;
        throw err;
      }
      journals.push(copy);
      return clone(copy);
    },
    updateOne(filter, update) {
      return makeQuery(async () => {
        const idx = journals.findIndex((j) => matches(j, filter));
        if (idx === -1) return { matchedCount: 0, modifiedCount: 0 };
        journals[idx] = applyUpdate(journals[idx], update);
        return { matchedCount: 1, modifiedCount: 1 };
      });
    }
  };

  function createAdapter(extraHook = null) {
    return createMongooseLiveMigrationAdapter({
      ProductModel,
      RunModel,
      JournalModel,
      env: { MONGODB_URI: 'mongodb://app:secret@other/prod', JESFI_AUDIT_MONGODB_URI: 'mongodb://audit:secret@other/test' },
      ...(extraHook ? {} : {})
    });
  }

  return { products, runs, journals, ProductModel, RunModel, JournalModel, createAdapter };
}

async function runGroup(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name}: ${err.message}`);
  }
}

function check(cond, msg) {
  assertions += 1;
  assert.ok(cond, msg);
}

function checkEq(a, b, msg) {
  assertions += 1;
  assert.strictEqual(a, b, msg);
}

async function main() {
  console.log('========================================================================');
  console.log(' JESFI PHASE 3.6.2A — MIGRATION LOCKING & AUTHORIZATION SAFETY SUITE');
  console.log('========================================================================\n');

  await runGroup('0. Partial unique lock index & CLI safety flags verified', async () => {
    const lockIdx = RECOMMENDED_MIGRATION_INDEXES.find((i) => i.options.name === 'uniq_active_enrichment_lock');
    check(Boolean(lockIdx), 'RECOMMENDED_MIGRATION_INDEXES must define uniq_active_enrichment_lock');
    checkEq(lockIdx.options.unique, true, 'Lock index must be unique');
    checkEq(JSON.stringify(lockIdx.keys), JSON.stringify({ targetDbIdentity: 1 }), 'Lock index keyed by targetDbIdentity');
    check(Array.isArray(lockIdx.options.partialFilterExpression?.status?.$in), 'Partial filter checks active statuses');

    const optsPrereq = parseMigrationCliArgs(['--check-prerequisites', '--use-audit-env', '--confirm-cluster=cluster0.hxkq0ai.mongodb.net', '--confirm-db=test']);
    checkEq(validateMigrationCliArgs(optsPrereq), null, '--check-prerequisites passes CLI validation');
  });

  await runGroup('1-3. Simultaneous two-adapter APPLY vs APPLY with distinct runIds: atomic lock blocks loser with 0 Product writes', async () => {
    const sim = createSharedMongoSim({ products: [1, 2, 3].map((i) => makeProduct(i)) });
    const a1 = sim.createAdapter();
    const a2 = sim.createAdapter();
    const dry = await executeEnrichmentMigration({
      adapter: a1,
      mode: MIGRATION_MODES.DRY_RUN,
      targetConfig: makeLiveTargetConfig({ pilotMode: true })
    });

    // Simulate race: Run 1 acquires lock first inside createRun, Run 2 attempts concurrently with distinct runId
    const res = await Promise.allSettled([
      executeEnrichmentMigration({
        adapter: a1,
        mode: MIGRATION_MODES.APPLY,
        runId: 'race_run_1',
        executorId: 'exec_A',
        maxPlannedWrites: 10,
        targetConfig: makeLiveTargetConfig({ pilotMode: true, planHash: dry.planHash })
      }),
      executeEnrichmentMigration({
        adapter: a2,
        mode: MIGRATION_MODES.APPLY,
        runId: 'race_run_2',
        executorId: 'exec_B',
        maxPlannedWrites: 10,
        targetConfig: makeLiveTargetConfig({ pilotMode: true, planHash: dry.planHash })
      })
    ]);

    const fulfilled = res.filter((r) => r.status === 'fulfilled');
    const rejected = res.filter((r) => r.status === 'rejected');
    checkEq(fulfilled.length, 1, 'Exactly 1 concurrent APPLY succeeds');
    checkEq(rejected.length, 1, 'Concurrent APPLY with distinct runId is rejected');
    check(/CONCURRENT_RUN_BLOCKED/.test(rejected[0].reason.message), 'Rejection must be CONCURRENT_RUN_BLOCKED');
    checkEq(a2.telemetry.productUpdateAttempts, 0, 'Blocked adapter performs 0 Product mutations');
  });

  await runGroup('4-5. APPLY vs RESUME and APPLY vs ROLLBACK concurrency blocked cleanly', async () => {
    const sim = createSharedMongoSim({ products: [1, 2].map((i) => makeProduct(i)) });
    const a1 = sim.createAdapter();
    const a2 = sim.createAdapter();
    // Seed a paused run and an active running run
    await sim.RunModel.create({
      runId: 'paused_run',
      operationType: 'BACKFILL_ENRICHMENT',
      executionMode: 'APPLY',
      targetDbIdentity: 'cluster0.hxkq0ai.mongodb.net/test',
      status: RUN_STATUSES.PAUSED,
      startedAt: new Date(),
      updatedAt: new Date(),
      batchSize: 10,
      taxonomyVersion: '2026-12.2',
      enrichmentVersion: '2026-12.2'
    });
    await sim.RunModel.create({
      runId: 'active_apply',
      operationType: 'BACKFILL_ENRICHMENT',
      executionMode: 'APPLY',
      targetDbIdentity: 'cluster0.hxkq0ai.mongodb.net/test',
      status: RUN_STATUSES.RUNNING,
      leaseOwner: 'exec_live',
      leaseAcquiredAt: new Date(),
      leaseExpiresAt: new Date(Date.now() + 60000),
      startedAt: new Date(),
      updatedAt: new Date(),
      batchSize: 10,
      taxonomyVersion: '2026-12.2',
      enrichmentVersion: '2026-12.2'
    });

    await assert.rejects(
      () => executeEnrichmentMigration({
        adapter: a1,
        mode: MIGRATION_MODES.RESUME,
        runId: 'paused_run',
        executorId: 'exec_resume',
        targetConfig: makeLiveTargetConfig({ pilotMode: true })
      }),
      /CONCURRENT_RUN_BLOCKED/
    );
    assertions += 1;

    await assert.rejects(
      () => executeEnrichmentRollback({
        adapter: a2,
        runId: 'paused_run',
        executorId: 'exec_rb',
        targetConfig: makeLiveTargetConfig({ pilotMode: true })
      }),
      /CONCURRENT_RUN_BLOCKED/
    );
    assertions += 1;
    checkEq(a1.telemetry.productUpdateAttempts, 0);
    checkEq(a2.telemetry.productUpdateAttempts, 0);
  });

  await runGroup('6-7. Stale-owner renewal/release rejected & mid-migration ownership loss halts writes', async () => {
    const sim = createSharedMongoSim({ products: [1, 2, 3, 4].map((i) => makeProduct(i)) });
    const adapter = sim.createAdapter();
    await sim.RunModel.create({
      runId: 'lease_test',
      operationType: 'BACKFILL_ENRICHMENT',
      executionMode: 'APPLY',
      targetDbIdentity: 'cluster0.hxkq0ai.mongodb.net/test',
      status: RUN_STATUSES.RUNNING,
      leaseOwner: 'exec_current',
      leaseAcquiredAt: new Date(),
      leaseExpiresAt: new Date(Date.now() + 60000),
      startedAt: new Date(),
      updatedAt: new Date(),
      batchSize: 10,
      taxonomyVersion: '2026-12.2',
      enrichmentVersion: '2026-12.2'
    });

    await assert.rejects(
      () => adapter.renewRunLease('lease_test', { executorId: 'exec_stale', leaseExpiresAt: new Date(Date.now() + 60000) }),
      /LEASE_OWNERSHIP_LOST/
    );
    assertions += 1;
    const rel = await adapter.releaseRunLease('lease_test', { executorId: 'exec_stale', toStatus: RUN_STATUSES.FAILED });
    checkEq(rel.modifiedCount, 0);
    checkEq(rel.lostOwnership, true);

    // Mid-migration ownership loss halts before next batch
    const sim2 = createSharedMongoSim({
      products: [10, 11, 12, 13].map((i) => makeProduct(i)),
      hook: async ({ phase }) => {
        if (phase === 'journal_create' && sim2.journals.length === 1) {
          // Simulate external operator revoking ownership mid-batch 1
          sim2.runs[0].leaseOwner = 'exec_operator_override';
        }
      }
    });
    const aLoss = sim2.createAdapter();
    const dry = await executeEnrichmentMigration({
      adapter: aLoss,
      mode: MIGRATION_MODES.DRY_RUN,
      targetConfig: makeLiveTargetConfig({ pilotMode: true })
    });
    await assert.rejects(
      () => executeEnrichmentMigration({
        adapter: aLoss,
        mode: MIGRATION_MODES.APPLY,
        runId: 'loss_run',
        executorId: 'exec_orig',
        batchSize: 2,
        maxPlannedWrites: 10,
        targetConfig: makeLiveTargetConfig({ pilotMode: true, planHash: dry.planHash })
      }),
      /LEASE_OWNERSHIP_LOST/
    );
    assertions += 1;
    check(aLoss.telemetry.productUpdateApplied <= 2, 'Halted before touching batch 2 after ownership loss');
    checkEq(sim2.runs[0].leaseOwner, 'exec_operator_override', 'Stale executor did not overwrite new owner');
  });

  await runGroup('8-10. Fail-closed interrupted RUNNING recovery, explicit stale recovery, and journal failure -> 0 Product writes', async () => {
    const sim = createSharedMongoSim({ products: [20, 21].map((i) => makeProduct(i)) });
    await sim.RunModel.create({
      runId: 'stale_running',
      operationType: 'BACKFILL_ENRICHMENT',
      executionMode: 'APPLY',
      targetDbIdentity: 'cluster0.hxkq0ai.mongodb.net/test',
      status: RUN_STATUSES.RUNNING,
      leaseOwner: 'exec_crashed',
      leaseAcquiredAt: new Date(Date.now() - 120000),
      leaseExpiresAt: new Date(Date.now() - 60000), // expired
      startedAt: new Date(Date.now() - 120000),
      updatedAt: new Date(Date.now() - 60000),
      batchSize: 10,
      taxonomyVersion: '2026-12.2',
      enrichmentVersion: '2026-12.2'
    });
    const a = sim.createAdapter();

    // Without explicit confirmation, fails closed even when lease is expired
    await assert.rejects(
      () => executeEnrichmentMigration({
        adapter: a,
        mode: MIGRATION_MODES.RESUME,
        runId: 'stale_running',
        targetConfig: makeLiveTargetConfig({ pilotMode: true, confirmPreviousExecutorStopped: false })
      }),
      /CONCURRENT_RUN_BLOCKED/
    );
    assertions += 1;

    // With explicit confirmation after verifying previous executor stopped, recovers cleanly
    const resumed = await executeEnrichmentMigration({
      adapter: a,
      mode: MIGRATION_MODES.RESUME,
      runId: 'stale_running',
      targetConfig: makeLiveTargetConfig({ pilotMode: true, confirmPreviousExecutorStopped: true })
    });
    checkEq(resumed.status, RUN_STATUSES.COMPLETED);
    checkEq(resumed.summary.appliedCount, 2);

    // Journal failure -> 0 Product writes
    const simJ = createSharedMongoSim({
      products: [30, 31].map((i) => makeProduct(i)),
      hook: async ({ phase }) => {
        if (phase === 'journal_create') throw new Error('JOURNAL_WRITE_FAILURE');
      }
    });
    const aJ = simJ.createAdapter();
    const dryJ = await executeEnrichmentMigration({
      adapter: aJ,
      mode: MIGRATION_MODES.DRY_RUN,
      targetConfig: makeLiveTargetConfig({ pilotMode: true })
    });
    await assert.rejects(
      () => executeEnrichmentMigration({
        adapter: aJ,
        mode: MIGRATION_MODES.APPLY,
        runId: 'journal_fail',
        maxPlannedWrites: 10,
        targetConfig: makeLiveTargetConfig({ pilotMode: true, planHash: dryJ.planHash })
      }),
      /JOURNAL_WRITE_FAILURE/
    );
    assertions += 1;
    checkEq(aJ.telemetry.productUpdateAttempts, 0, 'Journal failure must result in 0 Product mutations');
  });

  await runGroup('11-15. Pilot vs Full authorization separation, 10-doc cap, exact pilot IDs, and >50 full-plan tamper rejection', async () => {
    const products60 = Array.from({ length: 60 }, (_, idx) => makeProduct(100 + idx));
    const sim = createSharedMongoSim({ products: products60 });
    const adapter = sim.createAdapter();

    const pilotDry = await executeEnrichmentMigration({
      adapter,
      mode: MIGRATION_MODES.DRY_RUN,
      maxPlannedWrites: 10,
      targetConfig: makeLiveTargetConfig({ pilotMode: true, maxPlannedWrites: 10 })
    });
    const fullDry = await executeEnrichmentMigration({
      adapter,
      mode: MIGRATION_MODES.DRY_RUN,
      maxPlannedWrites: null,
      targetConfig: makeLiveTargetConfig({ pilotMode: false, maxPlannedWrites: null })
    });

    checkEq(pilotDry.executionScope, 'PILOT');
    checkEq(pilotDry.authorizedProductIds.length, PILOT_MAX_WRITES);
    checkEq(fullDry.executionScope, 'FULL');
    checkEq(fullDry.authorizedProductIds.length, 60);
    check(pilotDry.planHash !== fullDry.planHash, 'Pilot and Full planHash must differ');

    // Pilot hash rejected for Full migration
    await assert.rejects(
      () => executeEnrichmentMigration({
        adapter,
        mode: MIGRATION_MODES.APPLY,
        maxPlannedWrites: null,
        targetConfig: makeLiveTargetConfig({ pilotMode: false, maxPlannedWrites: null, planHash: pilotDry.planHash })
      }),
      /PLAN_HASH_MISMATCH/
    );
    assertions += 1;

    // Full hash rejected for Pilot scope
    await assert.rejects(
      () => executeEnrichmentMigration({
        adapter,
        mode: MIGRATION_MODES.APPLY,
        maxPlannedWrites: 10,
        targetConfig: makeLiveTargetConfig({ pilotMode: true, maxPlannedWrites: 10, planHash: fullDry.planHash })
      }),
      /PLAN_HASH_MISMATCH/
    );
    assertions += 1;

    // Mutate item #55 (beyond 50) -> fullDry.planHash must be rejected!
    const origName55 = sim.products[54].name;
    sim.products[54].name = 'Amul Butter 500g';
    await assert.rejects(
      () => executeEnrichmentMigration({
        adapter,
        mode: MIGRATION_MODES.APPLY,
        maxPlannedWrites: null,
        targetConfig: makeLiveTargetConfig({ pilotMode: false, maxPlannedWrites: null, planHash: fullDry.planHash })
      }),
      /PLAN_HASH_MISMATCH/
    );
    assertions += 1;
    sim.products[54].name = origName55;

    // Execute authorized 10-product pilot -> writes exactly 10 exact products
    const pilotApply = await executeEnrichmentMigration({
      adapter,
      mode: MIGRATION_MODES.APPLY,
      runId: 'pilot_ok',
      maxPlannedWrites: 10,
      targetConfig: makeLiveTargetConfig({ pilotMode: true, maxPlannedWrites: 10, planHash: pilotDry.planHash })
    });
    checkEq(pilotApply.summary.appliedCount, 10);
    const enrichedIds = sim.products.filter((p) => Boolean(p.searchMeta)).map((p) => String(p._id));
    checkEq(JSON.stringify(enrichedIds), JSON.stringify(pilotDry.authorizedProductIds), 'Pilot mutated exact authorized product IDs');
  });

  await runGroup('16-20. Timestamp/__v preservation, firewall, protected/CAS, idempotent rollback, and zero-write DRY_RUN/VERIFY', async () => {
    const fixedUpdatedAt = new Date('2026-11-15T08:30:00.000Z');
    const sim = createSharedMongoSim({
      products: [
        makeProduct(201, { updatedAt: fixedUpdatedAt, __v: 7, price: 99, wholesalePrice: 70, stock: 12 }),
        makeProduct(202, {
          searchMeta: { primaryTaxonomyId: 'grocery.dairy.milk', source: 'manual_review', isManuallyVerified: true }
        })
      ]
    });
    const adapter = sim.createAdapter();

    // Firewall rejects non-searchMeta mutations
    assert.throws(() => validateProductUpdateIsSearchMetaOnly({ $set: { updatedAt: new Date() } }));
    assert.throws(() => validateProductUpdateIsSearchMetaOnly({ $set: { __v: 1 } }));
    assert.throws(() => validateProductUpdateIsSearchMetaOnly({ $set: { price: 10 } }));
    assertions += 3;

    const dry = await executeEnrichmentMigration({
      adapter,
      mode: MIGRATION_MODES.DRY_RUN,
      maxPlannedWrites: 10,
      targetConfig: makeLiveTargetConfig({ pilotMode: true, maxPlannedWrites: 10 })
    });
    const verifyBefore = await executeEnrichmentMigration({
      adapter,
      mode: MIGRATION_MODES.VERIFY,
      targetConfig: makeLiveTargetConfig({ pilotMode: true })
    });
    checkEq(adapter.telemetry.runWrites, 0);
    checkEq(adapter.telemetry.journalWrites, 0);
    checkEq(adapter.telemetry.productUpdateAttempts, 0);
    checkEq(verifyBefore.writesExecuted, 0);

    await executeEnrichmentMigration({
      adapter,
      mode: MIGRATION_MODES.APPLY,
      runId: 'ts_run',
      maxPlannedWrites: 10,
      targetConfig: makeLiveTargetConfig({ pilotMode: true, maxPlannedWrites: 10, planHash: dry.planHash })
    });

    const p201 = sim.products.find((p) => String(p._id) === String(oid(201)));
    const p202 = sim.products.find((p) => String(p._id) === String(oid(202)));
    checkEq(p201.updatedAt.getTime(), fixedUpdatedAt.getTime(), 'Top-level updatedAt must remain unchanged');
    checkEq(p201.__v, 7, 'Top-level __v must remain unchanged');
    checkEq(p201.price, 99);
    checkEq(p201.wholesalePrice, 70);
    checkEq(p201.stock, 12);
    checkEq(p202.searchMeta.source, 'manual_review', 'Protected manual metadata preserved');

    // Idempotent rollback
    const rb1 = await executeEnrichmentRollback({
      adapter,
      runId: 'ts_run',
      targetConfig: makeLiveTargetConfig({ pilotMode: true })
    });
    checkEq(rb1.status, RUN_STATUSES.ROLLED_BACK);
    checkEq(rb1.summary.rollbackCount, 1);
    checkEq(p201.updatedAt.getTime(), fixedUpdatedAt.getTime(), 'updatedAt unchanged after rollback');
    checkEq(sim.products.find((p) => String(p._id) === String(oid(201))).searchMeta, undefined);

    const rb2 = await executeEnrichmentRollback({
      adapter,
      runId: 'ts_run',
      targetConfig: makeLiveTargetConfig({ pilotMode: true })
    });
    checkEq(rb2.status, RUN_STATUSES.ROLLED_BACK);
    checkEq(rb2.summary.rollbackCount, 1);
  });

  console.log('\n========================================================================');
  console.log(` PHASE 3.6.2A REMEDIATION SUMMARY: ${passed} passed, ${failed} failed (${assertions} assertions)`);
  console.log('========================================================================');
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
