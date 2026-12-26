'use strict';

/**
 * JesFi Phase 3.3A — Historical Provenance Verification & Migration Readiness Test Suite
 *
 * Strictly OFFLINE & isolated:
 * - Blocks mongoose connections & external network calls via searchTestHarness.
 * - Tests every Section 6 scenario deterministically without live MongoDB access.
 * - Verifies ReadOnlyGuard enforcement, bounded queries, zero PII/wholesale leaks,
 *   deadline cancellation, cursor cleanup, and CLI safety invariants.
 */

const assert = require('assert');
const path = require('path');
const { spawnSync } = require('child_process');
const mongoose = require('mongoose');

const createOfflineUnconnectedConnection = (() => {
  const orig = mongoose.createConnection.bind(mongoose);
  return () => {
    const conn = orig();
    assert.strictEqual(conn.readyState, 0);
    return conn;
  };
})();

const { createIsolatedSearchContext } = require('./fixtures/searchTestHarness');
const {
  STAGE_STATUS,
  verifyExpectedClusterIdentity,
  inspectUriStructureSafely
} = require('./scripts/audit-catalog-search-readiness');
const {
  PROVENANCE_VERIFICATION_VERSION,
  EXPECTED_COLLECTIONS,
  KNOWN_SLIP_PROJECTION_FIELDS,
  SANITIZED_ORDER_LINK_PROJECTION,
  SANITIZED_PRODUCT_PROVENANCE_PROJECTION,
  buildMissingCollectionSetReport,
  runHistoricalProvenanceVerification,
  validateProvenanceCliArgs
} = require('./scripts/verify-historical-provenance');
const { CLASSIFICATION_STATES } = require('./scripts/audit-shopping-slip-products');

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

function getByPath(obj, dotPath) {
  const parts = String(dotPath).split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      cur = cur.map((el) => (el && typeof el === 'object' ? el[p] : undefined)).filter((v) => v !== undefined);
    } else {
      cur = cur[p];
    }
  }
  return cur;
}

function matchesClause(doc, filter = {}) {
  if (!filter || typeof filter !== 'object' || Object.keys(filter).length === 0) return true;
  if (Array.isArray(filter.$or)) {
    return filter.$or.some((sub) => matchesClause(doc, sub));
  }
  if (Array.isArray(filter.$and)) {
    return filter.$and.every((sub) => matchesClause(doc, sub));
  }
  for (const [k, cond] of Object.entries(filter)) {
    const val = getByPath(doc, k);
    if (cond && typeof cond === 'object' && !(cond instanceof mongoose.Types.ObjectId) && !(cond instanceof RegExp)) {
      if ('$exists' in cond) {
        const exists = Array.isArray(val) ? val.length > 0 : val !== undefined;
        if (Boolean(cond.$exists) !== exists) return false;
      }
      if ('$ne' in cond) {
        if (cond.$ne === null && (val === null || val === undefined)) return false;
        if (cond.$ne !== null && String(val) === String(cond.$ne)) return false;
      }
      if ('$in' in cond) {
        const targets = cond.$in.map(String);
        const vals = Array.isArray(val) ? val.map(String) : [String(val)];
        if (!vals.some((v) => targets.includes(v))) return false;
      }
      if ('$regex' in cond) {
        const rx = cond.$regex instanceof RegExp ? cond.$regex : new RegExp(cond.$regex, cond.$options || '');
        if (!rx.test(String(val || ''))) return false;
      }
    } else {
      if (String(val) !== String(cond)) return false;
    }
  }
  return true;
}

