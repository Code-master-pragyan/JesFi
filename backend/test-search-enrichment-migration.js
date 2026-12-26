'use strict';

/**
 * JesFi Phase 2C.2 — Durable Enrichment Migration, Recovery & Rollback Verification Suite
 *
 * STRICTLY OFFLINE:
 * - Installs network & mongoose.connect isolation guards immediately.
 * - Tests Phase 2C.1 Mongoose schema/casting verification gate, Write-Ahead Journal ordering,
 *   Crash A/B/C/D/E recovery, bounded batching & checkpoints, CAS conflict handling,
 *   protected metadata preservation, non-destructive partial/idempotent rollback,
 *   lease exclusivity, historical provenance audit reporting, and 100/1000/3000-doc diagnostics.
 */

const assert = require('assert');
const mongoose = require('mongoose');
const { installGlobalIsolationGuards } = require('./fixtures/searchTestHarness');
installGlobalIsolationGuards();

const Product = require('./src/models/Product');
const { TAXONOMY_VERSION } = require('./src/search/taxonomy/taxonomyService');
const { ENRICHMENT_VERSION, buildEnrichmentFingerprint, generateSearchMetadata } = require('./src/search/enrichment/enrichmentService');
const {
  hasClassificationInputChanged,
  validateGeneratedSearchMetaForPersistence
} = require('./src/search/enrichment/productMetadataLifecycleService');
const {
  MIGRATION_OPERATION_TYPES,
  MIGRATION_MODES,
  RUN_STATUSES,
  JOURNAL_ENTRY_STATUSES,
  RECOMMENDED_MIGRATION_INDEXES,
  enrichmentJobRunSchema,
  enrichmentJournalEntrySchema,
  canTransitionRunStatus,
  validateRunDocument,
  validateJournalEntryDocument
} = require('./src/search/enrichment/enrichmentMigrationModels');
const {
  redactTargetDbIdentity,
  validateTargetAndAuthorization,
  validateMutationSnapshotWithMongoose,
  createOfflineMigrationAdapter,
  executeEnrichmentMigration,
  executeEnrichmentRollback
} = require('./src/search/enrichment/enrichmentMigrationService');
const {
  CLASSIFICATION_STATES,
  classifyHistoricalProducts,
  generateHistoricalManualReviewReport
} = require('./scripts/audit-shopping-slip-products');

let groupPassed = 0;
let groupFailed = 0;
let assertionCount = 0;

function checkAssert(cond, msg) {
  assertionCount += 1;
  assert(cond, msg);
}

function checkEq(actual, expected, msg) {
  assertionCount += 1;
  if (msg !== undefined) {
    assert.strictEqual(actual, expected, msg);
  } else {
    assert.strictEqual(actual, expected);
  }
}

function checkDeepEq(actual, expected, msg) {
  assertionCount += 1;
  assert.deepStrictEqual(actual, expected, msg);
}

function testGroupSync(name, fn) {
  try {
    fn();
    groupPassed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    groupFailed += 1;
    console.error(`  [FAIL] ${name} -> ${err.message}\n${err.stack}`);
  }
}

async function testGroupAsync(name, fn) {
  try {
    await fn();
    groupPassed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    groupFailed += 1;
    console.error(`  [FAIL] ${name} -> ${err.message}\n${err.stack}`);
  }
}

function makeObjectId(idx) {
  return new mongoose.Types.ObjectId(`680000000000000000${String(idx).padStart(6, '0')}`);
}

const SHOP_A = new mongoose.Types.ObjectId('680100000000000000000001');
const SHOP_B = new mongoose.Types.ObjectId('680100000000000000000002');
const TOWN_A = new mongoose.Types.ObjectId('680200000000000000000001');

function makeCatalogProduct(idx, overrides = {}) {
  return {
    _id: makeObjectId(idx),
    shop: SHOP_A,
    town: TOWN_A,
    name: 'Amul Taaza Toned Milk 500ml',
    category: 'Dairy',
    description: overrides.name ? '' : 'Fresh toned milk pouch',
    unit: '1 pack',
    retailPrice: 30,
    wholesalePrice: 26,
    price: 30,
    costPrice: 26,
    stock: 25,
    soldCount: 4,
    rating: 4.5,
    isAvailable: true,
    catalogSource: 'merchant_catalog',
    ...overrides
  };
}

function authorizedTarget(extra = {}) {
  return {
    targetDbName: 'jesfi_offline_sandbox',
    expectedTargetDbName: 'jesfi_offline_sandbox',
    deploymentEnv: 'offline_test',
    targetUri: 'mongodb://127.0.0.1:27017/jesfi_offline_sandbox',
    writeAuthorization: 'OFFLINE_TEST_AUTHORIZED',
    planHash: 'offline_plan_ok',
    ...extra
  };
}

async function computeReviewedPlanHash(adapter, opts = {}) {
  const dry = await executeEnrichmentMigration({
    adapter,
    mode: MIGRATION_MODES.DRY_RUN,
    operationType: opts.operationType,
    batchSize: opts.batchSize,
    includeUnclassifiedWrites: opts.includeUnclassifiedWrites,
    targetConfig: authorizedTarget(opts.targetConfig),
    clock: opts.clock
  });
  return dry.planHash;
}

async function applyWithReviewedPlan(opts = {}) {
  const { adapter, targetConfig = {}, ...rest } = opts;
  const planHash = targetConfig.planHash !== undefined
    ? targetConfig.planHash
    : await computeReviewedPlanHash(adapter, opts);
  return executeEnrichmentMigration({
    adapter,
    mode: MIGRATION_MODES.APPLY,
    ...rest,
    targetConfig: authorizedTarget({ ...targetConfig, planHash })
  });
}

function makeFixedClock(startMs = Date.UTC(2026, 11, 25, 6, 0, 0)) {
  let tick = 0;
  return () => new Date(startMs + (tick++ * 10));
}

