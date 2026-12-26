'use strict';

/**
 * JesFi Phase 3.1 — Offline Catalog Search Readiness Audit Verification Suite
 *
 * Strictly OFFLINE:
 * - Blocks mongoose connections & external network calls via searchTestHarness.
 * - Verifies inventory counts, category/shop/town groupings, variant counts,
 *   malformed field detection, catalogSource provenance, searchMeta lifecycle,
 *   projected enrichment classification & storage growth estimation, 417-SKU scale
 *   realism, historical Shopping Slip 3-bucket separation, and zero PII / secret leaks.
 */

const assert = require('assert');
const path = require('path');
const { spawnSync } = require('child_process');
const mongoose = require('mongoose');
// Capture before searchTestHarness.installGlobalIsolationGuards() patches mongoose.createConnection;
// invoked strictly with zero URI arguments so no socket or DNS lookup ever occurs.
const createOfflineUnconnectedConnection = (() => {
  const orig = mongoose.createConnection.bind(mongoose);
  return () => {
    const conn = orig();
    assert.strictEqual(conn.readyState, 0);
    return conn;
  };
})();
const { createIsolatedSearchContext } = require('./fixtures/searchTestHarness');
const { TOWN_IDS, SHOP_IDS, buildStressCatalog } = require('./fixtures/syntheticSearchCatalog');
const {
  generateSearchMetadata,
  ENRICHMENT_VERSION,
  buildEnrichmentFingerprint
} = require('./src/search/enrichment/enrichmentService');
const { TAXONOMY_VERSION } = require('./src/search/taxonomy/taxonomyService');
const {
  STAGE_STATUS,
  READ_ONLY_PRODUCT_PROJECTION,
  validateAuditProjectionCompleteness,
  validateAggregatePipelineReadOnly,
  createReadOnlyModelGuard,
  inspectUriStructureSafely,
  verifyExpectedClusterIdentity,
  openVerifiedReadOnlyAuditConnection,
  buildIsolatedReadOnlyModels,
  detectMalformedProductFields,
  parseReadOnlyCliArgs,
  validateCliArgsCombination,
  runCatalogReadinessAudit
} = require('./scripts/audit-catalog-search-readiness');
const { classifyHistoricalProducts } = require('./scripts/audit-shopping-slip-products');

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