function projectDoc(doc, selectSpec) {
  if (!selectSpec || typeof selectSpec !== 'string') return { ...doc };
  const fields = selectSpec.trim().split(/\s+/).filter(Boolean);
  const out = { _id: doc._id };
  for (const f of fields) {
    if (f.includes('.')) {
      const [root, leaf] = f.split('.');
      if (Array.isArray(doc[root])) {
        out[root] = doc[root].map((item) => {
          if (!item || typeof item !== 'object') return item;
          const kept = {};
          for (const f2 of fields.filter((x) => x.startsWith(`${root}.`))) {
            const subK = f2.split('.')[1];
            if (item[subK] !== undefined) kept[subK] = item[subK];
          }
          return kept;
        });
      } else if (doc[root] !== undefined) {
        out[root] = doc[root];
      }
    } else if (doc[f] !== undefined) {
      out[f] = doc[f];
    }
  }
  return out;
}

function createOfflineCollectionModel(docs = [], opts = {}) {
  const telemetry = {
    findCalls: [],
    countCalls: [],
    cursorsOpened: 0,
    cursorsClosed: 0,
    unboundedOrderScans: 0,
    slowAbortObserved: false
  };

  const makeQuery = (filter = {}, mode = 'find', initialSignal = null) => {
    const state = { filter, projection: null, maxTimeMs: null, signal: initialSignal };
    const q = {
      select(p) { state.projection = p; return q; },
      sort() { return q; },
      batchSize() { return q; },
      lean() { return q; },
      maxTimeMS(ms, extra) {
        state.maxTimeMs = ms;
        if (extra && extra.signal) state.signal = extra.signal;
        return q;
      },
      cursor(cOpts = {}) {
        if (cOpts.signal) state.signal = cOpts.signal;
        telemetry.cursorsOpened += 1;
        let idx = 0;
        let closed = false;
        const matched = docs.filter((d) => matchesClause(d, state.filter));
        const cursorObj = {
          async next() {
            if (closed) return null;
            if (opts.hangOnCursorNext) {
              return new Promise((resolve, reject) => {
                const onAbort = () => {
                  telemetry.slowAbortObserved = true;
                  const err = new Error('This operation was aborted');
                  err.name = 'AbortError';
                  reject(err);
                };
                if (state.signal?.aborted) return onAbort();
                if (state.signal) state.signal.addEventListener('abort', onAbort, { once: true });
              });
            }
            if (idx >= matched.length) return null;
            const d = matched[idx];
            idx += 1;
            return projectDoc(d, state.projection);
          },
          async close() {
            if (!closed) {
              closed = true;
              telemetry.cursorsClosed += 1;
            }
          }
        };
        return cursorObj;
      },
      async exec() {
        if (mode === 'count') {
          telemetry.countCalls.push(filter);
          return docs.filter((d) => matchesClause(d, state.filter)).length;
        }
        return docs.filter((d) => matchesClause(d, state.filter)).map((d) => projectDoc(d, state.projection));
      },
      then(resolve, reject) {
        return q.exec().then(resolve, reject);
      }
    };
    return q;
  };

  return {
    telemetry,
    find(filter = {}, _proj = null, findOpts = {}) {
      telemetry.findCalls.push(filter);
      if (opts.label === 'Order' && Object.keys(filter).length === 0) {
        telemetry.unboundedOrderScans += 1;
      }
      return makeQuery(filter, 'find', findOpts?.signal || null);
    },
    findOne(filter = {}) {
      telemetry.findCalls.push(filter);
      return makeQuery(filter, 'findOne');
    },
    countDocuments(filter = {}) {
      return makeQuery(filter, 'count');
    },
    estimatedDocumentCount() {
      return Promise.resolve(docs.length);
    },
    distinct() {
      return Promise.resolve([]);
    },
    aggregate() {
      return {
        exec: async () => [],
        cursor: () => ({ next: async () => null, close: async () => {} })
      };
    }
  };
}