async function run() {
  console.log('========================================================================');
  console.log(' JESFI PHASE 2C.2 — DURABLE MIGRATION, RECOVERY & ROLLBACK SUITE');
  console.log('========================================================================\n');

  // ------------------------------------------------------------------
  // 1. MANDATORY 2C.1 GATE & REAL MONGOOSE VALIDATION
  // ------------------------------------------------------------------
  console.log('--- 1. Phase 2C.1 Verification Gate & Real Mongoose Schema/Casting ---');

  testGroupSync('1.1 Product.schema stale paths, update casting, and Mongoose updateOne gap prevention', () => {
    const isStalePath = Product.schema.path('searchMeta.isStale');
    const staleReasonPath = Product.schema.path('searchMeta.staleReason');
    checkAssert(Boolean(isStalePath) && isStalePath.instance === 'Boolean', 'isStale must be Boolean on searchMetaSchema');
    checkAssert(Boolean(staleReasonPath) && staleReasonPath.instance === 'String', 'staleReason must be String on searchMetaSchema');
    checkEq(Product.schema.options.strict, true, 'Product schema must remain strict');

    // Cast real Mongoose update payload containing dotted searchMeta.isStale & staleReason
    const q = Product.updateOne(
      { _id: makeObjectId(1) },
      { 'searchMeta.isStale': true, 'searchMeta.staleReason': 'Pending sync' },
      { runValidators: true }
    );
    q.cast(Product);
    checkEq(q.getUpdate()['searchMeta.isStale'], true, 'Mongoose cast must retain searchMeta.isStale');
    checkEq(q.getUpdate()['searchMeta.staleReason'], 'Pending sync', 'Mongoose cast must retain searchMeta.staleReason');

    // Demonstrate server validator catches all 7 bad metadata cases before DB write
    const badCases = [
      { name: 'unknown taxonomy', meta: { taxonomyIds: ['not.known.leaf'], primaryTaxonomyId: 'not.known.leaf', taxonomyVersion: TAXONOMY_VERSION, enrichmentVersion: ENRICHMENT_VERSION, source: 'deterministic_enrichment' } },
      { name: 'duplicate taxonomyIds', meta: { taxonomyIds: ['grocery.dairy.milk', 'grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.milk', taxonomyVersion: TAXONOMY_VERSION, enrichmentVersion: ENRICHMENT_VERSION, source: 'deterministic_enrichment' } },
      { name: 'primary absent', meta: { taxonomyIds: ['grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.butter', taxonomyVersion: TAXONOMY_VERSION, enrichmentVersion: ENRICHMENT_VERSION, source: 'deterministic_enrichment' } },
      { name: 'invalid confidence', meta: { taxonomyIds: ['grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.milk', confidence: 1.5, taxonomyVersion: TAXONOMY_VERSION, source: 'deterministic_enrichment' } },
      { name: 'invalid provenance', meta: { taxonomyIds: ['grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.milk', taxonomyVersion: TAXONOMY_VERSION, source: 'rogue_script' } },
      { name: 'malformed attributes', meta: { taxonomyIds: ['grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.milk', taxonomyVersion: TAXONOMY_VERSION, source: 'deterministic_enrichment', attributes: [{ key: '', value: 'x' }] } },
      { name: 'unsupported field', meta: { taxonomyIds: ['grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.milk', taxonomyVersion: TAXONOMY_VERSION, source: 'deterministic_enrichment', arbitrarySecret: 'bad' } }
    ];
    for (const bc of badCases) {
      const r1 = validateGeneratedSearchMetaForPersistence(bc.meta);
      const r2 = validateMutationSnapshotWithMongoose(bc.meta);
      checkEq(r1.valid, false, `Lifecycle validator must reject ${bc.name}`);
      checkEq(r2.valid, false, `Migration Mongoose validator must reject ${bc.name}`);
    }
  });

  testGroupSync('1.2 Fingerprint truncation bounds, variant/color detection & schema model safety', () => {
    const pLong = makeCatalogProduct(2, { description: 'Creamy milk '.padEnd(650, 'x') });
    const fp1 = buildEnrichmentFingerprint(pLong);
    const fp2 = buildEnrichmentFingerprint({ ...pLong, description: `${pLong.description}extra_tail_chars` });
    const fp3 = buildEnrichmentFingerprint({ ...pLong, description: `${pLong.description.slice(0, 12)}cheese_changed${pLong.description.slice(25)}` });
    checkEq(fp1, fp2, 'Edits strictly past classification truncation bound do not thrash classification');
    checkAssert(fp1 !== fp3, 'Relevant classification edit inside bounded text must change fingerprint');

    const varBase = makeCatalogProduct(3, {
      variants: [{ label: '500 ml', price: 30, stock: 5 }],
      colorVariants: [{ colorName: 'Red', price: 30, stock: 5 }]
    });
    checkEq(hasClassificationInputChanged(varBase, { stock: 99, retailPrice: 45 }).changed, false);
    checkEq(hasClassificationInputChanged(varBase, { variants: [{ label: '1 L', price: 60, stock: 5 }] }).changed, true);
    checkEq(hasClassificationInputChanged(varBase, { colorVariants: [{ colorName: 'Blue', price: 30, stock: 5 }] }).changed, true);

    // Journal & Run schemas disable autoCreate/autoIndex and reject disallowed fields
    checkEq(enrichmentJobRunSchema.options.autoCreate, false);
    checkEq(enrichmentJobRunSchema.options.autoIndex, false);
    checkEq(enrichmentJournalEntrySchema.options.autoCreate, false);
    checkEq(enrichmentJournalEntrySchema.options.autoIndex, false);
    checkEq(RECOMMENDED_MIGRATION_INDEXES.some((idx) => idx.options.expireAfterSeconds !== undefined), false, 'Zero TTL indexes on journals');
    checkEq(canTransitionRunStatus(RUN_STATUSES.COMPLETED, RUN_STATUSES.ROLLING_BACK), true);
    checkEq(canTransitionRunStatus(RUN_STATUSES.COMPLETED, RUN_STATUSES.RUNNING), false);

    const leakedRun = validateRunDocument({
      runId: 'r_bad',
      operationType: MIGRATION_OPERATION_TYPES.BACKFILL_ENRICHMENT,
      executionMode: MIGRATION_MODES.DRY_RUN,
      targetDbIdentity: 'db:offline',
      enrichmentVersion: ENRICHMENT_VERSION,
      startedAt: new Date(),
      updatedAt: new Date(),
      wholesalePrice: 99
    });
    checkEq(leakedRun.valid, false, 'Schema strict:throw must reject wholesalePrice on Run');

    const leakedJournal = validateJournalEntryDocument({
      runId: 'r_bad',
      productId: makeObjectId(1),
      operationId: 'r_bad::1::CREATE',
      hadPreviousMeta: false,
      relevantInputFingerprint: 'abc',
      createdAt: new Date(),
      updatedAt: new Date(),
      costPrice: 55
    });
    checkEq(leakedJournal.valid, false, 'Schema strict:throw must reject costPrice on Journal');
  });

  // ------------------------------------------------------------------
  // 2. EXECUTION MODES, DRY-RUN ZERO WRITES & TARGET SAFETY
  // ------------------------------------------------------------------
  console.log('\n--- 2. Execution Modes, Default Dry-Run & Target Safeguards ---');

  await testGroupAsync('2.1 Default DRY_RUN executes zero writes & VERIFY validates cleanly without mutation', async () => {
    const prod = makeCatalogProduct(10);
    const adapter = createOfflineMigrationAdapter({ products: [prod] });

    const res = await executeEnrichmentMigration({ adapter }); // Mode omitted -> DRY_RUN default
    checkEq(res.mode, MIGRATION_MODES.DRY_RUN);
    checkEq(res.writesExecuted, 0);
    checkEq(adapter.telemetry.productUpdateAttempts, 0);
    checkEq(adapter.telemetry.journalWrites, 0);
    checkEq(adapter.telemetry.runWrites, 0);
    checkEq(adapter.stores.products[0].searchMeta, undefined, 'DRY_RUN must leave product searchMeta untouched');
    checkAssert(Boolean(res.planHash) && res.planHash.startsWith('v2_full_'), 'DRY_RUN returns full versioned planHash');

    const verRes = await executeEnrichmentMigration({ adapter, mode: MIGRATION_MODES.VERIFY });
    checkEq(verRes.mode, MIGRATION_MODES.VERIFY);
    checkEq(verRes.summary.mismatchCount, 1);
    checkEq(adapter.telemetry.productUpdateAttempts, 0);
  });

  await testGroupAsync('2.3 Full planHash integrity (>50 items, reordering invariance, stale/tampered rejection & legacy journal compat)', async () => {
    const items75 = Array.from({ length: 75 }, (_, idx) =>
      makeCatalogProduct(700 + idx, { name: `Amul Taaza Toned Milk 500ml Pack ${idx}` })
    );
    const baseAdapter = createOfflineMigrationAdapter({ products: items75.map((p) => ({ ...p })) });
    const dry75 = await executeEnrichmentMigration({
      adapter: baseAdapter,
      mode: MIGRATION_MODES.DRY_RUN,
      targetConfig: authorizedTarget()
    });
    checkEq(dry75.summary.plannedCount, 75);

    // Changing item #51 / #75 (beyond 50!) MUST change planHash
    const alteredLast = items75.map((p) => ({ ...p }));
    alteredLast[74] = makeCatalogProduct(774, { name: 'Parachute Coconut Hair Oil 200ml', category: 'Personal Care' });
    const dryAltered = await executeEnrichmentMigration({
      adapter: createOfflineMigrationAdapter({ products: alteredLast }),
      mode: MIGRATION_MODES.DRY_RUN,
      targetConfig: authorizedTarget()
    });
    checkAssert(dryAltered.planHash !== dry75.planHash, 'Changing item #75 (after first 50) must change planHash');

    // Changing item #51 previous metadata revision MUST change planHash
    const alteredPrev = items75.map((p) => ({ ...p }));
    alteredPrev[50] = makeCatalogProduct(750, {
      name: items75[50].name,
      searchMeta: {
        taxonomyIds: ['grocery.dairy.milk'],
        primaryTaxonomyId: 'grocery.dairy.milk',
        taxonomyVersion: TAXONOMY_VERSION,
        enrichmentVersion: ENRICHMENT_VERSION,
        inputFingerprint: 'stale-prev-rev',
        source: 'auto_rules',
        updatedAt: new Date(Date.UTC(2026, 0, 1))
      }
    });
    const dryPrev = await executeEnrichmentMigration({
      adapter: createOfflineMigrationAdapter({ products: alteredPrev }),
      mode: MIGRATION_MODES.DRY_RUN,
      targetConfig: authorizedTarget()
    });
    checkAssert(dryPrev.planHash !== dry75.planHash, 'Changing previous metadata revision on item #51 must change planHash');

    // Adding or removing a planned product MUST change planHash
    const dryAdded = await executeEnrichmentMigration({
      adapter: createOfflineMigrationAdapter({ products: [...items75.map((p) => ({ ...p })), makeCatalogProduct(880)] }),
      mode: MIGRATION_MODES.DRY_RUN,
      targetConfig: authorizedTarget()
    });
    const dryRemoved = await executeEnrichmentMigration({
      adapter: createOfflineMigrationAdapter({ products: items75.slice(0, 74).map((p) => ({ ...p })) }),
      mode: MIGRATION_MODES.DRY_RUN,
      targetConfig: authorizedTarget()
    });
    checkAssert(dryAdded.planHash !== dry75.planHash && dryRemoved.planHash !== dry75.planHash, 'Adding or removing product must change planHash');

    // Reordered inputs + mode/target sensitivity
    const {
      computePlanHash,
      extractPreviousMetaRevision,
      canonicalizeProposedMutation
    } = require('./src/search/enrichment/enrichmentMigrationService');
    const { planProductEnrichment } = require('./src/search/enrichment/enrichmentService');
    const samplePlans = items75.map((p) => {
      const plan = planProductEnrichment(p);
      return {
        productId: String(p._id),
        action: plan.action,
        relevantInputFingerprint: plan.fingerprint,
        previousMetaRevision: extractPreviousMetaRevision(p),
        intendedMutation: canonicalizeProposedMutation(plan.action, plan.proposedMeta)
      };
    });
    const hashA = computePlanHash(samplePlans, { mode: 'APPLY', targetDbIdentity: 'db:a@cluster0' });
    const hashReversed = computePlanHash([...samplePlans].reverse(), { mode: 'APPLY', targetDbIdentity: 'db:a@cluster0' });
    const hashOtherTarget = computePlanHash(samplePlans, { mode: 'APPLY', targetDbIdentity: 'db:b@cluster0' });
    const hashOtherMode = computePlanHash(samplePlans, { mode: 'VERIFY', targetDbIdentity: 'db:a@cluster0' });
    checkEq(hashA, hashReversed, 'Reordered inputs must yield identical canonical planHash');
    checkAssert(hashA !== hashOtherTarget && hashA !== hashOtherMode, 'Target identity and mode must alter planHash');

    // Stale / substituted planHash rejected strictly on APPLY
    await assert.rejects(
      () => executeEnrichmentMigration({
        adapter: createOfflineMigrationAdapter({ products: items75.map((p) => ({ ...p })) }),
        mode: MIGRATION_MODES.APPLY,
        runId: 'reject_stale_plan',
        targetConfig: authorizedTarget({ planHash: dryAltered.planHash })
      }),
      /PLAN_HASH_MISMATCH/
    );
    await assert.rejects(
      () => executeEnrichmentMigration({
        adapter: createOfflineMigrationAdapter({ products: items75.map((p) => ({ ...p })) }),
        mode: MIGRATION_MODES.APPLY,
        runId: 'reject_placeholder_plan',
        targetConfig: authorizedTarget({ planHash: 'offline_plan_ok' })
      }),
      /PLAN_HASH_MISMATCH/
    );
    assertionCount += 2;

    // Legacy 24-char journal planHash compatibility on RESUME without reinterpreting old format
    const pLegacy = [makeCatalogProduct(901), makeCatalogProduct(902)];
    const legacyPlanHash = 'legacy24charhash00000000';
    const legacyAdapter = createOfflineMigrationAdapter({
      products: pLegacy,
      runs: [{
        runId: 'legacy_resume_run',
        operationType: MIGRATION_OPERATION_TYPES.BACKFILL_ENRICHMENT,
        executionMode: MIGRATION_MODES.APPLY,
        targetDbIdentity: 'db:jesfi_offline_sandbox',
        planHash: legacyPlanHash,
        taxonomyVersion: TAXONOMY_VERSION,
        enrichmentVersion: ENRICHMENT_VERSION,
        status: RUN_STATUSES.FAILED,
        startedAt: new Date(),
        updatedAt: new Date(),
        lastCommittedProductId: null,
        highWaterMarkProductId: pLegacy[1]._id,
        processedCount: 0,
        plannedCount: 0,
        appliedCount: 0,
        skippedCount: 0,
        conflictCount: 0,
        failedCount: 0,
        reviewRequiredCount: 0,
        batchSize: 10
      }]
    });
    const resumedLegacy = await executeEnrichmentMigration({
      adapter: legacyAdapter,
      mode: MIGRATION_MODES.RESUME,
      runId: 'legacy_resume_run',
      targetConfig: authorizedTarget()
    });
    checkEq(resumedLegacy.status, RUN_STATUSES.COMPLETED);
    checkEq(legacyAdapter.stores.runs[0].planHash, legacyPlanHash, 'Legacy journal planHash preserved unmodified');
  });

  testGroupSync('2.2 Live write block, production URI rejection, target confirmation & credential redaction', () => {
    const fakeProdAdapter = { openProductCursor() {}, findProductById() {} }; // Missing __isOfflineTestAdapter: true
    assert.throws(
      () => validateTargetAndAuthorization({ mode: MIGRATION_MODES.APPLY, adapter: fakeProdAdapter, targetConfig: authorizedTarget() }),
      /LIVE_WRITE_DISABLED/
    );
    assertionCount += 1;

    const offlineMock = { __isOfflineTestAdapter: true };
    assert.throws(
      () => validateTargetAndAuthorization({
        mode: MIGRATION_MODES.APPLY,
        adapter: offlineMock,
        targetConfig: authorizedTarget({ targetUri: 'mongodb+srv://user:secretpass@cluster0.xyz.mongodb.net/jesfi' })
      }),
      /PRODUCTION_TARGET_BLOCKED/
    );
    assertionCount += 1;

    assert.throws(
      () => validateTargetAndAuthorization({
        mode: MIGRATION_MODES.APPLY,
        adapter: offlineMock,
        targetConfig: authorizedTarget({ targetDbName: 'wrong_db' })
      }),
      /TARGET_CONFIRMATION_FAILED/
    );
    assertionCount += 1;

    const redacted = redactTargetDbIdentity({ targetUri: 'mongodb+srv://admin:TopSecret@cluster0.mongodb.net/jesfi_prod?retryWrites=true' });
    checkEq(redacted.includes('TopSecret'), false, 'Credentials must never appear in redacted targetDbIdentity');
    checkEq(redacted.includes('admin'), false);
    checkAssert(redacted.includes('jesfi_prod'));
  });

  // ------------------------------------------------------------------
  // 3. WRITE-AHEAD ORDERING, ELIGIBILITY, PROTECTION & MANUAL REPORT
  // ------------------------------------------------------------------
  console.log('\n--- 3. Write-Ahead Journal Order, Protection, Exclusions & Reports ---');

  await testGroupAsync('3.1 Enforces Journal-Before-Product-Write ordering, preserves protected/internal/same-name items & emits review report', async () => {
    const orderEvents = [];
    const clock = makeFixedClock();

    const pMilkShopA = makeCatalogProduct(20, { shop: SHOP_A, retailPrice: 31, wholesalePrice: 27, stock: 12 });
    const pMilkShopB = makeCatalogProduct(21, { shop: SHOP_B, retailPrice: 33, wholesalePrice: 28, stock: 8 });
    const pProtected = makeCatalogProduct(22, {
      name: 'Parachute Coconut Hair Oil 200ml',
      category: 'Personal Care',
      searchMeta: {
        taxonomyIds: ['beauty.hair_care.hair_oil'],
        primaryTaxonomyId: 'beauty.hair_care.hair_oil',
        source: 'manual_review',
        isManuallyVerified: true,
        taxonomyVersion: TAXONOMY_VERSION,
        enrichmentVersion: ENRICHMENT_VERSION,
        inputFingerprint: 'manual-fp-locked'
      }
    });
    const pInternal = makeCatalogProduct(23, { name: 'Amul Milk Slip', catalogSource: 'shopping_slip_internal' });
    const pAmbiguous = makeCatalogProduct(24, { name: 'Herbal Honey Lemon Face Wash 100ml', category: 'Personal Care' });
    const pUnknown = makeCatalogProduct(25, { name: 'Handcrafted Decorative Brass Idol', category: 'Household', description: 'Unique craft' });

    const adapter = createOfflineMigrationAdapter({
      products: [pMilkShopA, pMilkShopB, pProtected, pInternal, pAmbiguous, pUnknown],
      faultHook: ({ phase, entry }) => {
        if (['before_journal_write', 'after_journal_write', 'before_product_update', 'after_product_update', 'before_checkpoint_advance'].includes(phase)) {
          orderEvents.push(`${phase}:${entry?.operationId || 'chk'}`);
        }
      }
    });

    const applyRes = await applyWithReviewedPlan({
      adapter,
      runId: 'run_wal_01',
      batchSize: 50,
      clock
    });

    checkEq(applyRes.status, RUN_STATUSES.COMPLETED);
    checkEq(applyRes.summary.appliedCount, 2, 'Both same-name Shop A & Shop B milk items must enrich independently');
    checkEq(applyRes.summary.skippedCount, 3, 'Protected, internal, and unknown-skipped counted safely');
    checkEq(applyRes.summary.reviewRequiredCount, 1, 'Ambiguous item reported for manual review');

    // Verify strict Write-Ahead order: journal write -> product update -> checkpoint
    const jWriteIdx = orderEvents.findIndex((e) => e.startsWith('after_journal_write:'));
    const pUpdateIdx = orderEvents.findIndex((e) => e.startsWith('before_product_update:'));
    const chkIdx = orderEvents.findIndex((e) => e.startsWith('before_checkpoint_advance:'));
    checkAssert(jWriteIdx >= 0 && pUpdateIdx > jWriteIdx && chkIdx > pUpdateIdx, 'Journal write must strictly precede Product update which precedes checkpoint');

    // Protected & internal untouched, operational prices & stock untouched
    const storeA = adapter.stores.products.find((p) => String(p._id) === String(pMilkShopA._id));
    const storeB = adapter.stores.products.find((p) => String(p._id) === String(pMilkShopB._id));
    checkEq(storeA.stock, 12);
    checkEq(storeA.retailPrice, 31);
    checkEq(storeA.wholesalePrice, 27);
    checkEq(storeA.searchMeta.primaryTaxonomyId, 'grocery.dairy.milk');
    checkEq(storeB.searchMeta.primaryTaxonomyId, 'grocery.dairy.milk');
    checkEq(adapter.stores.products[2].searchMeta.inputFingerprint, 'manual-fp-locked', 'Protected metadata untouched');
    checkEq(adapter.stores.products[3].searchMeta, undefined, 'shopping_slip_internal never enriched');

    // Manual review report has zero wholesale/cost prices or customer data
    checkEq(applyRes.manualReviewReport.length, 1);
    const rev = applyRes.manualReviewReport[0];
    checkEq(rev.wholesalePrice, undefined);
    checkEq(rev.retailPrice, undefined);
    checkEq(rev.outcome, 'AMBIGUOUS');

    // Duplicate operationId / (runId, productId) blocked cleanly
    await assert.rejects(() => adapter.createJournalEntry(adapter.stores.journalEntries[0]), /Duplicate/);
    assertionCount += 1;
  });

  // ------------------------------------------------------------------
  // 4. CRASH RECOVERY (CRASHES A-E), RETRIES & CURSOR CLEANUP
  // ------------------------------------------------------------------
  console.log('\n--- 4. Crash Recovery Scenarios (A through E), Retries & Cursor Cleanup ---');

  await testGroupAsync('4.1 Crash A (before journal write) and Crash B (after PREPARED_WRITE, before Product update)', async () => {
    const products = [1, 2, 3, 4].map((i) => makeCatalogProduct(100 + i));

    // CRASH A: Fail right before writing journal #3 (batchSize=2 so batch 1 [1,2] committed!)
    let journalAttempt = 0;
    const adapterA = createOfflineMigrationAdapter({
      products: products.map((p) => ({ ...p })),
      faultHook: ({ phase }) => {
        if (phase === 'before_journal_write') {
          journalAttempt += 1;
          if (journalAttempt === 3) throw new Error('CRASH_A_BEFORE_JOURNAL');
        }
      }
    });
    await assert.rejects(
      () => applyWithReviewedPlan({ adapter: adapterA, runId: 'crash_a', batchSize: 2 }),
      /CRASH_A/
    );
    assertionCount += 1;
    checkEq(adapterA.telemetry.cursorsClosed, adapterA.telemetry.cursorsOpened, 'Cursor must close even on Crash A');
    checkEq(adapterA.stores.runs[0].status, RUN_STATUSES.FAILED);

    const adapterARecover = createOfflineMigrationAdapter({
      products: adapterA.stores.products,
      runs: adapterA.stores.runs,
      journalEntries: adapterA.stores.journalEntries
    });
    const resA = await executeEnrichmentMigration({
      adapter: adapterARecover,
      mode: MIGRATION_MODES.RESUME,
      runId: 'crash_a',
      batchSize: 2,
      targetConfig: authorizedTarget()
    });
    checkEq(resA.status, RUN_STATUSES.COMPLETED);
    checkEq(resA.summary.appliedCount, 4, 'All 4 items completed after Crash A recovery');

    // CRASH B: Fail AFTER PREPARED_WRITE for #3, BEFORE Product.updateOne
    let prodAttempt = 0;
    const adapterB = createOfflineMigrationAdapter({
      products: products.map((p) => ({ ...p })),
      faultHook: ({ phase }) => {
        if (phase === 'before_product_update') {
          prodAttempt += 1;
          if (prodAttempt === 3) {
            const err = new Error('CRASH_B_BEFORE_PRODUCT_WRITE');
            err.isProcessCrash = true;
            throw err;
          }
        }
      }
    });
    await assert.rejects(
      () => applyWithReviewedPlan({ adapter: adapterB, runId: 'crash_b', batchSize: 2 }),
      /CRASH_B/
    );
    assertionCount += 1;
    const j3 = adapterB.stores.journalEntries.find((j) => String(j.productId) === String(products[2]._id));
    checkEq(j3.status, JOURNAL_ENTRY_STATUSES.PREPARED_WRITE);

    const adapterBRecover = createOfflineMigrationAdapter({
      products: adapterB.stores.products,
      runs: adapterB.stores.runs,
      journalEntries: adapterB.stores.journalEntries
    });
    const resB = await executeEnrichmentMigration({
      adapter: adapterBRecover,
      mode: MIGRATION_MODES.RESUME,
      runId: 'crash_b',
      batchSize: 2,
      targetConfig: authorizedTarget()
    });
    checkEq(resB.status, RUN_STATUSES.COMPLETED);
    checkEq(resB.summary.appliedCount, 4);
    checkAssert(adapterBRecover.stores.products.every((p) => p.searchMeta?.primaryTaxonomyId === 'grocery.dairy.milk'));
  });

  await testGroupAsync('4.2 Crash C (after Product update, before APPLIED journal) & Crash D (before checkpoint advance)', async () => {
    const products = [1, 2, 3, 4].map((i) => makeCatalogProduct(120 + i));

    // CRASH C: Crash immediately after Product.updateOne on #3 -> journal #3 stays PREPARED_WRITE while Product #3 has new meta!
    let afterProdCount = 0;
    const adapterC = createOfflineMigrationAdapter({
      products: products.map((p) => ({ ...p })),
      faultHook: ({ phase }) => {
        if (phase === 'after_product_update') {
          afterProdCount += 1;
          if (afterProdCount === 3) {
            const err = new Error('CRASH_C_AFTER_PRODUCT_UPDATE');
            err.isProcessCrash = true;
            throw err;
          }
        }
      }
    });
    await assert.rejects(
      () => applyWithReviewedPlan({ adapter: adapterC, runId: 'crash_c', batchSize: 2 }),
      /CRASH_C/
    );
    assertionCount += 1;
    const jC3 = adapterC.stores.journalEntries.find((j) => String(j.productId) === String(products[2]._id));
    checkEq(jC3.status, JOURNAL_ENTRY_STATUSES.PREPARED_WRITE);
    checkEq(adapterC.stores.products[2].searchMeta.primaryTaxonomyId, 'grocery.dairy.milk');

    const adapterCRecover = createOfflineMigrationAdapter({
      products: adapterC.stores.products,
      runs: adapterC.stores.runs,
      journalEntries: adapterC.stores.journalEntries
    });
    const resC = await executeEnrichmentMigration({
      adapter: adapterCRecover,
      mode: MIGRATION_MODES.RESUME,
      runId: 'crash_c',
      batchSize: 2,
      targetConfig: authorizedTarget()
    });
    checkEq(resC.status, RUN_STATUSES.COMPLETED);
    checkEq(resC.summary.appliedCount, 4);
    // Product #3 must NOT be updated twice during Crash C recovery (only item #4 needed write = 1 attempt!)
    checkEq(adapterCRecover.telemetry.productUpdateAttempts, 1, 'Crash C must promote PREPARED_WRITE -> APPLIED with 0 duplicate writes');

    // CRASH D: Crash before advancing batch 2 checkpoint (after #3 & #4 already APPLIED!)
    let chkCount = 0;
    const adapterD = createOfflineMigrationAdapter({
      products: products.map((p) => ({ ...p })),
      faultHook: ({ phase }) => {
        if (phase === 'before_checkpoint_advance') {
          chkCount += 1;
          if (chkCount === 2) throw new Error('CRASH_D_BEFORE_CHECKPOINT');
        }
      }
    });
    await assert.rejects(
      () => applyWithReviewedPlan({ adapter: adapterD, runId: 'crash_d', batchSize: 2 }),
      /CRASH_D/
    );
    assertionCount += 1;
    const adapterDRecover = createOfflineMigrationAdapter({
      products: adapterD.stores.products,
      runs: adapterD.stores.runs,
      journalEntries: adapterD.stores.journalEntries
    });
    const resD = await executeEnrichmentMigration({
      adapter: adapterDRecover,
      mode: MIGRATION_MODES.RESUME,
      runId: 'crash_d',
      batchSize: 2,
      targetConfig: authorizedTarget()
    });
    checkEq(resD.status, RUN_STATUSES.COMPLETED);
    checkEq(adapterDRecover.telemetry.productUpdateAttempts, 0, 'Crash D recovery must perform 0 duplicate writes when all entries already APPLIED');
  });

  await testGroupAsync('4.3 Bounded transient retry honors MAX_TRANSIENT_RETRIES and handles permanent errors cleanly', async () => {
    const p1 = makeCatalogProduct(140);
    const p2 = makeCatalogProduct(141);
    let attemptsP1 = 0;
    let attemptsP2 = 0;
    const adapter = createOfflineMigrationAdapter({
      products: [p1, p2],
      faultHook: ({ phase, productId }) => {
        if (phase === 'before_product_update' && productId === String(p1._id)) {
          attemptsP1 += 1;
          if (attemptsP1 <= 2) {
            const err = new Error('Transient network blip');
            err.isTransient = true;
            throw err;
          }
        }
        if (phase === 'before_product_update' && productId === String(p2._id)) {
          attemptsP2 += 1;
          const err = new Error('Persistent write timeout');
          err.isTransient = true;
          throw err;
        }
      }
    });
    const res = await applyWithReviewedPlan({
      adapter,
      runId: 'retry_run'
    });
    checkEq(attemptsP1, 3, 'Should succeed on 3rd attempt (initial + 2 retries)');
    checkEq(attemptsP2, 3, 'Should stop after MAX_TRANSIENT_RETRIES=2');
    checkEq(res.status, RUN_STATUSES.COMPLETED_WITH_CONFLICTS);
    checkEq(res.summary.appliedCount, 1);
    checkEq(res.summary.failedCount, 1);
  });

  // ------------------------------------------------------------------
  // 5. CONCURRENCY, CAS CONFLICTS, LEASE PROTECTION & DELETIONS
  // ------------------------------------------------------------------
  console.log('\n--- 5. Concurrent Edits, Manual Verification, Deletions & Run Leases ---');

  await testGroupAsync('5.1 CAS detects concurrent product edit, manual verification, deleted product & active lease lock', async () => {
    const pEdit = makeCatalogProduct(160);
    const pManual = makeCatalogProduct(161);
    const pDelete = makeCatalogProduct(162);

    const adapter = createOfflineMigrationAdapter({
      products: [pEdit, pManual, pDelete],
      faultHook: ({ phase, productId }) => {
        if (phase === 'before_product_update' && productId === String(pEdit._id)) {
          // Merchant renames product concurrently while migration planned milk!
          adapter.stores.products[0].name = 'Parachute Coconut Hair Oil';
        }
        if (phase === 'before_product_update' && productId === String(pManual._id)) {
          // Admin manually verifies concurrently!
          adapter.stores.products[1].searchMeta = {
            taxonomyIds: ['grocery.dairy.milk'],
            primaryTaxonomyId: 'grocery.dairy.milk',
            source: 'manual_review',
            isManuallyVerified: true,
            taxonomyVersion: TAXONOMY_VERSION,
            enrichmentVersion: ENRICHMENT_VERSION,
            inputFingerprint: 'admin-override'
          };
        }
        if (phase === 'before_product_update' && productId === String(pDelete._id)) {
          adapter.stores.products.splice(2, 1);
        }
      }
    });

    const res = await applyWithReviewedPlan({
      adapter,
      runId: 'cas_races'
    });
    checkEq(res.status, RUN_STATUSES.COMPLETED_WITH_CONFLICTS);
    checkEq(res.summary.conflictCount, 3);
    checkEq(adapter.stores.products.length, 2, 'Deleted product must never be recreated');
    checkEq(adapter.stores.products[0].name, 'Parachute Coconut Hair Oil');
    checkEq(adapter.stores.products[1].searchMeta.inputFingerprint, 'admin-override');

    // Overlapping active run lease blocks concurrent APPLY and ROLLBACK
    const leasedAdapter = createOfflineMigrationAdapter({
      products: [makeCatalogProduct(165)],
      runs: [{
        runId: 'active_other',
        operationType: MIGRATION_OPERATION_TYPES.BACKFILL_ENRICHMENT,
        executionMode: MIGRATION_MODES.APPLY,
        targetDbIdentity: 'db:jesfi_offline_sandbox',
        taxonomyVersion: TAXONOMY_VERSION,
        enrichmentVersion: ENRICHMENT_VERSION,
        status: RUN_STATUSES.RUNNING,
        startedAt: new Date(),
        updatedAt: new Date(),
        leaseOwner: 'other_worker',
        leaseExpiresAt: new Date(Date.now() + 60000),
        batchSize: 100
      }]
    });
    await assert.rejects(
      () => executeEnrichmentMigration({ adapter: leasedAdapter, mode: MIGRATION_MODES.APPLY, runId: 'new_run', targetConfig: authorizedTarget() }),
      /CONCURRENT_RUN_BLOCKED/
    );
    await assert.rejects(
      () => executeEnrichmentRollback({ adapter: leasedAdapter, runId: 'active_other', targetConfig: authorizedTarget() }),
      /CONCURRENT_RUN_BLOCKED/
    );
    assertionCount += 2;
  });

  // ------------------------------------------------------------------
  // 6. NON-DESTRUCTIVE ROLLBACK, CONFLICTS, CRASH E & IDEMPOTENCY
  // ------------------------------------------------------------------
  console.log('\n--- 6. Non-Destructive Rollback, Conflicts, Partial, Crash E & Idempotency ---');

  await testGroupAsync('6.1 Rollback restores previous meta, removes only added meta, skips deleted, guards manual/newer writes & survives Crash E', async () => {
    const clock = makeFixedClock();
    const prevMeta = generateSearchMetadata(makeCatalogProduct(201, { name: 'Amul Taaza Toned Milk 500ml' }), { now: clock() }).searchMeta;

    const pHadPrev = makeCatalogProduct(201, {
      name: 'Amul Taaza Toned Milk 500ml',
      searchMeta: { ...prevMeta, inputFingerprint: 'older-v-fp' } // Force update plan
    });
    const pNoPrev = makeCatalogProduct(202, { name: 'Tata Table Salt Iodized 1kg', category: 'Grocery' });
    const pNewerEditLater = makeCatalogProduct(203, { name: 'Parachute Coconut Hair Oil 200ml', category: 'Personal Care' });
    const pManualLater = makeCatalogProduct(204, { name: 'Dettol Original Soap', category: 'Personal Care' });
    const pDeletedLater = makeCatalogProduct(205, { name: 'Maggi 2-Minute Noodles', category: 'Grocery' });

    const adapter = createOfflineMigrationAdapter({
      products: [pHadPrev, pNoPrev, pNewerEditLater, pManualLater, pDeletedLater]
    });

    const runRes = await applyWithReviewedPlan({
      adapter,
      runId: 'rb_target',
      clock
    });
    checkEq(runRes.summary.appliedCount, 5);

    // Concurrent stock change on pHadPrev must survive rollback!
    adapter.stores.products[0].stock = 7;
    // Simulate post-migration changes before rollback:
    adapter.stores.products[2].searchMeta.updatedAt = new Date(Date.UTC(2027, 0, 1)); // Newer migration/revision
    adapter.stores.products[3].searchMeta.isManuallyVerified = true;
    adapter.stores.products[3].searchMeta.source = 'manual_review';
    adapter.stores.products.splice(4, 1); // Deleted

    const rbRes = await executeEnrichmentRollback({
      adapter,
      runId: 'rb_target',
      targetConfig: authorizedTarget(),
      clock
    });
    checkEq(rbRes.status, RUN_STATUSES.ROLLBACK_PARTIAL);
    checkEq(rbRes.summary.rollbackCount, 2, 'pHadPrev and pNoPrev rolled back');
    checkEq(rbRes.summary.rollbackConflictCount, 2, 'pNewerEditLater and pManualLater protected from rollback');
    checkEq(rbRes.summary.rollbackSkippedCount, 1, 'Deleted SKU skipped without recreation');
    checkEq(adapter.stores.products[0].stock, 7, 'Stock preserved on rollback');
    checkEq(adapter.stores.products[0].searchMeta.inputFingerprint, 'older-v-fp', 'Previous searchMeta restored');
    checkEq(adapter.stores.products[1].searchMeta, undefined, 'Only newly added searchMeta unset');
    checkEq(adapter.stores.products[3].searchMeta.source, 'manual_review', 'Manual verification preserved across rollback');

    // Full clean rollback + Crash E + Idempotency test
    const cleanAdapter = createOfflineMigrationAdapter({
      products: [makeCatalogProduct(220), makeCatalogProduct(221)]
    });
    await applyWithReviewedPlan({
      adapter: cleanAdapter,
      runId: 'rb_crash_e',
      clock
    });

    // Inject Crash E right after restoring product #1 before journal marked ROLLED_BACK
    let rbProdCount = 0;
    const crashEAdapter = createOfflineMigrationAdapter({
      products: cleanAdapter.stores.products,
      runs: cleanAdapter.stores.runs,
      journalEntries: cleanAdapter.stores.journalEntries,
      faultHook: ({ phase }) => {
        if (phase === 'after_product_update') {
          rbProdCount += 1;
          if (rbProdCount === 1) throw new Error('CRASH_E_DURING_ROLLBACK');
        }
      }
    });
    await assert.rejects(
      () => executeEnrichmentRollback({ adapter: crashEAdapter, runId: 'rb_crash_e', targetConfig: authorizedTarget(), clock }),
      /CRASH_E/
    );
    assertionCount += 1;

    const resumeRbAdapter = createOfflineMigrationAdapter({
      products: crashEAdapter.stores.products,
      runs: crashEAdapter.stores.runs,
      journalEntries: crashEAdapter.stores.journalEntries
    });
    const rbFinal = await executeEnrichmentRollback({
      adapter: resumeRbAdapter,
      runId: 'rb_crash_e',
      targetConfig: authorizedTarget(),
      clock
    });
    checkEq(rbFinal.status, RUN_STATUSES.ROLLED_BACK);
    checkEq(rbFinal.summary.rollbackCount, 2);
    checkEq(resumeRbAdapter.telemetry.productUpdateAttempts, 1, 'Crash E recovery only writes remaining entry');

    // Idempotent re-run of completed ROLLED_BACK run performs zero writes
    const rbRepeat = await executeEnrichmentRollback({
      adapter: resumeRbAdapter,
      runId: 'rb_crash_e',
      targetConfig: authorizedTarget(),
      clock
    });
    checkEq(rbRepeat.status, RUN_STATUSES.ROLLED_BACK);
    checkEq(resumeRbAdapter.telemetry.productUpdateAttempts, 1);
  });

  // ------------------------------------------------------------------
  // 7. HISTORICAL PROVENANCE AUDIT & SAME-NAME DISAMBIGUATION
  // ------------------------------------------------------------------
  console.log('\n--- 7. Historical Shopping Slip Provenance Audit & Review Report ---');

  testGroupSync('7.1 Name/stock=999/slip-only never confirm internal; merchant_catalog locked; CSV report strips pricing', () => {
    const slipOrderId = makeObjectId(9001);
    const slipId = makeObjectId(9002);
    const prodSlipHeuristic = makeCatalogProduct(301, { name: 'Shopping Slip Order', unit: '1 slip', stock: 999, description: '', catalogSource: undefined });
    const prodSameNameMerchant = makeCatalogProduct(302, { name: 'Shopping Slip Order', catalogSource: 'merchant_catalog', retailPrice: 120, wholesalePrice: 80 });
    const prodMarkedInternal = makeCatalogProduct(303, { name: 'Internal', catalogSource: 'shopping_slip_internal' });

    const audit = classifyHistoricalProducts({
      products: [prodSlipHeuristic, prodSameNameMerchant, prodMarkedInternal],
      slips: [{ _id: slipId, orderId: slipOrderId }],
      orders: [{ _id: slipOrderId, items: [{ product: prodSlipHeuristic._id }] }]
    });
    checkEq(audit.confirmedInternalIds.length, 0, 'Heuristic-only item must NOT be confirmed automatically');
    checkEq(audit.counts.reviewRequired, 1);
    checkEq(audit.counts.verifiedMerchantCatalog, 1);
    checkEq(audit.counts.alreadyMarkedInternal, 1);

    const report = generateHistoricalManualReviewReport({
      products: [prodSlipHeuristic, prodSameNameMerchant, prodMarkedInternal],
      slips: [{ _id: slipId, orderId: slipOrderId }],
      orders: [{ _id: slipOrderId, items: [{ product: prodSlipHeuristic._id }] }]
    });
    checkEq(report.entries.length, 1);
    checkEq(report.entries[0].outcome, CLASSIFICATION_STATES.REVIEW_REQUIRED);
    checkEq(report.csv.includes('wholesalePrice'), false);
    checkEq(report.csv.includes('120'), false);
  });

  // ------------------------------------------------------------------
  // 8. MULTI-SCALE PERFORMANCE & STORAGE DIAGNOSTICS (100 / 1000 / 3000)
  // ------------------------------------------------------------------
  console.log('\n--- 8. Offline Scale, Journal Size & Heap Diagnostics (100 / 1,000 / 3,000) ---');

  await testGroupAsync('8.1 Benchmarks 100, 1000, and 3000 synthetic products cleanly offline', async () => {
    const sampleNames = [
      ['Amul Taaza Toned Milk 500ml', 'Dairy'],
      ['Parachute Coconut Hair Oil 200ml', 'Personal Care'],
      ['Tata Table Salt Iodized 1kg', 'Grocery'],
      ['Britannia Marie Gold Biscuits 250g', 'Bakery'],
      ['Dettol Original Soap 75g', 'Personal Care'],
      ['Usha Mist Air Ceiling Fan', 'Electronics']
    ];

    const results = [];
    for (const scale of [100, 1000, 3000]) {
      const products = [];
      for (let i = 0; i < scale; i += 1) {
        const [n, c] = sampleNames[i % sampleNames.length];
        products.push(makeCatalogProduct(5000 + i, {
          shop: i % 2 === 0 ? SHOP_A : SHOP_B,
          name: `${n} Pack ${i}`,
          category: c
        }));
      }

      const adapter = createOfflineMigrationAdapter({ products });
      const heapBefore = process.memoryUsage().heapUsed;
      const t0 = performance.now();
      const res = await applyWithReviewedPlan({
        adapter,
        runId: `bench_${scale}`,
        batchSize: 100
      });
      const elapsedMs = performance.now() - t0;
      const heapAfter = process.memoryUsage().heapUsed;
      const heapDeltaKb = Math.round((heapAfter - heapBefore) / 1024);

      checkEq(res.status, RUN_STATUSES.COMPLETED);
      checkEq(res.summary.appliedCount, scale);
      checkAssert(adapter.telemetry.maxBatchObserved <= 100, 'Max batch must not exceed batchSize=100');
      checkEq(adapter.telemetry.cursorsClosed, adapter.telemetry.cursorsOpened);

      const sampleEntryBytes = adapter.stores.journalEntries.length > 0
        ? Buffer.byteLength(JSON.stringify(adapter.stores.journalEntries[0]), 'utf8')
        : 0;
      const serializedTotalKb = Math.round((sampleEntryBytes * adapter.stores.journalEntries.length) / 1024);
      // Conservative est: ~1.35x BSON/WiredTiger doc overhead + ~1.4x for 3 indexes on (runId, productId, operationId, status)
      const estimatedMongoKb = Math.round(serializedTotalKb * 1.35 * 1.4);

      results.push({
        scale,
        elapsedMs: Number(elapsedMs.toFixed(1)),
        docsPerSec: Math.round((scale / elapsedMs) * 1000),
        maxBatch: adapter.telemetry.maxBatchObserved,
        casWrites: adapter.telemetry.productUpdateAttempts,
        avgJournalEntryBytes: sampleEntryBytes,
        serializedJournalKb: serializedTotalKb,
        estMongoWithIndexKb: estimatedMongoKb,
        heapDeltaKb
      });
    }

    for (const r of results) {
      console.log(
        `  [DIAG-${r.scale}] ${r.elapsedMs}ms (${r.docsPerSec} docs/s) | maxBatch=${r.maxBatch} | casOps=${r.casWrites} | entry=${r.avgJournalEntryBytes}B | serializedJournal=${r.serializedJournalKb}KB | estMongo+Idx~=${r.estMongoWithIndexKb}KB | heapDelta=${r.heapDeltaKb}KB`
      );
    }

    // Print representative rollback journal example
    const sampleP = makeCatalogProduct(9991);
    const sampleAd = createOfflineMigrationAdapter({ products: [sampleP] });
    await applyWithReviewedPlan({
      adapter: sampleAd,
      runId: 'sample_print'
    });
    console.log('\n  [SAMPLE APPLIED JOURNAL ENTRY]:', JSON.stringify({
      runId: sampleAd.stores.journalEntries[0].runId,
      operationId: sampleAd.stores.journalEntries[0].operationId,
      hadPreviousMeta: sampleAd.stores.journalEntries[0].hadPreviousMeta,
      status: sampleAd.stores.journalEntries[0].status,
      primaryTaxonomyId: sampleAd.stores.journalEntries[0].proposedSearchMeta.primaryTaxonomyId
    }));
  });

  console.log('\n========================================================================');
  console.log(` TEST GROUPS SUMMARY : ${groupPassed} passed, ${groupFailed} failed`);
  console.log(` INDIVIDUAL ASSERTIONS: ${assertionCount} executed cleanly`);
  console.log('========================================================================');

  if (groupFailed > 0 || assertionCount < 40) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