async function main() {
  console.log('========================================================================');
  console.log(' JESFI PHASE 3.1 — OFFLINE READ-ONLY CATALOG AUDIT VERIFICATION');
  console.log('========================================================================\n');

  check('1. Safe URI identity inspector parses db path cleanly without leaking secrets or failing on empty', () => {
    const u1 = inspectUriStructureSafely('mongodb+srv://user:superSecretPass@cluster0.xyz.mongodb.net/?retryWrites=true&w=majority');
    assert.strictEqual(u1.present, true);
    assert.strictEqual(u1.scheme, 'mongodb+srv');
    assert.strictEqual(u1.explicitDbInPath, null);
    assert.strictEqual(u1.resolvedDefaultDbName, 'test');
    assert(!JSON.stringify(u1).includes('superSecretPass') && !JSON.stringify(u1).includes('cluster0.xyz'));

    const u2 = inspectUriStructureSafely('mongodb+srv://user:pw@cluster0.xyz.mongodb.net/jesfi?retryWrites=true');
    assert.strictEqual(u2.explicitDbInPath, 'jesfi');
    assert.strictEqual(u2.resolvedDefaultDbName, 'jesfi');
    assert(!JSON.stringify(u2).includes('pw'));

    const u3 = inspectUriStructureSafely('');
    assert.strictEqual(u3.present, false);
  });

  await checkAsync('2. Audit utility accurately classifies 417-scale synthetic catalog including malformed, stale, protected & slip records', async () => {
    // 146 base + 271 stress fillers = 417 total synthetic products matching Atlas target document scale!
    const cat = buildStressCatalog(271);
    assert.strictEqual(cat.products.length, 417);

    // Inject representative metadata states & malformed records in-memory only
    const classifiableMerchants = cat.products.filter((p) => {
      if (p.catalogSource === 'shopping_slip_internal') return false;
      const g = generateSearchMetadata(p);
      return g && g.searchMeta && g.searchMeta.primaryTaxonomyId !== 'unclassified.unknown';
    });
    assert(classifiableMerchants.length >= 3, 'Expected >= 3 classifiable merchant SKUs in synthetic catalog');
    const pFresh = classifiableMerchants[0];
    const gen0 = generateSearchMetadata(pFresh);
    pFresh.searchMeta = { ...gen0.searchMeta };

    const pStale = classifiableMerchants[1];
    pStale.searchMeta = {
      taxonomyVersion: TAXONOMY_VERSION,
      enrichmentVersion: ENRICHMENT_VERSION,
      primaryTaxonomyId: 'grocery.dairy.milk',
      taxonomyIds: ['grocery.dairy.milk'],
      source: 'deterministic_enrichment',
      isStale: true,
      inputFingerprint: 'outdated-fp'
    };

    const pProtected = classifiableMerchants[2];
    pProtected.searchMeta = {
      taxonomyVersion: TAXONOMY_VERSION,
      enrichmentVersion: ENRICHMENT_VERSION,
      primaryTaxonomyId: 'grocery.dairy.milk',
      taxonomyIds: ['grocery.dairy.milk'],
      source: 'manual_review',
      isManuallyVerified: true,
      inputFingerprint: buildEnrichmentFingerprint(pProtected)
    };

    // Malformed SKU (empty category, negative price)
    const malformedId = new mongoose.Types.ObjectId();
    cat.products.push({
      _id: malformedId,
      shop: SHOP_IDS.KIRANA_MANGALDAI,
      town: TOWN_IDS.MANGALDAI,
      name: 'Malformed Test Item',
      category: '',
      price: -5,
      retailPrice: -5,
      wholesalePrice: 0,
      stock: 5,
      isAvailable: true
    });

    // Historical unmarked Shopping Slip heuristic review candidate vs ambiguous dual-referenced SKU
    const slipOnlyProdId = new mongoose.Types.ObjectId();
    const dualRefProdId = new mongoose.Types.ObjectId();
    const slipOrderId = new mongoose.Types.ObjectId();
    const regOrderId = new mongoose.Types.ObjectId();
    cat.products.push(
      {
        _id: slipOnlyProdId,
        shop: SHOP_IDS.KIRANA_MANGALDAI,
        town: TOWN_IDS.MANGALDAI,
        name: 'Shopping Slip Order',
        category: 'Grocery',
        description: '',
        unit: '1 slip',
        price: 250,
        retailPrice: 250,
        wholesalePrice: 200,
        stock: 999,
        isAvailable: false
      },
      {
        _id: dualRefProdId,
        shop: SHOP_IDS.KIRANA_MANGALDAI,
        town: TOWN_IDS.MANGALDAI,
        name: 'Shopping Slip Order',
        category: 'Grocery',
        description: '',
        unit: '1 slip',
        price: 250,
        retailPrice: 250,
        wholesalePrice: 200,
        stock: 999,
        isAvailable: true
      }
    );
    cat.slips = cat.slips || [];
  cat.orders = cat.orders || [];
  cat.slips.push({ _id: new mongoose.Types.ObjectId(), shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, customer: new mongoose.Types.ObjectId(), orderId: slipOrderId });
    cat.orders.push(
      { _id: slipOrderId, shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, customer: new mongoose.Types.ObjectId(), items: [{ product: slipOnlyProdId }, { product: dualRefProdId }] },
      { _id: regOrderId, shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, customer: new mongoose.Types.ObjectId(), items: [{ product: dualRefProdId }] }
    );

    const ctx = createIsolatedSearchContext(cat);
    const report = await runCatalogReadinessAudit({
      ProductModel: ctx.mocks.ProductMock,
      ShopModel: ctx.mocks.ShopMock,
      TownModel: ctx.mocks.TownMock,
      SlipModel: ctx.mocks.SlipMock,
      OrderModel: ctx.mocks.OrderMock,
      dbIdentity: { mode: 'synthetic_offline_test', target: 'offline_417_plus_3' }
    });

    assert.strictEqual(report.readOnly, true);
    assert.strictEqual(report.inventory.totalProducts, 420);
    assert.strictEqual(report.persistedSearchMetaSummary.CURRENT, 1);
    assert.strictEqual(report.persistedSearchMetaSummary.STALE, 1);
    assert.strictEqual(report.persistedSearchMetaSummary.PROTECTED, 1);
    const totalPersisted = Object.values(report.persistedSearchMetaSummary).reduce((a, b) => a + b, 0);
    assert.strictEqual(totalPersisted, 420);
    assert(report.dataQuality.issueCounts.MISSING_CATEGORY >= 1);
    assert(report.dataQuality.issueCounts.MISSING_OR_INVALID_PRICE >= 1);
    assert(report.projectedEnrichmentCoverage.automaticallyClassifiable > 100);
    assert(report.storageEstimate.estimatedAddedSearchMetaBytesAvg > 150);
    assert(report.storageEstimate.estimatedTotalCatalogGrowthKB > 50);
    assert.strictEqual(
      report.storageEstimate.productsIncludedInEstimate + report.storageEstimate.productsExcludedFromEstimate,
      420
    );

    // Historical Shopping Slip safety: review-required separated cleanly from ambiguous & never promoted to confirmed
    assert(report.historicalSlipAudit.reviewRequiredCandidates.some((r) => r.id === String(slipOnlyProdId)));
    assert(!report.historicalSlipAudit.authoritativeInternalIds.includes(String(slipOnlyProdId)));
    assert(report.historicalSlipAudit.ambiguousSkippedCandidates.some((a) => a.id === String(dualRefProdId)));
    assert.strictEqual(report.stages.productScan.status, STAGE_STATUS.COMPLETE);
    assert.strictEqual(report.stages.parentScope.status, STAGE_STATUS.COMPLETE);
    assert.strictEqual(report.stages.historicalSlipAudit.status, STAGE_STATUS.COMPLETE);
    assert.strictEqual(report.migrationReadiness.readyForMetadataBackfill, true);

    // Cursor closed cleanly, zero writes
    assert.strictEqual(ctx.telemetry.activeOpenCursors, 0);

    // Recursive privacy guard: ZERO wholesalePrice, costPrice, phone, email, or mongodb+srv strings
    const serialized = JSON.stringify(report);
    assert(!serialized.includes('wholesalePrice'));
    assert(!serialized.includes('costPrice'));
    assert(!serialized.includes('mongodb+srv'));
    assert.strictEqual(report.auditStatus, 'COMPLETE');
    assert.strictEqual(report.completeness.isComplete, true);
  });

  check('3. detectMalformedProductFields identifies invalid variant & price edge cases cleanly', () => {
    const issues = detectMalformedProductFields({
      name: '',
      category: 'Grocery',
      shop: 'bad-id',
      town: TOWN_IDS.MANGALDAI,
      price: 50,
      stock: -1,
      variants: [{ label: '', price: 10 }]
    });
    assert(issues.includes('MISSING_NAME'));
    assert(issues.includes('MISSING_OR_INVALID_SHOP'));
    assert(issues.includes('MISSING_OR_INVALID_STOCK'));
    assert(issues.includes('MALFORMED_VARIANT'));
  });

  await checkAsync('4. Cluster, DB & collection identity verification rejects mismatches and closes connections', async () => {
    assert.strictEqual(
      verifyExpectedClusterIdentity('mongodb+srv://ro:pw@cluster0.abc12.mongodb.net/test', 'cluster0').matched,
      true
    );
    assert.strictEqual(
      verifyExpectedClusterIdentity('mongodb+srv://ro:pw@cluster1.abc12.mongodb.net/test', 'cluster0').matched,
      false
    );

    // Incorrect cluster rejected BEFORE connecting
    let connectCalled = false;
    await assert.rejects(
      () => openVerifiedReadOnlyAuditConnection({
        auditUri: 'mongodb+srv://ro:secretPw@cluster1.abc12.mongodb.net/test',
        confirmCluster: 'cluster0',
        confirmDb: 'test',
        createConnectionFn: () => { connectCalled = true; }
      }),
      /Cluster identity mismatch/
    );
    assert.strictEqual(connectCalled, false);

    // Incorrect DB path rejected BEFORE connecting
    await assert.rejects(
      () => openVerifiedReadOnlyAuditConnection({
        auditUri: 'mongodb+srv://ro:secretPw@cluster0.abc12.mongodb.net/staging',
        confirmCluster: 'cluster0',
        confirmDb: 'test',
        createConnectionFn: () => { connectCalled = true; }
      }),
      /does not match --confirm-db='test'/
    );
    assert.strictEqual(connectCalled, false);

    // Connected DB mismatch & missing collection both close the opened connection cleanly
    let closedCount = 0;
    await assert.rejects(
      () => openVerifiedReadOnlyAuditConnection({
        auditUri: 'mongodb+srv://ro:secretPw@cluster0.abc12.mongodb.net/?retryWrites=true',
        confirmCluster: 'cluster0',
        confirmDb: 'test',
        createConnectionFn: (_uri, opts) => {
          assert.strictEqual(opts.autoIndex, false);
          assert.strictEqual(opts.autoCreate, false);
          assert.strictEqual(opts.bufferCommands, false);
          return {
            name: 'wrong_db',
            db: { listCollections: () => ({ toArray: async () => [{ name: 'products' }] }) },
            close: async () => { closedCount += 1; }
          };
        }
      }),
      /Connected DB 'wrong_db' does not match/
    );
    assert.strictEqual(closedCount, 1);

    await assert.rejects(
      () => openVerifiedReadOnlyAuditConnection({
        auditUri: 'mongodb+srv://ro:secretPw@cluster0.abc12.mongodb.net/test',
        confirmCluster: 'cluster0',
        confirmDb: 'test',
        confirmCollection: 'products',
        createConnectionFn: () => ({
          name: 'test',
          db: { listCollections: () => ({ toArray: async () => [{ name: 'shops' }] }) },
          close: async () => { closedCount += 1; }
        })
      }),
      /Expected collection 'products' missing/
    );
    assert.strictEqual(closedCount, 2);

    // Successful verification enforces autoIndex: false & autoCreate: false on isolated models
    let seenModelSchemas = [];
    const fakeConn = {
      name: 'test',
      db: { listCollections: () => ({ toArray: async () => [{ name: 'products' }, { name: 'shops' }, { name: 'towns' }] }) },
      model: (_name, schema, colName) => {
        seenModelSchemas.push({ colName, autoIndex: schema.options.autoIndex, autoCreate: schema.options.autoCreate });
        return { find: () => {} };
      },
      close: async () => { closedCount += 1; }
    };
    const opened = await openVerifiedReadOnlyAuditConnection({
      auditUri: 'mongodb+srv://ro:secretPw@cluster0.abc12.mongodb.net/test',
      confirmCluster: 'cluster0',
      confirmDb: 'test',
      createConnectionFn: () => fakeConn
    });
    assert.strictEqual(opened.dbIdentity.clusterIdentityVerified, true);
    assert.strictEqual(opened.dbIdentity.autoIndex, false);
    assert.strictEqual(opened.dbIdentity.autoCreate, false);
    assert(!JSON.stringify(opened.dbIdentity).includes('secretPw'));
    buildIsolatedReadOnlyModels(fakeConn);
    assert.strictEqual(seenModelSchemas.length, 5);
    assert(seenModelSchemas.every((m) => m.autoIndex === false && m.autoCreate === false));
    assert(seenModelSchemas.some((m) => m.colName === 'shoppingslips'));
  });

  check('5. CLI refuses missing explicit approval & NEVER falls back to production MONGODB_URI', () => {
    const scriptPath = path.resolve(__dirname, 'scripts/audit-catalog-search-readiness.js');
    // Missing explicit flags
    const resNoFlags = spawnSync(process.execPath, [scriptPath], {
      env: { ...process.env, MONGODB_URI: 'mongodb+srv://prod:prodpass@cluster0.abc12.mongodb.net/test' },
      encoding: 'utf8'
    });
    assert.strictEqual(resNoFlags.status, 2);
    assert(!resNoFlags.stdout.includes('prodpass') && !resNoFlags.stderr.includes('prodpass'));

    // Rejects legacy --use-env-uri even when MONGODB_URI is set
    const resLegacyFlag = spawnSync(process.execPath, [
      scriptPath,
      '--allow-read-only-connect',
      '--use-env-uri',
      '--confirm-cluster=cluster0',
      '--confirm-db=test'
    ], {
      env: { ...process.env, MONGODB_URI: 'mongodb+srv://prod:prodpass@cluster0.abc12.mongodb.net/test' },
      encoding: 'utf8'
    });
    assert.strictEqual(resLegacyFlag.status, 2);

    // Passing --use-audit-env WITHOUT JESFI_AUDIT_MONGODB_URI MUST NOT fall back to MONGODB_URI
    const cleanEnv = { ...process.env, MONGODB_URI: 'mongodb+srv://prod:prodpass@cluster0.abc12.mongodb.net/test' };
    delete cleanEnv.JESFI_AUDIT_MONGODB_URI;
    const resNoFallback = spawnSync(process.execPath, [
      scriptPath,
      '--allow-read-only-connect',
      '--use-audit-env',
      '--confirm-cluster=cluster0',
      '--confirm-db=test'
    ], {
      env: cleanEnv,
      encoding: 'utf8'
    });
    assert.strictEqual(resNoFallback.status, 2);
    assert(resNoFallback.stderr.includes('JESFI_AUDIT_MONGODB_URI'));
    assert(!resNoFallback.stderr.includes('prodpass'));
  });

  check('6. Read-only model & aggregate guards reject writes, DDL, $out/$merge, and incomplete projections', () => {
    const guarded = createReadOnlyModelGuard({
      find: () => 'ok-find',
      aggregate: (p) => p,
      updateMany: () => { throw new Error('Should never reach underlying write'); },
      createIndexes: () => { throw new Error('Should never reach underlying index create'); }
    }, 'Product');

    assert.strictEqual(guarded.find(), 'ok-find');
    for (const op of ['save', 'create', 'insertOne', 'updateOne', 'updateMany', 'deleteMany', 'bulkWrite', 'createIndexes', 'syncIndexes', 'createCollection', 'drop']) {
      assert.throws(() => guarded[op](), /Forbidden write\/DDL operation/);
    }
    assert.throws(() => validateAggregatePipelineReadOnly([{ $match: {} }, { $out: 'x' }]), /\$out/);
    assert.throws(() => validateAggregatePipelineReadOnly([{ $merge: { into: 'x' } }]), /\$merge/);
    assert.throws(() => guarded.aggregate([{ $lookup: { from: 'a', pipeline: [{ $out: 'bad' }], as: 'a' } }]), /\$out/);
    validateAggregatePipelineReadOnly([{ $match: { isAvailable: true } }, { $count: 'n' }]);

    validateAuditProjectionCompleteness(READ_ONLY_PRODUCT_PROJECTION);
    assert(READ_ONLY_PRODUCT_PROJECTION.includes('brand'));
    assert.throws(() => validateAuditProjectionCompleteness('_id name category'), /Missing required classification/);
    assert.throws(() => validateAuditProjectionCompleteness(`${READ_ONLY_PRODUCT_PROJECTION} wholesalePrice`), /Forbidden sensitive/);
  });

  await checkAsync('7. Partial audit reports accurately on scan truncation & deadline expiration with cursor cleanup', async () => {
    const cat = buildStressCatalog(271);
    const ctxTrunc = createIsolatedSearchContext(cat);
    const partialTrunc = await runCatalogReadinessAudit({
      ProductModel: ctxTrunc.mocks.ProductMock,
      ShopModel: ctxTrunc.mocks.ShopMock,
      TownModel: ctxTrunc.mocks.TownMock,
      SlipModel: ctxTrunc.mocks.SlipMock,
      OrderModel: ctxTrunc.mocks.OrderMock,
      budgets: { MAX_SCAN_DOCS: 50, BATCH_SIZE: 25 }
    });
    assert.strictEqual(partialTrunc.auditStatus, 'PARTIAL_TRUNCATED');
    assert.strictEqual(partialTrunc.stages.productScan.status, STAGE_STATUS.PARTIAL_TRUNCATED);
    assert.strictEqual(partialTrunc.completeness.isComplete, false);
    assert.strictEqual(partialTrunc.completeness.truncated, true);
    assert.strictEqual(partialTrunc.completeness.timedOut, false);
    assert.strictEqual(partialTrunc.completeness.scannedProducts, 50);
    assert.strictEqual(partialTrunc.inventory.totalProducts, 50);
    assert.strictEqual(partialTrunc.migrationReadiness.readyForMetadataBackfill, false);
    assert.strictEqual(ctxTrunc.telemetry.activeOpenCursors, 0);

    const ctxTimeout = createIsolatedSearchContext(cat);
    ctxTimeout.setSearchCursorHook({
      onCursorStep: ({ cursorIdx }) => {
        if (cursorIdx >= 2) {
          const waitUntil = Date.now() + 25;
          while (Date.now() < waitUntil) {
            // Deterministic synchronous elapsed delay inside mock cursor step
          }
        }
      }
    });
    const partialTimeout = await runCatalogReadinessAudit({
      ProductModel: ctxTimeout.mocks.ProductMock,
      ShopModel: ctxTimeout.mocks.ShopMock,
      TownModel: ctxTimeout.mocks.TownMock,
      SlipModel: ctxTimeout.mocks.SlipMock,
      OrderModel: ctxTimeout.mocks.OrderMock,
      budgets: {
        OVERALL_DEADLINE_MS: 5,
        STAGE_DEADLINE_MS: { productScan: 5, parentScope: 5000, historicalSlipAudit: 5000 },
        BATCH_SIZE: 10
      }
    });
    assert.strictEqual(partialTimeout.auditStatus, 'PARTIAL_TIMEOUT');
    assert.strictEqual(partialTimeout.stages.productScan.status, STAGE_STATUS.PARTIAL_TIMEOUT);
    assert.strictEqual(partialTimeout.completeness.isComplete, false);
    assert.strictEqual(partialTimeout.completeness.timedOut, true);
    assert.strictEqual(partialTimeout.completeness.timeoutStage, 'productScan');
    assert.strictEqual(ctxTimeout.telemetry.activeOpenCursors, 0);
  });

  await checkAsync('8. Real unconnected Mongoose models (Product, Shop, Town, ShoppingSlip, Order) compile & wrap safely with DDL disabled', async () => {
    assert.strictEqual(mongoose.connection.readyState, 0);
    const realConn = createOfflineUnconnectedConnection();
    try {
      const models = buildIsolatedReadOnlyModels(realConn);
      const expectedMappings = [
        ['ProductModel', 'AuditProduct', 'products', 'Product'],
        ['ShopModel', 'AuditShop', 'shops', 'Shop'],
        ['TownModel', 'AuditTown', 'towns', 'Town'],
        ['SlipModel', 'AuditShoppingSlip', 'shoppingslips', 'ShoppingSlip'],
        ['OrderModel', 'AuditOrder', 'orders', 'Order']
      ];

      for (const [key, internalName, expectedCol, label] of expectedMappings) {
        const guarded = models[key];
        assert.strictEqual(typeof guarded, 'function');
        assert.strictEqual(typeof guarded.find, 'function');
        assert.strictEqual(typeof guarded.findOne, 'function');
        assert.strictEqual(typeof guarded.countDocuments, 'function');
        assert.strictEqual(typeof guarded.estimatedDocumentCount, 'function');
        assert.strictEqual(typeof guarded.distinct, 'function');
        assert.strictEqual(typeof guarded.aggregate, 'function');
        assert.strictEqual(guarded.modelName, internalName);

        // Repeated guard wrapping stays idempotent and functional
        assert.strictEqual(createReadOnlyModelGuard(guarded, label), guarded);

        const rawModel = realConn.models[internalName];
        assert(rawModel, `Expected registered isolated model ${internalName}`);
        assert.strictEqual(rawModel.collection.name, expectedCol);
        assert.strictEqual(rawModel.schema.options.autoIndex, false);
        assert.strictEqual(rawModel.schema.options.autoCreate, false);
        assert.strictEqual(rawModel.schema.options.autoSearchIndex, false);
        assert.strictEqual(rawModel.schema.options.bufferCommands, false);
      }

      // Default global Mongoose connection remains completely untouched & closed
      assert.strictEqual(mongoose.connection.readyState, 0);
      assert.strictEqual(Object.keys(mongoose.models).includes('AuditProduct'), false);
    } finally {
      await realConn.close(true).catch(() => {});
    }
  });

  await checkAsync('9. Real Mongoose guarded models support audit read chains, projection, sorting, batching, deadlines, lean & cursors offline', async () => {
    const realConn = createOfflineUnconnectedConnection();
    try {
      const { ProductModel, ShopModel, SlipModel } = buildIsolatedReadOnlyModels(realConn);
      const q = ProductModel.find({})
        .sort({ _id: 1 })
        .select(READ_ONLY_PRODUCT_PROJECTION)
        .batchSize(100)
        .maxTimeMS(8000)
        .lean();

      assert.strictEqual(q.op, 'find');
      const opts = q.getOptions();
      assert.strictEqual(opts.batchSize, 100);
      assert.strictEqual(opts.maxTimeMS, 8000);
      assert.deepStrictEqual(opts.sort, { _id: 1 });
      const selected = q._fields;
      assert.strictEqual(selected.brand, 1);
      assert.strictEqual(selected.searchMeta, 1);
      assert.strictEqual(selected.wholesalePrice, undefined);
      assert.strictEqual(selected.costPrice, undefined);

      const cursor = q.cursor({ batchSize: 100 });
      assert.strictEqual(typeof cursor.next, 'function');
      assert.strictEqual(typeof cursor.close, 'function');
      await cursor.close().catch(() => {});

      const qOne = ShopModel.findOne({ isActive: true }).select('_id name').maxTimeMS(5000).lean();
      assert.strictEqual(qOne.op, 'findOne');

      const qCount = SlipModel.countDocuments({ orderId: { $ne: null } });
      assert.strictEqual(qCount.op, 'countDocuments');

      const qEst = ProductModel.estimatedDocumentCount();
      assert.strictEqual(qEst.op, 'estimatedDocumentCount');

      const qDist = ProductModel.distinct('category');
      assert.strictEqual(qDist.op, 'distinct');

      const agg = ProductModel.aggregate([{ $match: { isAvailable: true } }, { $count: 'total' }]);
      assert.strictEqual(agg.pipeline().length, 2);
    } finally {
      await realConn.close(true).catch(() => {});
    }
  });

  await checkAsync('10. Real Mongoose guarded models reject direct calls, writes, DDL & search index operations', async () => {
    const realConn = createOfflineUnconnectedConnection();
    try {
      const { ProductModel } = buildIsolatedReadOnlyModels(realConn);

      // Direct function invocation & constructor instantiation blocked
      assert.throws(() => ProductModel({ name: 'hack' }), /Direct invocation/);
      assert.throws(() => new ProductModel({ name: 'hack' }), /Instantiation/);

      const writeAndDdlMethods = [
        'save', 'create', 'insertOne', 'insertMany', '$__insertMany',
        'updateOne', 'updateMany', 'replaceOne',
        'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete',
        'findByIdAndUpdate', 'findByIdAndDelete',
        'deleteOne', 'deleteMany', 'bulkWrite', 'bulkSave', 'buildBulkWriteOperations',
        'createCollection', 'createIndexes', 'ensureIndexes', 'syncIndexes', 'cleanIndexes',
        'createSearchIndex', 'createSearchIndexes', 'updateSearchIndex', 'dropSearchIndex',
        'drop', 'dropCollection', 'renameCollection',
        'init', 'useConnection', 'startSession', 'watch'
      ];
      for (const method of writeAndDdlMethods) {
        assert.throws(
          () => ProductModel[method]({}),
          /Forbidden write\/DDL operation/,
          `Expected '${method}' to be rejected on real guarded Mongoose Model`
        );
      }
    } finally {
      await realConn.close(true).catch(() => {});
    }
  });

  await checkAsync('11. Indirect write-access escape paths via collection, db, prototype, query chains & aggregate mutations are blocked', async () => {
    const realConn = createOfflineUnconnectedConnection();
    try {
      const { ProductModel } = buildIsolatedReadOnlyModels(realConn);

      // Raw driver / schema / prototype escape properties
      for (const prop of ['collection', 'db', 'base', 'prototype', 'schema', 'mongooseCollection', 'clientEncryption', 'models']) {
        assert.throws(() => ProductModel[prop], /Indirect raw interface/);
      }

      // Mutable property traps on Model proxy
      assert.throws(() => { ProductModel.find = () => {}; }, /Mutation/);
      assert.throws(() => { delete ProductModel.find; }, /Deleting property/);
      assert.throws(() => Object.defineProperty(ProductModel, 'evil', { value: 1 }), /Defining property/);

      // Chained Query write methods, setters & raw model references
      const q = ProductModel.find({}).sort({ _id: 1 }).lean();
      for (const qMethod of [
        'updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'replaceOne',
        'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete',
        'findByIdAndUpdate', 'findByIdAndDelete',
        'setUpdate', 'setOptions', 'writeConcern', 'w', 'j', 'merge'
      ]) {
        assert.throws(() => q[qMethod]({}), /Forbidden query write operation|Unapproved query operation/);
      }
      for (const qProp of ['model', 'mongooseCollection', 'collection', '_collection', 'schema']) {
        assert.throws(() => q[qProp], /Indirect raw query interface/);
      }
      assert.throws(() => { q.op = 'deleteMany'; }, /Mutation/);
      assert.strictEqual(typeof q.clone().sort({ _id: -1 }).updateMany, 'function');
      assert.throws(() => q.clone().sort({ _id: -1 }).updateMany({}, {}), /Forbidden query write operation/);

      // Aggregate escape paths & post-creation pipeline mutation protection
      const initialPipeline = [{ $match: { isAvailable: true } }];
      const agg = ProductModel.aggregate(initialPipeline);
      initialPipeline.push({ $out: 'mutated_after_call' });
      assert.strictEqual(agg.pipeline().length, 1);

      assert.throws(() => agg.out('evil_out'), /Forbidden aggregation write stage/);
      assert.throws(() => agg.model, /Indirect raw model access/);
      assert.throws(() => agg.append({ $out: 'evil_append' }), /\$out/);
      assert.throws(() => agg.append({ $merge: { into: 'evil_merge' } }), /\$merge/);
      assert.throws(() => agg.pipeline([{ $out: 'evil_replace' }]), /Mutating aggregate\.pipeline/);
      assert.throws(() => {
        'use strict';
        agg.pipeline().push({ $out: 'evil_push' });
      }, TypeError);
    } finally {
      await realConn.close(true).catch(() => {});
    }
  });

  check('12. Invalid targets (null, undefined, primitives, empty objects, arbitrary functions) are rejected cleanly', () => {
    const invalidTargets = [
      null,
      undefined,
      'Product',
      42,
      true,
      [],
      {},
      { name: 'notAModel', findOne: () => {} },
      () => {},
      function ArbitraryFunction() {},
      class NonModelClass {}
    ];
    for (const bad of invalidTargets) {
      assert.throws(() => createReadOnlyModelGuard(bad, 'InvalidTest'), /Invalid model target/);
    }
  });

  await checkAsync('13. Single classification invocation per product across coverage, diagnostics & storage', async () => {
    const cat = buildStressCatalog(20);
    const ctx = createIsolatedSearchContext(cat);
    let invocations = 0;
    const spyClassify = (doc) => {
      invocations += 1;
      return generateSearchMetadata(doc);
    };
    const report = await runCatalogReadinessAudit({
      ProductModel: ctx.mocks.ProductMock,
      ShopModel: ctx.mocks.ShopMock,
      TownModel: ctx.mocks.TownMock,
      SlipModel: ctx.mocks.SlipMock,
      OrderModel: ctx.mocks.OrderMock,
      classifyProductFn: spyClassify,
      options: { includeClassificationGaps: true, classificationGapLimit: 100 }
    });
    assert.strictEqual(invocations, cat.products.length);
    assert.strictEqual(report.inventory.totalProducts, cat.products.length);
    assert(report.classificationDiagnostics !== null);
  });

  await checkAsync('14. Controlled clock, clamped maxTimeMS, slow-query abort cleanup & completed stage preservation', async () => {
    const cat = buildStressCatalog(10);
    const observedMaxTimes = [];
    let closedAfterSlowAbort = 0;
    let fakeNow = 1000;
    const fakeClock = () => fakeNow;

    const makeMockModel = (rows, delayMs = 0, advanceClockPerNext = 0) => ({
      find(filter, _proj, opts) {
        let maxTimeVal = null;
        const chain = {
          sort() { return chain; },
          select() { return chain; },
          batchSize() { return chain; },
          maxTimeMS(ms) { maxTimeVal = ms; observedMaxTimes.push(ms); return chain; },
          lean() { return chain; },
          cursor() {
            let idx = 0;
            let closed = false;
            return {
              async next() {
                if (closed || opts?.signal?.aborted) throw Object.assign(new Error('Query aborted'), { name: 'AbortError' });
                if (delayMs > 0) {
                  await new Promise((r) => setTimeout(r, delayMs));
                  if (closed || opts?.signal?.aborted) throw Object.assign(new Error('Query aborted after wait'), { name: 'AbortError' });
                }
                if (advanceClockPerNext > 0) fakeNow += advanceClockPerNext;
                if (idx >= rows.length) return null;
                return rows[idx++];
              },
              async close() {
                if (!closed) {
                  closed = true;
                  if (delayMs > 0) closedAfterSlowAbort += 1;
                }
              }
            };
          }
        };
        return chain;
      }
    });

    // Advance controlled clock during parentScope -> historicalSlipAudit maxTimeMS clamped tightly & never exceeds remaining budget;
    // then simulate slow Slip query exceeding remaining stage budget to verify timer abort + preservation of completed productScan/parentScope
    const report = await runCatalogReadinessAudit({
      ProductModel: makeMockModel(cat.products.slice(0, 5), 0, 5),
      ShopModel: makeMockModel(cat.shops.slice(0, 2), 0, 10),
      TownModel: makeMockModel(cat.towns.slice(0, 1), 0, 10),
      SlipModel: makeMockModel([{ _id: new mongoose.Types.ObjectId(), orderId: new mongoose.Types.ObjectId() }], 60, 0),
      OrderModel: makeMockModel([], 0, 0),
      nowFn: fakeClock,
      budgets: {
        QUERY_MAX_TIME_MS: 8000,
        OVERALL_DEADLINE_MS: 500,
        STAGE_DEADLINE_MS: {
          productScan: 400,
          parentScope: 300,
          classificationDiagnostics: 200,
          historicalSlipAudit: 18
        }
      }
    });

    // Every maxTimeMS passed MUST be strictly <= stage/overall remaining budget (never clamped UP to 1000ms!)
    assert(observedMaxTimes.length >= 4);
    assert(observedMaxTimes.every((ms) => ms > 0 && ms <= 500));
    assert(observedMaxTimes.some((ms) => ms <= 18), `Expected <= 18ms clamped budget, saw ${JSON.stringify(observedMaxTimes)}`);
    assert.strictEqual(report.stages.productScan.status, STAGE_STATUS.COMPLETE);
    assert.strictEqual(report.stages.parentScope.status, STAGE_STATUS.COMPLETE);
    assert.strictEqual(report.stages.historicalSlipAudit.status, STAGE_STATUS.PARTIAL_TIMEOUT);
    assert.strictEqual(report.auditStatus, STAGE_STATUS.PARTIAL_TIMEOUT);
    assert.strictEqual(report.completeness.timeoutStage, 'historicalSlipAudit');
    assert.strictEqual(report.inventory.totalProducts, 5);
    assert.strictEqual(report.migrationReadiness.readyForMetadataBackfill, false);
    assert(closedAfterSlowAbort >= 1);
  });

  await checkAsync('15. Zero unbounded Order.find({}) scan & semantic equivalence with classifyHistoricalProducts', async () => {
    const prodSlipOnly = new mongoose.Types.ObjectId();
    const prodDual = new mongoose.Types.ObjectId();
    const prodMerchant = new mongoose.Types.ObjectId();
    const prodInternal = new mongoose.Types.ObjectId();
    const prodNoOrderPlaceholder = new mongoose.Types.ObjectId();

    const products = [
      { _id: prodSlipOnly, shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, name: 'Shopping Slip Order', category: 'Grocery', unit: '1 slip', price: 100, retailPrice: 100, stock: 999, isAvailable: false },
      { _id: prodDual, shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, name: 'Shopping Slip Order', category: 'Grocery', unit: '1 slip', price: 120, retailPrice: 120, stock: 999, isAvailable: true },
      { _id: prodMerchant, shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, name: 'Amul Taaza Milk 1L', category: 'Grocery', unit: '1 L', price: 70, retailPrice: 70, stock: 12, isAvailable: true },
      { _id: prodInternal, shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, name: 'Slip Item', category: 'Grocery', unit: '1 slip', price: 90, retailPrice: 90, stock: 999, isAvailable: false, catalogSource: 'shopping_slip_internal' },
      { _id: prodNoOrderPlaceholder, shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, name: 'Shopping Slip Order', category: 'Grocery', unit: '1 slip', price: 80, retailPrice: 80, stock: 999, isAvailable: false }
    ];
    const slipOrderId = new mongoose.Types.ObjectId();
    const regOrderId = new mongoose.Types.ObjectId();
    const unrelatedRegOrderId = new mongoose.Types.ObjectId();
    const slips = [{ _id: new mongoose.Types.ObjectId(), orderId: slipOrderId }];
    const orders = [
      { _id: slipOrderId, items: [{ product: prodSlipOnly }, { product: prodDual }] },
      { _id: regOrderId, items: [{ product: prodDual }] },
      { _id: unrelatedRegOrderId, items: [{ product: prodMerchant }] }
    ];

    const orderFiltersSeen = [];
    const ctx = createIsolatedSearchContext({
      towns: [{ _id: TOWN_IDS.MANGALDAI, name: 'Mangaldai', isActive: true }],
      shops: [{ _id: SHOP_IDS.KIRANA_MANGALDAI, name: 'Kirana', town: TOWN_IDS.MANGALDAI, isActive: true, isAcceptingOrders: true, category: 'Grocery' }],
      products,
      slips,
      orders
    });
    const rawOrderMock = ctx.mocks.OrderMock;
    const spyingOrderMock = {
      find(filter, proj, opts) {
        orderFiltersSeen.push(filter);
        return rawOrderMock.find(filter, proj, opts);
      }
    };

    const report = await runCatalogReadinessAudit({
      ProductModel: ctx.mocks.ProductMock,
      ShopModel: ctx.mocks.ShopMock,
      TownModel: ctx.mocks.TownMock,
      SlipModel: ctx.mocks.SlipMock,
      OrderModel: spyingOrderMock
    });

    // Zero empty/unbounded Order.find({}) queries allowed!
    assert(orderFiltersSeen.length >= 1);
    assert(orderFiltersSeen.every((f) => f && Object.keys(f).length > 0 && ('_id' in f || 'items.product' in f)));

    // Exact semantic equivalence with classifyHistoricalProducts
    const directBaseline = classifyHistoricalProducts({ products, slips, orders });
    assert.deepStrictEqual(report.historicalSlipAudit.counts, directBaseline.counts);
    assert.strictEqual(report.historicalSlipAudit.reviewRequiredCandidates.length, directBaseline.reviewRequiredRecords.length);
    assert.strictEqual(report.historicalSlipAudit.ambiguousSkippedCandidates.length, directBaseline.ambiguousRecords.length);
  });

  await checkAsync('16. Incomplete slip & incomplete overlap evidence stay unresolved and block migration readiness', async () => {
    const prodSlipOnly = new mongoose.Types.ObjectId();
    const slipOrder1 = new mongoose.Types.ObjectId();
    const slipOrder2 = new mongoose.Types.ObjectId();
    const products = [
      { _id: prodSlipOnly, shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, name: 'Shopping Slip Order', category: 'Grocery', unit: '1 slip', price: 100, retailPrice: 100, stock: 999, isAvailable: false }
    ];
    const slips = [
      { _id: new mongoose.Types.ObjectId(), orderId: slipOrder1 },
      { _id: new mongoose.Types.ObjectId(), orderId: slipOrder2 }
    ];
    const orders = [
      { _id: slipOrder1, items: [{ product: prodSlipOnly }] },
      { _id: slipOrder2, items: [{ product: prodSlipOnly }] }
    ];
    const ctx = createIsolatedSearchContext({
      towns: [{ _id: TOWN_IDS.MANGALDAI, name: 'Mangaldai', isActive: true }],
      shops: [{ _id: SHOP_IDS.KIRANA_MANGALDAI, name: 'Kirana', town: TOWN_IDS.MANGALDAI, isActive: true, isAcceptingOrders: true, category: 'Grocery' }],
      products,
      slips,
      orders
    });

    // A. Incomplete slip scan (MAX_SLIPS_SCANNED = 1 < 2 slips)
    const incSlipReport = await runCatalogReadinessAudit({
      ProductModel: ctx.mocks.ProductMock,
      ShopModel: ctx.mocks.ShopMock,
      TownModel: ctx.mocks.TownMock,
      SlipModel: ctx.mocks.SlipMock,
      OrderModel: ctx.mocks.OrderMock,
      budgets: { HISTORICAL_LIMITS: { MAX_SLIPS_SCANNED: 1 } }
    });
    assert.strictEqual(incSlipReport.stages.productScan.status, STAGE_STATUS.COMPLETE);
    assert.strictEqual(incSlipReport.stages.historicalSlipAudit.status, STAGE_STATUS.PARTIAL_TRUNCATED);
    assert.strictEqual(incSlipReport.stages.historicalSlipAudit.sufficientForDownstream, false);
    assert.strictEqual(incSlipReport.historicalSlipAudit.authoritativeInternalIds.length, 0);
    assert.strictEqual(incSlipReport.historicalSlipAudit.unresolvedDueToIncompleteEvidence.length, 1);
    assert.strictEqual(incSlipReport.migrationReadiness.readyForMetadataBackfill, false);

    // B. Incomplete regular-order overlap check (MAX_REGULAR_OVERLAP_SUSPECTS = 0 < 1 suspect)
    const incOverlapReport = await runCatalogReadinessAudit({
      ProductModel: ctx.mocks.ProductMock,
      ShopModel: ctx.mocks.ShopMock,
      TownModel: ctx.mocks.TownMock,
      SlipModel: ctx.mocks.SlipMock,
      OrderModel: ctx.mocks.OrderMock,
      budgets: { HISTORICAL_LIMITS: { MAX_REGULAR_OVERLAP_SUSPECTS: 0 } }
    });
    assert.strictEqual(incOverlapReport.stages.historicalSlipAudit.status, STAGE_STATUS.PARTIAL_TRUNCATED);
    assert.strictEqual(incOverlapReport.stages.historicalSlipAudit.sufficientForDownstream, false);
    assert.strictEqual(incOverlapReport.historicalSlipAudit.reviewRequiredCandidates.length, 0);
    assert.strictEqual(incOverlapReport.historicalSlipAudit.unresolvedDueToIncompleteEvidence.length, 1);
    assert.strictEqual(incOverlapReport.migrationReadiness.readyForMetadataBackfill, false);
  });

  await checkAsync('17. Variant-aware sellability, active parent-scope distinction & persisted vs projected metadata reconciliation', async () => {
    const activeTown = new mongoose.Types.ObjectId();
    const activeOpenShop = new mongoose.Types.ObjectId();
    const closedShop = new mongoose.Types.ObjectId();
    const inactiveShop = new mongoose.Types.ObjectId();
    const products = [
      // Sellable with positive variant stock & open shop
      { _id: new mongoose.Types.ObjectId(), shop: activeOpenShop, town: activeTown, name: 'Amul Taaza Milk', category: 'Grocery', unit: '1 L', price: 70, retailPrice: 70, stock: 10, isAvailable: true, variants: [{ label: '1 L', price: 70, stock: 5 }] },
      // Doc stock=10 BUT all variant stocks=0 -> doc-level available, NOT variant-aware sellable!
      { _id: new mongoose.Types.ObjectId(), shop: activeOpenShop, town: activeTown, name: 'Zero Variant Stock Item', category: 'Grocery', unit: '1 L', price: 70, retailPrice: 70, stock: 10, isAvailable: true, variants: [{ label: '1 L', price: 70, stock: 0 }] },
      // Variant-aware sellable in closed shop (isAcceptingOrders: false) -> browsing eligible, NOT checkout eligible!
      { _id: new mongoose.Types.ObjectId(), shop: closedShop, town: activeTown, name: 'Cream', category: 'Food', unit: '100 ml', price: 45, retailPrice: 45, stock: 5, isAvailable: true },
      // Variant-aware sellable in inactive shop -> excluded from active parent browsing & checkout
      { _id: new mongoose.Types.ObjectId(), shop: inactiveShop, town: activeTown, name: 'Oil', category: 'Grocery', unit: '500 ml', price: 90, retailPrice: 90, stock: 5, isAvailable: true }
    ];
    const ctx = createIsolatedSearchContext({
      towns: [{ _id: activeTown, name: 'TestTown', isActive: true }],
      shops: [
        { _id: activeOpenShop, name: 'OpenShop', town: activeTown, isActive: true, isAcceptingOrders: true, category: 'Grocery' },
        { _id: closedShop, name: 'ClosedShop', town: activeTown, isActive: true, isAcceptingOrders: false, category: 'Food' },
        { _id: inactiveShop, name: 'InactiveShop', town: activeTown, isActive: false, isAcceptingOrders: true, category: 'Grocery' }
      ],
      products,
      slips: [],
      orders: []
    });

    const report = await runCatalogReadinessAudit({
      ProductModel: ctx.mocks.ProductMock,
      ShopModel: ctx.mocks.ShopMock,
      TownModel: ctx.mocks.TownMock,
      SlipModel: ctx.mocks.SlipMock,
      OrderModel: ctx.mocks.OrderMock
    });

    assert.strictEqual(report.inventory.totalProducts, 4);
    assert.strictEqual(report.inventory.docLevelAvailableAndInStockProducts, 4);
    assert.strictEqual(report.inventory.variantAwareSellableProducts, 3);
    assert.strictEqual(report.inventory.activeParentScopeSellableProducts, 1);
    assert.strictEqual(report.parentScopeSummary.browsingEligibleProducts, 2);
    assert.strictEqual(report.parentScopeSummary.checkoutEligibleProducts, 1);
    assert.strictEqual(report.parentScopeSummary.temporarilyClosedShops, 1);
    assert.strictEqual(report.parentScopeSummary.inactiveShops, 1);

    // Persisted vs Projected reconciliation: Cream & Oil are MISSING in persistedSearchMetaSummary, AMBIGUOUS only in projectedEnrichmentCoverage!
    assert.strictEqual(report.persistedSearchMetaSummary.MISSING, 4);
    assert.strictEqual(report.projectedEnrichmentCoverage.ambiguousCount, 2);
    assert.strictEqual(report.storageEstimate.productsIncludedInEstimate, 2);
    assert.strictEqual(report.storageEstimate.productsExcludedFromEstimate, 2);
    assert.strictEqual(report.storageEstimate.exclusionReasons.ambiguousNoMeta, 2);
  });

  await checkAsync('18. Sanitized classification-gap diagnostics preserve small categories & redact private/PII fields', async () => {
    const products = [
      { _id: new mongoose.Types.ObjectId(), shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, name: 'House Platter +919876543210 test@example.com', category: 'Food', unit: '1 plate', price: 140, retailPrice: 140, wholesalePrice: 90, stock: 10, isAvailable: true },
      { _id: new mongoose.Types.ObjectId(), shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, name: 'Chef Signature Delight', category: 'Food', unit: '1 plate', price: 110, retailPrice: 110, wholesalePrice: 70, stock: 10, isAvailable: true },
      { _id: new mongoose.Types.ObjectId(), shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, name: 'Midnight Combo Box', category: 'Food', unit: '1 pc', price: 80, retailPrice: 80, wholesalePrice: 50, stock: 10, isAvailable: true },
      { _id: new mongoose.Types.ObjectId(), shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, name: 'Smart Gizmo ProX', category: 'Electronics', unit: '1 box', price: 999, retailPrice: 999, wholesalePrice: 700, stock: 5, isAvailable: true },
      { _id: new mongoose.Types.ObjectId(), shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, name: 'Pain Relief Spray', category: 'Pharmacy', unit: '100 g', price: 180, retailPrice: 180, wholesalePrice: 120, stock: 5, isAvailable: true },
      { _id: new mongoose.Types.ObjectId(), shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, name: 'Cream', category: 'Bakery', unit: '1 pack', price: 50, retailPrice: 50, wholesalePrice: 30, stock: 5, isAvailable: true }
    ];
    const ctx = createIsolatedSearchContext({
      towns: [{ _id: TOWN_IDS.MANGALDAI, name: 'Mangaldai', isActive: true }],
      shops: [{ _id: SHOP_IDS.KIRANA_MANGALDAI, name: 'Shop', town: TOWN_IDS.MANGALDAI, isActive: true, category: 'Food' }],
      products,
      slips: [],
      orders: []
    });

    const report = await runCatalogReadinessAudit({
      ProductModel: ctx.mocks.ProductMock,
      ShopModel: ctx.mocks.ShopMock,
      TownModel: ctx.mocks.TownMock,
      SlipModel: ctx.mocks.SlipMock,
      OrderModel: ctx.mocks.OrderMock,
      options: { includeClassificationGaps: true, classificationGapLimit: 4 }
    });

    const diag = report.classificationDiagnostics;
    assert.strictEqual(diag.totalEligibleDiagnosticProducts, 6);
    assert.strictEqual(diag.includedCount, 4);
    assert.strictEqual(diag.omittedCount, 2);
    assert.strictEqual(diag.truncatedByLimit, true);
    assert.strictEqual(diag.isSampleComplete, false);
    // Stratified sampling guarantees Bakery, Electronics, Food, and Pharmacy each get a slot!
    const sampledCats = new Set(diag.entries.map((e) => e.category));
    assert.deepStrictEqual(Array.from(sampledCats).sort(), ['Bakery', 'Electronics', 'Food', 'Pharmacy']);

    // Privacy check: zero pricing fields, zero phone numbers, zero emails
    const diagJson = JSON.stringify(diag);
    for (const forbiddenKey of ['wholesalePrice', 'costPrice', 'retailPrice', 'originalPrice', '"price"', '9876543210', 'test@example.com']) {
      assert(!diagJson.includes(forbiddenKey), `Forbidden diagnostic data leaked: ${forbiddenKey}`);
    }
    assert(diagJson.includes('[REDACTED_PHONE]'));
    assert(diagJson.includes('[REDACTED_EMAIL]'));
  });

  await checkAsync('19. CLI execution modes & flag conflict validation preserve safety invariants', async () => {
    const base = ['--allow-read-only-connect', '--use-audit-env', '--confirm-cluster=cluster0', '--confirm-db=test'];
    assert.strictEqual(validateCliArgsCombination(parseReadOnlyCliArgs(base)), null);
    assert.strictEqual(validateCliArgsCombination(parseReadOnlyCliArgs([...base, '--skip-historical-slip-audit'])), null);
    assert.strictEqual(validateCliArgsCombination(parseReadOnlyCliArgs([...base, '--historical-slip-only'])), null);
    assert.strictEqual(validateCliArgsCombination(parseReadOnlyCliArgs([...base, '--include-classification-gaps', '--classification-gap-limit=300'])), null);

    // Invalid combinations rejected
    assert.notStrictEqual(validateCliArgsCombination(parseReadOnlyCliArgs([...base, '--skip-historical-slip-audit', '--historical-slip-only'])), null);
    assert.notStrictEqual(validateCliArgsCombination(parseReadOnlyCliArgs([...base, '--verify-identity-only', '--include-classification-gaps'])), null);
    assert.notStrictEqual(validateCliArgsCombination(parseReadOnlyCliArgs([...base, '--historical-slip-only', '--include-classification-gaps'])), null);
    assert.notStrictEqual(validateCliArgsCombination(parseReadOnlyCliArgs([...base, '--classification-gap-limit=50'])), null);
    assert.notStrictEqual(validateCliArgsCombination(parseReadOnlyCliArgs([...base, '--include-classification-gaps', '--classification-gap-limit=0'])), null);

    // Verify --skip-historical-slip-audit blocks migration readiness in report
    const cat = buildStressCatalog(5);
    const ctx = createIsolatedSearchContext(cat);
    const skippedHistReport = await runCatalogReadinessAudit({
      ProductModel: ctx.mocks.ProductMock,
      ShopModel: ctx.mocks.ShopMock,
      TownModel: ctx.mocks.TownMock,
      SlipModel: ctx.mocks.SlipMock,
      OrderModel: ctx.mocks.OrderMock,
      options: { skipHistoricalSlipAudit: true }
    });
    assert.strictEqual(skippedHistReport.stages.historicalSlipAudit.status, STAGE_STATUS.SKIPPED);
    assert.strictEqual(skippedHistReport.migrationReadiness.readyForMetadataBackfill, false);
    assert(skippedHistReport.migrationReadiness.blockingReasons.includes('MANDATORY_HISTORICAL_PROVENANCE_SKIPPED'));
  });

  await checkAsync('20. Phase 3.2D multi-batch scan exceeds per-query QUERY_MAX_TIME_MS individually yet completes within stage deadline', async () => {
    const cat = buildStressCatalog(25);
    const sampleProducts = cat.products.slice(0, 25);
    let batchWaitCalls = 0;
    let fakeNow = 0;
    const fakeClock = () => fakeNow;
    let cursorsClosed = 0;

    // 25 products across 3 batches of 10 (each batch takes 22ms while QUERY_MAX_TIME_MS=40ms, total=66ms < stage=150ms!)
    // Previously, a cursor-lifetime 40ms timer killed this at batch 2!
    const multiBatchProductModel = {
      find(_f, _p, opts) {
        const chain = {
          sort() { return chain; },
          select() { return chain; },
          batchSize() { return chain; },
          maxTimeMS() { return chain; },
          lean() { return chain; },
          cursor({ batchSize }) {
            let idx = 0;
            let closed = false;
            return {
              async next() {
                if (closed || opts?.signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
                if (idx >= sampleProducts.length) return null;
                if (idx % (batchSize || 10) === 0) {
                  batchWaitCalls += 1;
                  fakeNow += 22;
                  await new Promise((r) => setTimeout(r, 22));
                }
                if (closed || opts?.signal?.aborted) throw Object.assign(new Error('Aborted after wait'), { name: 'AbortError' });
                return sampleProducts[idx++];
              },
              async close() {
                if (!closed) {
                  closed = true;
                  cursorsClosed += 1;
                }
              }
            };
          }
        };
        return chain;
      }
    };

    const fastModel = (rows) => ({
      find() {
        const c = {
          sort() { return c; },
          select() { return c; },
          batchSize() { return c; },
          maxTimeMS() { return c; },
          lean() { return c; },
          cursor() {
            let i = 0;
            return { async next() { return i < rows.length ? rows[i++] : null; }, async close() {} };
          }
        };
        return c;
      }
    });

    const report = await runCatalogReadinessAudit({
      ProductModel: multiBatchProductModel,
      ShopModel: fastModel(cat.shops),
      TownModel: fastModel(cat.towns),
      SlipModel: fastModel([]),
      OrderModel: fastModel([]),
      nowFn: fakeClock,
      budgets: {
        BATCH_SIZE: 10,
        QUERY_MAX_TIME_MS: 40,
        OVERALL_DEADLINE_MS: 500,
        STAGE_DEADLINE_MS: { productScan: 150, parentScope: 100, classificationDiagnostics: 50, historicalSlipAudit: 100 }
      }
    });

    assert.strictEqual(batchWaitCalls, 3);
    assert.strictEqual(report.auditStatus, STAGE_STATUS.COMPLETE);
    assert.strictEqual(report.stages.productScan.status, STAGE_STATUS.COMPLETE);
    assert.strictEqual(report.inventory.totalProducts, 25);
    assert.strictEqual(report.inventory.countScope, 'full_catalog');
    assert.strictEqual(report.inventory.isObservedPartialCount, false);
    assert.strictEqual(report.storageEstimate.isPartialEstimate, false);
    assert.strictEqual(report.diagnostics.timeoutSource, 'none');
    assert.strictEqual(report.diagnostics.errorCategory, 'none');
    assert.strictEqual(cursorsClosed, 1);
  });

  await checkAsync('21. Phase 3.2D distinguishes initial_find vs getMore_batch per-operation timeouts & cleans up cursors', async () => {
    const cat = buildStressCatalog(30);
    const makeSlowAtIndexModel = (rows, failAtIndex, delayMs) => {
      let closedCount = 0;
      const model = {
        find(_f, _p, opts) {
          const c = {
            sort() { return c; },
            select() { return c; },
            batchSize() { return c; },
            maxTimeMS() { return c; },
            lean() { return c; },
            cursor() {
              let idx = 0;
              let closed = false;
              return {
                async next() {
                  if (closed || opts?.signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
                  if (idx === failAtIndex) {
                    await new Promise((r) => setTimeout(r, delayMs));
                    if (closed || opts?.signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
                  }
                  if (idx >= rows.length) return null;
                  return rows[idx++];
                },
                async close() {
                  if (!closed) {
                    closed = true;
                    closedCount += 1;
                  }
                }
              };
            }
          };
          return c;
        },
        getClosedCount: () => closedCount
      };
      return model;
    };

    const fastEmpty = {
      find() {
        const c = {
          sort() { return c; }, select() { return c; }, batchSize() { return c; }, maxTimeMS() { return c; }, lean() { return c; },
          cursor() { return { async next() { return null; }, async close() {} }; }
        };
        return c;
      }
    };

    // A. Initial find timeout (0 docs scanned -> initial_find + historicalSlipAudit blocked with zeroScannedDoesNotImplyZeroLegacy!)
    const initSlow = makeSlowAtIndexModel(cat.products.slice(0, 20), 0, 80);
    const rInit = await runCatalogReadinessAudit({
      ProductModel: initSlow,
      ShopModel: fastEmpty,
      TownModel: fastEmpty,
      SlipModel: fastEmpty,
      OrderModel: fastEmpty,
      options: { includeClassificationGaps: true, classificationGapLimit: 300 },
      budgets: {
        BATCH_SIZE: 10,
        QUERY_MAX_TIME_MS: 20,
        OVERALL_DEADLINE_MS: 2000,
        STAGE_DEADLINE_MS: { productScan: 500, parentScope: 500, classificationDiagnostics: 200, historicalSlipAudit: 500 }
      }
    });
    assert.strictEqual(rInit.auditStatus, STAGE_STATUS.PARTIAL_TIMEOUT);
    assert.strictEqual(rInit.inventory.totalProducts, 0);
    assert.strictEqual(rInit.stages.productScan.timeoutSource, 'per_operation_timeout');
    assert.strictEqual(rInit.stages.productScan.operationPhase, 'initial_find');
    assert.strictEqual(rInit.stages.productScan.errorCategory, 'per_operation_timeout');
    assert.strictEqual(rInit.stages.historicalSlipAudit.status, STAGE_STATUS.BLOCKED_BY_DEPENDENCY);
    assert.strictEqual(rInit.stages.historicalSlipAudit.sufficientForDownstream, false);
    assert.strictEqual(rInit.stages.historicalSlipAudit.zeroScannedDoesNotImplyZeroLegacy, true);
    assert.strictEqual(rInit.historicalSlipAudit, null);
    assert.strictEqual(rInit.migrationReadiness.readyForMetadataBackfill, false);
    assert.strictEqual(initSlow.getClosedCount(), 1);

    // B. Subsequent getMore batch timeout after 10 docs -> getMore_batch + partial downstream semantics
    const batchSlow = makeSlowAtIndexModel(cat.products.slice(0, 20), 10, 80);
    const rBatch = await runCatalogReadinessAudit({
      ProductModel: batchSlow,
      ShopModel: fastEmpty,
      TownModel: fastEmpty,
      SlipModel: fastEmpty,
      OrderModel: fastEmpty,
      options: { includeClassificationGaps: true, classificationGapLimit: 300 },
      budgets: {
        BATCH_SIZE: 10,
        QUERY_MAX_TIME_MS: 25,
        OVERALL_DEADLINE_MS: 2000,
        STAGE_DEADLINE_MS: { productScan: 500, parentScope: 500, classificationDiagnostics: 200, historicalSlipAudit: 500 }
      }
    });
    assert.strictEqual(rBatch.auditStatus, STAGE_STATUS.PARTIAL_TIMEOUT);
    assert.strictEqual(rBatch.inventory.totalProducts, 10);
    assert.strictEqual(rBatch.inventory.isObservedPartialCount, true);
    assert.strictEqual(rBatch.inventory.countScope, 'observed_scanned_subset_only');
    assert.strictEqual(rBatch.storageEstimate.isPartialEstimate, true);
    assert.strictEqual(rBatch.storageEstimate.estimateScope, 'partial_scanned_subset_only');
    assert.strictEqual(rBatch.stages.productScan.timeoutSource, 'per_operation_timeout');
    assert.strictEqual(rBatch.stages.productScan.operationPhase, 'getMore_batch');
    assert.strictEqual(rBatch.stages.historicalSlipAudit.status, STAGE_STATUS.PARTIAL_TRUNCATED);
    assert.strictEqual(rBatch.stages.historicalSlipAudit.sufficientForDownstream, false);
    assert.strictEqual(rBatch.historicalSlipAudit.isPartialScope, true);
    assert.strictEqual(rBatch.classificationDiagnostics.incompleteSourceData, true);
    assert.strictEqual(rBatch.classificationDiagnostics.truncatedBySampleLimit, false);
    assert.strictEqual(rBatch.classificationDiagnostics.isSampleComplete, false);
    assert.strictEqual(rBatch.migrationReadiness.readyForMetadataBackfill, false);
    assert.strictEqual(batchSlow.getClosedCount(), 1);
  });

  await checkAsync('22. Phase 3.2D network interruption after partial scan separates FAILED network error from timeouts & preserves partial counts', async () => {
    const cat = buildStressCatalog(15);
    let closedCount = 0;
    const flakyNetworkModel = {
      find() {
        const c = {
          sort() { return c; }, select() { return c; }, batchSize() { return c; }, maxTimeMS() { return c; }, lean() { return c; },
          cursor() {
            let i = 0;
            let closed = false;
            return {
              async next() {
                if (i < 6) return cat.products[i++];
                const netErr = new Error('Client network socket disconnected before secure TLS connection was established');
                netErr.name = 'MongoNetworkError';
                netErr.code = 'ECONNRESET';
                throw netErr;
              },
              async close() {
                if (!closed) { closed = true; closedCount += 1; }
              }
            };
          }
        };
        return c;
      }
    };
    const fastEmpty = {
      find() {
        const c = {
          sort() { return c; }, select() { return c; }, batchSize() { return c; }, maxTimeMS() { return c; }, lean() { return c; },
          cursor() { return { async next() { return null; }, async close() {} }; }
        };
        return c;
      }
    };

    const report = await runCatalogReadinessAudit({
      ProductModel: flakyNetworkModel,
      ShopModel: fastEmpty,
      TownModel: fastEmpty,
      SlipModel: fastEmpty,
      OrderModel: fastEmpty
    });

    assert.strictEqual(report.auditStatus, STAGE_STATUS.FAILED);
    assert.strictEqual(report.stages.productScan.status, STAGE_STATUS.FAILED);
    assert.strictEqual(report.stages.productScan.errorCategory, 'network_tls_disconnect');
    assert.strictEqual(report.stages.productScan.timeoutSource, 'network_interruption');
    assert.strictEqual(report.stages.productScan.operationPhase, 'getMore_batch');
    assert.strictEqual(report.inventory.totalProducts, 6);
    assert.strictEqual(report.inventory.isObservedPartialCount, true);
    assert.strictEqual(report.completeness.isComplete, false);
    assert.strictEqual(report.completeness.truncated, true);
    assert.strictEqual(report.stages.historicalSlipAudit.sufficientForDownstream, false);
    assert.strictEqual(report.migrationReadiness.readyForMetadataBackfill, false);
    assert.strictEqual(closedCount, 1);
  });

  await checkAsync('23. Phase 3.2D distinguishes genuine stage_deadline vs overall_deadline expiration cleanly', async () => {
    const cat = buildStressCatalog(10);
    const makeSlowModel = (delayMs) => ({
      find(_f, _p, opts) {
        const c = {
          sort() { return c; }, select() { return c; }, batchSize() { return c; }, maxTimeMS() { return c; }, lean() { return c; },
          cursor() {
            let closed = false;
            return {
              async next() {
                await new Promise((r) => setTimeout(r, delayMs));
                if (closed || opts?.signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
                return cat.products[0];
              },
              async close() { closed = true; }
            };
          }
        };
        return c;
      }
    });
    const fastEmpty = {
      find() {
        const c = {
          sort() { return c; }, select() { return c; }, batchSize() { return c; }, maxTimeMS() { return c; }, lean() { return c; },
          cursor() { return { async next() { return null; }, async close() {} }; }
        };
        return c;
      }
    };

    // Genuine stage deadline (productScan=20ms < QUERY_MAX_TIME_MS=100ms < overall=500ms)
    const rStage = await runCatalogReadinessAudit({
      ProductModel: makeSlowModel(80),
      ShopModel: fastEmpty,
      TownModel: fastEmpty,
      SlipModel: fastEmpty,
      OrderModel: fastEmpty,
      budgets: {
        QUERY_MAX_TIME_MS: 100,
        OVERALL_DEADLINE_MS: 500,
        STAGE_DEADLINE_MS: { productScan: 20, parentScope: 200, classificationDiagnostics: 100, historicalSlipAudit: 200 }
      }
    });
    assert.strictEqual(rStage.stages.productScan.timeoutSource, 'stage_deadline');
    assert.strictEqual(rStage.stages.productScan.errorCategory, 'stage_deadline_expired');

    // Genuine overall deadline (overall=20ms < productScan=100ms < QUERY_MAX_TIME_MS=200ms)
    const rOverall = await runCatalogReadinessAudit({
      ProductModel: makeSlowModel(80),
      ShopModel: fastEmpty,
      TownModel: fastEmpty,
      SlipModel: fastEmpty,
      OrderModel: fastEmpty,
      budgets: {
        QUERY_MAX_TIME_MS: 200,
        OVERALL_DEADLINE_MS: 20,
        STAGE_DEADLINE_MS: { productScan: 100, parentScope: 100, classificationDiagnostics: 100, historicalSlipAudit: 100 }
      }
    });
    assert.strictEqual(rOverall.stages.productScan.timeoutSource, 'overall_deadline');
    assert.strictEqual(rOverall.stages.productScan.errorCategory, 'overall_deadline_expired');
  });

  await checkAsync('24. Phase 3.2D rejects invalid or excessive budgets & validates transient TLS retry without disabling verification', async () => {
    const base = ['--allow-read-only-connect', '--use-audit-env', '--confirm-cluster=cluster0', '--confirm-db=test'];
    assert.strictEqual(
      validateCliArgsCombination(parseReadOnlyCliArgs([...base, '--batch-size=200', '--query-max-time-ms=12000', '--product-scan-deadline-ms=30000', '--overall-deadline-ms=60000', '--max-connect-retries=1'])),
      null
    );
    for (const badFlag of [
      '--batch-size=5000',
      '--batch-size=2',
      '--query-max-time-ms=120000',
      '--query-max-time-ms=-5',
      '--product-scan-deadline-ms=300000',
      '--overall-deadline-ms=500000',
      '--overall-deadline-ms=0',
      '--max-connect-retries=5'
    ]) {
      assert.notStrictEqual(validateCliArgsCombination(parseReadOnlyCliArgs([...base, badFlag])), null, `Expected rejection for ${badFlag}`);
    }

    const cat = buildStressCatalog(2);
    const ctx = createIsolatedSearchContext(cat);
    await assert.rejects(
      () => runCatalogReadinessAudit({
        ProductModel: ctx.mocks.ProductMock,
        budgets: { OVERALL_DEADLINE_MS: 999999 }
      }),
      /Invalid budget 'OVERALL_DEADLINE_MS'/
    );
    await assert.rejects(
      () => runCatalogReadinessAudit({
        ProductModel: ctx.mocks.ProductMock,
        budgets: { BATCH_SIZE: 0 }
      }),
      /Invalid budget 'BATCH_SIZE'/
    );

    // Bounded transient TLS connection retry succeeds on attempt 2 without disabling TLS checks, closing failed socket
    let connectAttempts = 0;
    let closedFailed = 0;
    const opened = await openVerifiedReadOnlyAuditConnection({
      auditUri: 'mongodb+srv://ro:secretPw@cluster0.abc12.mongodb.net/test',
      confirmCluster: 'cluster0',
      confirmDb: 'test',
      maxConnectRetries: 1,
      retryDelayMs: 5,
      createConnectionFn: (_uri, opts) => {
        assert.strictEqual(opts.autoIndex, false);
        assert.strictEqual(opts.autoCreate, false);
        assert.strictEqual(opts.bufferCommands, false);
        assert.strictEqual(opts.tlsInsecure, undefined);
        connectAttempts += 1;
        if (connectAttempts === 1) {
          const tlsErr = new Error('Client network socket disconnected before secure TLS connection was established');
          tlsErr.name = 'MongoNetworkError';
          return Promise.reject(tlsErr);
        }
        return Promise.resolve({
          name: 'test',
          db: { listCollections: () => ({ toArray: async () => [{ name: 'products' }, { name: 'shops' }, { name: 'towns' }] }) },
          close: async () => { closedFailed += 1; }
        });
      }
    });
    assert.strictEqual(opened.dbIdentity.connectAttempts, 2);
    assert.strictEqual(opened.dbIdentity.clusterIdentityVerified, true);
    assert(opened.dbIdentity.connectionAndIdentityMs >= 0);
  });

  await checkAsync('25. Phase 3.2D CLI exit code 3 enforced when runCli sees incomplete audit status', async () => {
    const scriptPath = path.resolve(__dirname, 'scripts/audit-catalog-search-readiness.js');
    // Subprocess runs offline preloaded mock of mongoose.createConnection (zero network, zero DB!)
    const preloadScript = `
      const mongoose = require('mongoose');
      mongoose.createConnection = () => ({
        asPromise: async () => ({
          name: 'test',
          db: { listCollections: () => ({ toArray: async () => [{ name: 'products' }, { name: 'shops' }, { name: 'towns' }, { name: 'shoppingslips' }, { name: 'orders' }] }) },
          model: (name) => ({
            find() {
              const c = {
                sort() { return c; }, select() { return c; }, batchSize() { return c; }, maxTimeMS() { return c; }, lean() { return c; },
                cursor() {
                  return {
                    async next() {
                      if (name === 'AuditProduct') {
                        const err = new Error('socket disconnected before secure TLS');
                        err.name = 'MongoNetworkError';
                        throw err;
                      }
                      return null;
                    },
                    async close() {}
                  };
                }
              };
              return c;
            }
          }),
          close: async () => {}
        }),
        close: async () => {}
      });
    `;
    const evalRunner = `
      ${preloadScript}
      const { runCli } = require(${JSON.stringify(scriptPath)});
      runCli(
        { JESFI_AUDIT_MONGODB_URI: 'mongodb+srv://ro:pw@cluster0.mock.mongodb.net/test' },
        ['--allow-read-only-connect', '--use-audit-env', '--confirm-cluster=cluster0', '--confirm-db=test', '--include-classification-gaps']
      ).catch((e) => { console.error(e); process.exit(1); });
    `;
    const res = spawnSync(process.execPath, ['-e', evalRunner], { cwd: __dirname, encoding: 'utf8' });
    assert.strictEqual(res.status, 3, `Expected exit code 3 for incomplete audit, got ${res.status}. stderr=${res.stderr}`);
    const parsed = JSON.parse(res.stdout);
    assert.strictEqual(parsed.auditStatus, STAGE_STATUS.FAILED);
    assert.strictEqual(parsed.migrationReadiness.readyForMetadataBackfill, false);
    assert.strictEqual(parsed.diagnostics.errorCategory, 'network_tls_disconnect');
  });

  await checkAsync('26. Phase 3.2D diagnostics object captures clean sanitized timing breakdown with zero leaked secrets', async () => {
    const cat = buildStressCatalog(15);
    const ctx = createIsolatedSearchContext(cat);
    const report = await runCatalogReadinessAudit({
      ProductModel: ctx.mocks.ProductMock,
      ShopModel: ctx.mocks.ShopMock,
      TownModel: ctx.mocks.TownMock,
      SlipModel: ctx.mocks.SlipMock,
      OrderModel: ctx.mocks.OrderMock,
      dbIdentity: { mode: 'offline_diag_test', connectionAndIdentityMs: 42, connectAttempts: 1 }
    });
    const d = report.diagnostics;
    assert.strictEqual(d.connectionAndIdentityMs, 42);
    assert.strictEqual(d.connectAttempts, 1);
    assert.strictEqual(d.successfullyScannedProducts, cat.products.length);
    assert.strictEqual(typeof d.productCursorInitMs, 'number');
    assert(d.timeToFirstProductMs !== null && d.timeToFirstProductMs >= 0);
    assert.strictEqual(typeof d.productIterationDurationMs, 'number');
    assert.strictEqual(typeof d.classificationDurationMs, 'number');
    assert.strictEqual(typeof d.classificationAvgMs, 'number');
    assert.strictEqual(typeof d.classificationMaxMs, 'number');
    assert.strictEqual(d.cursorBatchSize, 100);
    assert.strictEqual(d.queryTimeoutConfigMs, 10000);
    assert(d.effectiveBudgetsMs && d.effectiveBudgetsMs.overallDeadlineMs === 45000);
    assert.strictEqual(d.timeoutSource, 'none');
    assert.strictEqual(d.operationPhase, 'none');
    assert.strictEqual(d.errorCategory, 'none');
    assert(typeof d.getMoreTimingLimitationNote === 'string' && d.getMoreTimingLimitationNote.includes('cursor.next()'));
    assert(!JSON.stringify(report).includes('wholesalePrice'));
  });

  await checkAsync('27. Phase 3.2D AbortController & per-operation timers are cleared with zero leaked handles on success or timeout', async () => {
    const cat = buildStressCatalog(5);
    const activeTimers = new Set();
    const origSetTimeout = global.setTimeout;
    const origClearTimeout = global.clearTimeout;
    global.setTimeout = (fn, ms, ...args) => {
      const h = origSetTimeout(() => {
        activeTimers.delete(h);
        fn(...args);
      }, ms);
      activeTimers.add(h);
      return h;
    };
    global.clearTimeout = (h) => {
      activeTimers.delete(h);
      return origClearTimeout(h);
    };

    try {
      const ctxOk = createIsolatedSearchContext(cat);
      const rOk = await runCatalogReadinessAudit({
        ProductModel: ctxOk.mocks.ProductMock,
        ShopModel: ctxOk.mocks.ShopMock,
        TownModel: ctxOk.mocks.TownMock,
        SlipModel: ctxOk.mocks.SlipMock,
        OrderModel: ctxOk.mocks.OrderMock,
        budgets: { BATCH_SIZE: 10, QUERY_MAX_TIME_MS: 5000 }
      });
      assert.strictEqual(rOk.auditStatus, STAGE_STATUS.COMPLETE);
      assert.strictEqual(activeTimers.size, 0, `Expected 0 leaked timers after successful audit, found ${activeTimers.size}`);

      const slowProductModel = {
        find(_f, _p, opts) {
          const c = {
            sort() { return c; }, select() { return c; }, batchSize() { return c; }, maxTimeMS() { return c; }, lean() { return c; },
            cursor() {
              return {
                async next() {
                  await new Promise((r) => origSetTimeout(r, 80));
                  if (opts?.signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
                  return cat.products[0];
                },
                async close() {}
              };
            }
          };
          return c;
        }
      };
      const fastEmpty = {
        find() {
          const c = {
            sort() { return c; }, select() { return c; }, batchSize() { return c; }, maxTimeMS() { return c; }, lean() { return c; },
            cursor() { return { async next() { return null; }, async close() {} }; }
          };
          return c;
        }
      };
      const rTimeout = await runCatalogReadinessAudit({
        ProductModel: slowProductModel,
        ShopModel: fastEmpty,
        TownModel: fastEmpty,
        SlipModel: fastEmpty,
        OrderModel: fastEmpty,
        budgets: { QUERY_MAX_TIME_MS: 20, OVERALL_DEADLINE_MS: 500, STAGE_DEADLINE_MS: { productScan: 200, parentScope: 100, classificationDiagnostics: 100, historicalSlipAudit: 100 } }
      });
      assert.strictEqual(rTimeout.auditStatus, STAGE_STATUS.PARTIAL_TIMEOUT);
      assert.strictEqual(activeTimers.size, 0, `Expected 0 leaked timers after timeout abort, found ${activeTimers.size}`);
    } finally {
      global.setTimeout = origSetTimeout;
      global.clearTimeout = origClearTimeout;
    }
  });

  console.log('\n========================================================================');
  console.log(` PHASE 3.2D AUDIT SUITE SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('========================================================================');
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