async function main() {
  // Block accidental live DB or outbound HTTP calls globally for this offline suite
  createIsolatedSearchContext({ towns: [], shops: [], products: [] });

  console.log('========================================================================');
  console.log(' JESFI PHASE 3.3A — HISTORICAL PROVENANCE VERIFICATION SUITE');
  console.log('========================================================================\n');

  const oid = (n) => new mongoose.Types.ObjectId(`68a000000000000000${String(n).padStart(6, '0')}`);

  check('1. Sanitized projections & cluster/collection constants reject PII, wholesale prices, and unexpected schema assumptions', () => {
    assert.strictEqual(PROVENANCE_VERIFICATION_VERSION, '1.0.0');
    assert.deepStrictEqual(EXPECTED_COLLECTIONS, {
      product: 'products',
      shoppingSlip: 'shoppingslips',
      order: 'orders'
    });
    for (const forbidden of ['customerName', 'phone', 'address', 'deliveryLocation', 'payment', 'wholesalePrice', 'costPrice']) {
      assert(!KNOWN_SLIP_PROJECTION_FIELDS.includes(forbidden), `Slip projection must exclude ${forbidden}`);
      assert(!SANITIZED_ORDER_LINK_PROJECTION.includes(forbidden), `Order projection must exclude ${forbidden}`);
      assert(!SANITIZED_PRODUCT_PROVENANCE_PROJECTION.includes(forbidden), `Product projection must exclude ${forbidden}`);
    }
    const exactMatch = verifyExpectedClusterIdentity(
      'mongodb+srv://jesfi_audit_ro:pw@cluster0.hxkq0ai.mongodb.net/test?retryWrites=true',
      'cluster0.hxkq0ai.mongodb.net'
    );
    assert.strictEqual(exactMatch.matched, true);
    const mismatch = verifyExpectedClusterIdentity(
      'mongodb+srv://jesfi_audit_ro:pw@othercluster.hxkq0ai.mongodb.net/test',
      'cluster0.hxkq0ai.mongodb.net'
    );
    assert.strictEqual(mismatch.matched, false);
    const uriInfo = inspectUriStructureSafely('mongodb+srv://jesfi_audit_ro:TopSecret123@cluster0.hxkq0ai.mongodb.net/test');
    assert(!JSON.stringify(uriInfo).includes('TopSecret123'));
  });

  await checkAsync('2. Empty ShoppingSlip collection keeps unmarked products separate from verifiedMerchantCatalog and avoids unbounded Order scans', async () => {
    const p1 = { _id: oid(1), shop: oid(101), name: 'Tata Tea Gold', unit: '250g', description: 'Assam leaf tea', stock: 20, isAvailable: true };
    const p2 = { _id: oid(2), shop: oid(101), name: 'Amul Butter', unit: '100g', description: 'Pasteurized butter', stock: 15, isAvailable: true, catalogSource: 'merchant_catalog' };
    const o1 = { _id: oid(201), status: 'delivered', instructions: 'Leave at gate', items: [{ product: oid(1), name: 'Tata Tea Gold', unit: '250g' }] };

    const ProductModel = createOfflineCollectionModel([p1, p2], { label: 'Product' });
    const SlipModel = createOfflineCollectionModel([], { label: 'ShoppingSlip' });
    const OrderModel = createOfflineCollectionModel([o1], { label: 'Order' });

    const rep = await runHistoricalProvenanceVerification({
      ProductModel,
      SlipModel,
      OrderModel,
      collectionNames: ['products', 'shoppingslips', 'orders']
    });

    assert.strictEqual(rep.verificationStatus, STAGE_STATUS.COMPLETE);
    assert.strictEqual(OrderModel.telemetry.unboundedOrderScans, 0);
    assert.strictEqual(rep.collections.hasShoppingSlipsCollection, true);
    assert.strictEqual(rep.shoppingSlipSummary.totalShoppingSlips, 0);
    assert.strictEqual(rep.productProvenanceSummary.verifiedMerchantCatalog, 1);
    assert.strictEqual(rep.productProvenanceSummary.unmarkedNoSlipEvidenceCount, 1);
    assert.strictEqual(rep.productProvenanceSummary.insufficientHistoricalEvidenceCount, 0);
    assert(rep.migrationReadiness.provenanceLimitations.some((m) => m.includes('0 documents')));
    assert.strictEqual(rep.migrationReadiness.readyForMetadataBackfill, true);
  });

  await checkAsync('3. Missing ShoppingSlip collection marks incomplete without creating collections and blocks migration readiness', async () => {
    const p1 = { _id: oid(10), shop: oid(101), name: 'Basmati Rice', unit: '1kg', stock: 30, isAvailable: true };
    const ProductModel = createOfflineCollectionModel([p1], { label: 'Product' });
    const SlipModel = createOfflineCollectionModel([], { label: 'ShoppingSlip' });
    const OrderModel = createOfflineCollectionModel([], { label: 'Order' });

    const rep = await runHistoricalProvenanceVerification({
      ProductModel,
      SlipModel,
      OrderModel,
      collectionNames: ['products', 'orders', 'legacy_slips']
    });

    assert.strictEqual(rep.collections.hasShoppingSlipsCollection, false);
    assert.strictEqual(rep.collections.slipCollectionStatus, 'MISSING');
    assert.deepStrictEqual(rep.collections.potentialAlternateSlipCollections, ['legacy_slips']);
    assert.strictEqual(SlipModel.telemetry.findCalls.length, 0, 'Must not touch missing shoppingslips collection');
    assert.strictEqual(rep.productProvenanceSummary.insufficientHistoricalEvidenceCount, 1);
    assert.strictEqual(rep.productProvenanceSummary.unmarkedNoSlipEvidenceCount, 0);
    assert.strictEqual(rep.migrationReadiness.readyForMetadataBackfill, false);
    assert(rep.migrationReadiness.blockingReasons.includes('MISSING_SHOPPINGSLIPS_COLLECTION'));
  });

  await checkAsync('4. Existing slips with no converted orders flag unconverted quotedItem refs safely without auto-reclassifying', async () => {
    const p1 = { _id: oid(20), shop: oid(101), name: 'Manual Quote Herb', unit: '1 pack', stock: 999, isAvailable: true };
    const p2 = { _id: oid(21), shop: oid(101), name: 'Parle-G Biscuit', unit: '100g', description: 'Original biscuit', stock: 25, isAvailable: true };
    const s1 = { _id: oid(301), status: 'submitted', orderId: null, quotedItems: [] };
    const s2 = { _id: oid(302), status: 'quoted', orderId: null, quotedItems: [{ product: oid(20), name: 'Manual Quote Herb', unit: '1 pack' }] };
    const s3 = { _id: oid(303), status: 'rejected', orderId: null, quotedItems: [] };

    const rep = await runHistoricalProvenanceVerification({
      ProductModel: createOfflineCollectionModel([p1, p2]),
      SlipModel: createOfflineCollectionModel([s1, s2, s3]),
      OrderModel: createOfflineCollectionModel([]),
      collectionNames: ['products', 'shoppingslips', 'orders']
    });

    assert.strictEqual(rep.shoppingSlipSummary.totalShoppingSlips, 3);
    assert.strictEqual(rep.shoppingSlipSummary.byStatus.submitted, 1);
    assert.strictEqual(rep.shoppingSlipSummary.byStatus.quoted, 1);
    assert.strictEqual(rep.shoppingSlipSummary.byStatus.rejected, 1);
    assert.strictEqual(rep.shoppingSlipSummary.convertedCount, 0);
    assert.strictEqual(rep.shoppingSlipSummary.withMissingOrNullOrderIdCount, 3);
    assert.strictEqual(rep.productProvenanceSummary.ambiguousSkipped, 1);
    assert(rep.migrationReadiness.provenanceLimitations.some((m) => m.includes('without any converted orderId links')));
    assert.strictEqual(rep.migrationReadiness.readyForMetadataBackfill, false);
  });

  await checkAsync('5. Valid converted slip linkage detects heuristic candidates as REVIEW_REQUIRED without auto-overwriting legitimate merchant lookalikes', async () => {
    const pInternalMarked = { _id: oid(31), shop: oid(101), name: 'Slip Item A', catalogSource: 'shopping_slip_internal', stock: 999 };
    const pConfirmedLegacy = { _id: oid(32), shop: oid(101), name: 'Slip Item B', isInternalSlipGenerated: true, stock: 999 };
    const pHeuristicSlip = { _id: oid(33), shop: oid(101), name: 'Shopping Slip Order', unit: '1 slip', stock: 999 };
    const pMerchantLookalike = { _id: oid(34), shop: oid(101), name: 'Shopping Slip Order', unit: '1 slip', stock: 999, catalogSource: 'merchant_catalog' };
    const pReusedMerchant = { _id: oid(35), shop: oid(101), name: 'Fresh Milk 1L', unit: '1L', variants: [{ label: '1L' }], stock: 12 };

    const slipOrderId = oid(401);
    const regularOrderId = oid(402);
    const slip = { _id: oid(310), status: 'converted', orderId: slipOrderId, quotedItems: [{ product: oid(33), name: 'Shopping Slip Order', unit: '1 slip' }] };
    const slipOrder = { _id: slipOrderId, status: 'delivered', instructions: 'Shopping slip order', items: [{ product: oid(33) }, { product: oid(35) }] };
    const regOrder = { _id: regularOrderId, status: 'delivered', instructions: '', items: [{ product: oid(35) }] };

    const rep = await runHistoricalProvenanceVerification({
      ProductModel: createOfflineCollectionModel([pInternalMarked, pConfirmedLegacy, pHeuristicSlip, pMerchantLookalike, pReusedMerchant]),
      SlipModel: createOfflineCollectionModel([slip]),
      OrderModel: createOfflineCollectionModel([slipOrder, regOrder]),
      collectionNames: ['products', 'shoppingslips', 'orders']
    });

    assert.strictEqual(rep.shoppingSlipSummary.convertedCount, 1);
    assert.strictEqual(rep.shoppingSlipSummary.convertedWithValidOrderIdCount, 1);
    assert.strictEqual(rep.orderSummary.linkedOrdersFoundCount, 1);
    assert.strictEqual(rep.orderSummary.missingLinkedOrdersCount, 0);
    assert.strictEqual(rep.productProvenanceSummary.alreadyMarkedInternal, 1);
    assert.strictEqual(rep.productProvenanceSummary.verifiedMerchantCatalog, 1);
    assert.strictEqual(rep.productProvenanceSummary.confirmedInternalWithAuthoritativeEvidence, 1);
    assert.strictEqual(rep.productProvenanceSummary.reviewRequired, 1);
    assert.strictEqual(rep.productProvenanceSummary.reviewRequiredCandidates[0].id, String(oid(33)));
    assert.strictEqual(rep.productProvenanceSummary.reviewRequiredCandidates[0].classification, CLASSIFICATION_STATES.REVIEW_REQUIRED);
    assert.strictEqual(rep.productProvenanceSummary.ambiguousSkipped, 1);
    assert.strictEqual(rep.migrationReadiness.readyForMetadataBackfill, false);
    assert(rep.migrationReadiness.blockingReasons.includes('AUTHORITATIVE_INTERNAL_BACKFILL_PENDING'));
    assert(rep.migrationReadiness.blockingReasons.includes('PROVENANCE_MANUAL_REVIEW_REQUIRED'));
    assert.strictEqual(rep.migrationReadiness.conservativeMigrationPolicy.canSafelyExcludeUnresolvedCandidates, true);
  });

  await checkAsync('6. Missing linked order & converted slip with null orderId block readiness cleanly', async () => {
    const p1 = { _id: oid(41), shop: oid(101), name: 'Clean Mustard Oil', unit: '1L', description: 'Pure oil', stock: 10 };
    const missingOrderId = oid(501);
    const slipMissingOrder = { _id: oid(320), status: 'converted', orderId: missingOrderId, quotedItems: [] };
    const slipNullRef = { _id: oid(321), status: 'converted', orderId: null, quotedItems: [] };

    const rep = await runHistoricalProvenanceVerification({
      ProductModel: createOfflineCollectionModel([p1]),
      SlipModel: createOfflineCollectionModel([slipMissingOrder, slipNullRef]),
      OrderModel: createOfflineCollectionModel([]),
      collectionNames: ['products', 'shoppingslips', 'orders']
    });

    assert.strictEqual(rep.shoppingSlipSummary.convertedWithMissingOrderIdCount, 1);
    assert.strictEqual(rep.orderSummary.missingLinkedOrdersCount, 1);
    assert.strictEqual(rep.orderSummary.missingLinkedOrderIdsSample[0], String(missingOrderId));
    assert.strictEqual(rep.productProvenanceSummary.insufficientHistoricalEvidenceCount, 1);
    assert.strictEqual(rep.migrationReadiness.readyForMetadataBackfill, false);
    assert(rep.migrationReadiness.blockingReasons.includes('CONVERTED_SLIP_MISSING_ORDER_REF'));
    assert(rep.migrationReadiness.blockingReasons.includes('LINKED_ORDER_NOT_FOUND'));
  });

  await checkAsync('7. Historical schema mismatch & unlinked alternative Order slip signals are flagged cleanly', async () => {
    const pAlt = { _id: oid(51), shop: oid(101), name: 'Custom Bakery Item', unit: '1 box', stock: 10 };
    const legacySlip = {
      _id: oid(330),
      status: 'legacy_done',
      orderId: 'not_an_object_id',
      legacyOrderId: 'ORD-99',
      quotedItems: 'malformed_string'
    };
    const orphanAltOrder = {
      _id: oid(555),
      status: 'delivered',
      instructions: 'Shopping slip order. Note: deliver fast',
      slipId: 'SLIP-88',
      items: [{ product: oid(51), name: 'Custom Bakery Item' }],
      customerName: 'Secret Customer',
      phone: '9999999999'
    };

    const rep = await runHistoricalProvenanceVerification({
      ProductModel: createOfflineCollectionModel([pAlt]),
      SlipModel: createOfflineCollectionModel([legacySlip]),
      OrderModel: createOfflineCollectionModel([orphanAltOrder]),
      collectionNames: ['products', 'shoppingslips', 'orders']
    });

    assert.strictEqual(rep.historicalSchemaCompatibility.schemaMismatchDetected, true);
    assert.strictEqual(rep.historicalSchemaCompatibility.slipsWithUnexpectedStatusCount, 1);
    assert.strictEqual(rep.historicalSchemaCompatibility.slipsWithNonObjectIdOrderRefCount, 1);
    assert.strictEqual(rep.historicalSchemaCompatibility.slipsWithLegacyLinkFieldsCount, 1);
    assert.strictEqual(rep.historicalSchemaCompatibility.slipsWithNonArrayQuotedItemsCount, 1);
    assert.strictEqual(
      rep.orderSummary.alternativeOrderLinkageScan.unlinkedAltSlipOrderCount,
      1,
      `Expected unlinkedAltSlipOrderCount=1; got orderSummary=${JSON.stringify(rep.orderSummary)} scanCompleteness=${JSON.stringify(rep.scanCompleteness)}`
    );
    assert.strictEqual(rep.orderSummary.alternativeOrderLinkageScan.explicitSlipFieldCount, 1);
    assert.strictEqual(rep.orderSummary.alternativeOrderLinkageScan.instructionsSignalCount, 1);
    assert.strictEqual(rep.productProvenanceSummary.ambiguousSkipped, 1);
    assert(!JSON.stringify(rep).includes('Secret Customer'));
    assert(!JSON.stringify(rep).includes('9999999999'));
    assert(rep.migrationReadiness.blockingReasons.includes('HISTORICAL_SCHEMA_COMPATIBILITY_MISMATCH'));
    assert(rep.migrationReadiness.blockingReasons.includes('UNLINKED_ORDER_SLIP_SIGNAL'));
  });

  await checkAsync('8. Query timeout enforces PARTIAL_TIMEOUT, cleans up cursor, and blocks migration', async () => {
    const p1 = { _id: oid(61), shop: oid(101), name: 'Tea Pack', stock: 10 };
    const SlipModel = createOfflineCollectionModel([{ _id: oid(350), status: 'submitted', orderId: null }], {
      hangOnCursorNext: true
    });

    const keepAlive = setTimeout(() => {}, 1500);
    try {
      const rep = await runHistoricalProvenanceVerification({
        ProductModel: createOfflineCollectionModel([p1]),
        SlipModel,
        OrderModel: createOfflineCollectionModel([]),
        collectionNames: ['products', 'shoppingslips', 'orders'],
        budgets: { OVERALL_DEADLINE_MS: 120, STAGE_DEADLINE_MS: 120, QUERY_MAX_TIME_MS: 120 }
      });

      assert.strictEqual(rep.verificationStatus, STAGE_STATUS.PARTIAL_TIMEOUT);
      assert.strictEqual(rep.scanCompleteness.isComplete, false);
      assert.strictEqual(rep.scanCompleteness.timedOut, true);
      assert.strictEqual(SlipModel.telemetry.cursorsOpened, 1);
      assert.strictEqual(SlipModel.telemetry.cursorsClosed, 1, 'Cursor must close cleanly on abort');
      assert.strictEqual(rep.migrationReadiness.readyForMetadataBackfill, false);
      assert.strictEqual(rep.migrationReadiness.conservativeMigrationPolicy.canSafelyExcludeUnresolvedCandidates, false);
    } finally {
      clearTimeout(keepAlive);
    }
  });

  check('9. Real unconnected Mongoose models enforce ReadOnlyGuard & CLI rejects MONGODB_URI or missing approval', () => {
    const { createReadOnlyModelGuard, buildIsolatedReadOnlyModels } = require('./scripts/audit-catalog-search-readiness');
    const conn = createOfflineUnconnectedConnection();
    const models = buildIsolatedReadOnlyModels(conn);
    assert.throws(() => models.SlipModel.updateMany({}, { $set: { status: 'converted' } }), /ReadOnlyGuard/);
    assert.throws(() => models.OrderModel.deleteOne({}), /ReadOnlyGuard/);
    assert.throws(() => models.ProductModel.aggregate([{ $out: 'x' }]), /ReadOnlyGuard/);
    const wrapped = createReadOnlyModelGuard(models.ProductModel, 'Product');
    assert.throws(() => wrapped({}), /ReadOnlyGuard/);

    const err1 = validateProvenanceCliArgs({ allowReadOnlyConnect: false, useAuditEnv: true, confirmCluster: 'cluster0.hxkq0ai.mongodb.net', confirmDb: 'test' });
    assert(err1 && err1.includes('Connection blocked'));
    const err2 = validateProvenanceCliArgs({ legacyUseEnvUri: true });
    assert(err2 && err2.includes('MONGODB_URI'));

    const cliProc = spawnSync(process.execPath, [
      path.join(__dirname, 'scripts', 'verify-historical-provenance.js'),
      '--use-env-uri'
    ], { encoding: 'utf8' });
    assert.notStrictEqual(cliProc.status, 0);
    assert(cliProc.stderr.includes('MONGODB_URI'));
    assert.strictEqual(buildMissingCollectionSetReport(['products']).hasShoppingSlipsCollection, false);
  });

  console.log('\n========================================================================');
  console.log(` PHASE 3.3A PROVENANCE SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('========================================================================');
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
