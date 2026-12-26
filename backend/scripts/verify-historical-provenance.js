'use strict';

/**
 * JesFi Phase 3.3A — Standalone Read-Only Historical Provenance Verification Utility
 *
 * Strict Safety Guarantees:
 * - Read-only by construction: uses dedicated `JESFI_AUDIT_MONGODB_URI` ONLY (never loads `.env`,
 *   never falls back to `MONGODB_URI`, rejects `--use-env-uri`).
 * - Verifies exact Atlas cluster hostname (`cluster0.hxkq0ai.mongodb.net`), database (`test`),
 *   and collection existence before scanning.
 * - Forces `autoIndex: false`, `autoCreate: false`, `autoSearchIndex: false`, `bufferCommands: false`.
 * - Wraps models in `createReadOnlyModelGuard`, strictly prohibiting writes, DDL, and `$out`/`$merge`.
 * - Bounded cursor streaming & chunked Order lookups under explicit deadlines; ZERO unbounded Order scans.
 * - Completely sanitized output: never exports customer names, phone numbers, addresses,
 *   payment data, wholesale prices, cost prices, credentials, or URIs.
 * - Never reclassifies unmarked legacy products as verified merchant catalog automatically.
 */

const mongoose = require('mongoose');
const {
  STAGE_STATUS,
  AUDIT_BUDGET_BOUNDS,
  DEFAULT_HISTORICAL_LIMITS,
  AuditPartialBoundaryError,
  defaultMonotonicNow,
  normalizeId,
  clampQueryBudgetMs,
  isTimeoutOrAbortError,
  streamBoundedCursor,
  classifyAuditDriverError,
  createReadOnlyModelGuard,
  sanitizeDiagnosticText,
  parseReadOnlyCliArgs,
  openVerifiedReadOnlyAuditConnection,
  buildIsolatedReadOnlyModels
} = require('./audit-catalog-search-readiness');
const {
  CLASSIFICATION_STATES,
  classifyHistoricalProducts
} = require('./audit-shopping-slip-products');

const PROVENANCE_VERIFICATION_VERSION = '1.0.0';
const EXPECTED_COLLECTIONS = Object.freeze({
  product: 'products',
  shoppingSlip: 'shoppingslips',
  order: 'orders'
});

const CANONICAL_SLIP_STATUSES = new Set([
  'submitted',
  'reviewing',
  'quoted',
  'accepted',
  'rejected',
  'converted'
]);

const KNOWN_SLIP_PROJECTION_FIELDS =
  '_id status orderId shop quotedItems.product quotedItems.name quotedItems.unit slipId legacyOrderId orderRef';

const SANITIZED_ORDER_LINK_PROJECTION =
  '_id status items.product items.name items.unit instructions slipId shoppingSlipId orderSource';

const SANITIZED_PRODUCT_PROVENANCE_PROJECTION =
  '_id shop name unit description stock isAvailable variants.label colorVariants.colorName catalogSource isInternalSlipGenerated legacyCatalogSource createdAt';

const DEFAULT_PROVENANCE_LIMITS = Object.freeze({
  ...DEFAULT_HISTORICAL_LIMITS,
  MAX_PRODUCTS_SCANNED: 5000,
  MAX_ORDERS_FOR_ALT_SIGNAL_SCAN: 5000,
  MAX_ALT_ORDER_SIGNAL_RESULTS: 2000,
  MAX_SAMPLES: 100
});

const DEFAULT_PROVENANCE_DEADLINES_MS = Object.freeze({
  OVERALL_DEADLINE_MS: 45000,
  STAGE_DEADLINE_MS: 30000,
  QUERY_MAX_TIME_MS: 10000
});

function isValidObjectIdLike(val) {
  if (!val) return false;
  if (mongoose.Types.ObjectId.isValid(val)) return true;
  return /^[a-f0-9]{24}$/i.test(String(val));
}

function toQueryObjectIdIfValid(val) {
  const s = normalizeId(val);
  return mongoose.Types.ObjectId.isValid(s) ? new mongoose.Types.ObjectId(s) : s;
}

function buildMissingCollectionSetReport(collectionNames = []) {
  const names = Array.isArray(collectionNames) ? collectionNames.map(String) : [];
  const hasProductsCollection = names.includes(EXPECTED_COLLECTIONS.product);
  const hasShoppingSlipsCollection = names.includes(EXPECTED_COLLECTIONS.shoppingSlip);
  const hasOrdersCollection = names.includes(EXPECTED_COLLECTIONS.order);

  return {
    expectedProductCollection: EXPECTED_COLLECTIONS.product,
    expectedShoppingSlipCollection: EXPECTED_COLLECTIONS.shoppingSlip,
    expectedOrderCollection: EXPECTED_COLLECTIONS.order,
    totalCollectionsCount: names.length,
    hasProductsCollection,
    hasShoppingSlipsCollection,
    hasOrdersCollection,
    potentialAlternateSlipCollections: names.filter((n) => n !== EXPECTED_COLLECTIONS.shoppingSlip && /slip/i.test(n)),
    potentialAlternateOrderCollections: names.filter((n) => n !== EXPECTED_COLLECTIONS.order && /order/i.test(n)),
    productCollectionStatus: hasProductsCollection ? 'PRESENT' : 'MISSING',
    slipCollectionStatus: hasShoppingSlipsCollection ? 'PRESENT' : 'MISSING',
    orderCollectionStatus: hasOrdersCollection ? 'PRESENT' : 'MISSING'
  };
}

function makeFallbackUnresolvedProducts(products = [], reason, limit = DEFAULT_PROVENANCE_LIMITS.MAX_SAMPLES) {
  return products.slice(0, limit).map((p) => ({
    id: normalizeId(p._id),
    name: sanitizeDiagnosticText(p.name, 100),
    reason: sanitizeDiagnosticText(reason, 180)
  }));
}

/**
 * Safely inspects ShoppingSlip, Order, and Product collections strictly read-only.
 */
async function runHistoricalProvenanceVerification({
  ProductModel,
  SlipModel = null,
  OrderModel = null,
  collectionNames = [EXPECTED_COLLECTIONS.product, EXPECTED_COLLECTIONS.shoppingSlip, EXPECTED_COLLECTIONS.order],
  dbIdentity = null,
  budgets = {},
  limits = DEFAULT_PROVENANCE_LIMITS,
  nowFn = defaultMonotonicNow,
  clockFn = () => new Date()
}) {
  const startedAtMs = nowFn();
  const overallDeadlineMs = Math.min(
    AUDIT_BUDGET_BOUNDS.OVERALL_DEADLINE_MS.max,
    Math.max(100, Number(budgets.OVERALL_DEADLINE_MS) || DEFAULT_PROVENANCE_DEADLINES_MS.OVERALL_DEADLINE_MS)
  );
  const stageDeadlineMs = Math.min(
    overallDeadlineMs,
    Math.max(100, Number(budgets.STAGE_DEADLINE_MS) || DEFAULT_PROVENANCE_DEADLINES_MS.STAGE_DEADLINE_MS)
  );
  const defaultQueryMaxMs = Math.min(
    AUDIT_BUDGET_BOUNDS.QUERY_MAX_TIME_MS.max,
    Math.max(100, Number(budgets.QUERY_MAX_TIME_MS) || DEFAULT_PROVENANCE_DEADLINES_MS.QUERY_MAX_TIME_MS)
  );
  const batchSize = Math.min(
    AUDIT_BUDGET_BOUNDS.BATCH_SIZE.max,
    Math.max(10, Number(budgets.BATCH_SIZE) || 100)
  );

  const overallDeadlineAtMs = startedAtMs + overallDeadlineMs;
  const stageDeadlineAtMs = startedAtMs + stageDeadlineMs;
  let totalCleanupMs = 0;

  const colReport = buildMissingCollectionSetReport(collectionNames);

  // Guard every provided model with ReadOnlyGuard (idempotent if already wrapped)
  const guardedProductModel = ProductModel ? createReadOnlyModelGuard(ProductModel, 'Product') : null;
  const guardedSlipModel = SlipModel ? createReadOnlyModelGuard(SlipModel, 'ShoppingSlip') : null;
  const guardedOrderModel = OrderModel ? createReadOnlyModelGuard(OrderModel, 'Order') : null;

  const queriesExecuted = { count: 0 };
  const byStatus = {
    submitted: 0,
    reviewing: 0,
    quoted: 0,
    accepted: 0,
    rejected: 0,
    converted: 0,
    other: 0
  };
  const unexpectedStatusesSet = new Set();

  const shoppingSlipSummary = {
    totalShoppingSlips: 0,
    slipScanCompleted: false,
    byStatus,
    withOrderIdCount: 0,
    withMissingOrNullOrderIdCount: 0,
    convertedCount: 0,
    convertedWithValidOrderIdCount: 0,
    convertedWithMissingOrderIdCount: 0,
    nonConvertedWithOrderIdCount: 0,
    quotedItemsCount: 0,
    quotedItemsWithProductRefCount: 0
  };

  const orderSummary = {
    totalOrdersCount: null,
    linkedOrdersQueriedCount: 0,
    linkedOrdersFoundCount: 0,
    missingLinkedOrdersCount: 0,
    missingLinkedOrderIdsSample: [],
    alternativeOrderLinkageScan: {
      status: 'NOT_STARTED',
      scanned: 0,
      explicitSlipFieldCount: 0,
      instructionsSignalCount: 0,
      unlinkedAltSlipOrderCount: 0,
      linkedOrderIdsCoveredCount: 0,
      reason: null
    }
  };

  const historicalSchemaCompatibility = {
    slipsWithUnexpectedStatusCount: 0,
    unexpectedStatuses: [],
    slipsWithNonObjectIdOrderRefCount: 0,
    slipsWithLegacyLinkFieldsCount: 0,
    slipsWithNonArrayQuotedItemsCount: 0,
    ordersWithExplicitSlipFieldsCount: 0,
    ordersWithLegacyInstructionsSlipSignalCount: 0,
    schemaMismatchDetected: false,
    compatibilityNotes: []
  };

  const scanCompleteness = {
    isComplete: true,
    timedOut: false,
    truncated: false,
    failed: false,
    reason: null,
    errorCategory: 'none',
    timeoutSource: 'none',
    operationPhase: 'none',
    queriesExecuted: 0,
    limits
  };

  let verificationStatus = STAGE_STATUS.COMPLETE;
  let scannedProducts = [];
  const collectedSlips = [];
  const slipOrderIdMap = new Map();
  const collectedOrdersById = new Map();
  const slipQuotedProductIds = new Set();
  const altSlipOrderProductRefs = new Set();
  const altSlipOrdersUnlinkedIds = [];

  try {
    // 1. Validate required models & collections BEFORE querying
    if (!guardedProductModel || !colReport.hasProductsCollection) {
      throw Object.assign(
        new Error('Required products collection or ProductModel is missing.'),
        { isDependencyBlock: true, codeReason: 'MISSING_PRODUCTS_COLLECTION' }
      );
    }

    // 2. Bounded scan of Product catalog (strictly sanitized projection)
    queriesExecuted.count += 1;
    const prodRes = await streamBoundedCursor({
      stageName: 'productProvenanceScan',
      model: guardedProductModel,
      filter: {},
      projection: SANITIZED_PRODUCT_PROVENANCE_PROJECTION,
      sort: { _id: 1 },
      batchSize,
      defaultQueryMaxMs,
      stageDeadlineAtMs,
      overallDeadlineAtMs,
      nowFn,
      onDoc: (doc) => {
        if (scannedProducts.length >= limits.MAX_PRODUCTS_SCANNED) {
          throw new AuditPartialBoundaryError(
            'TRUNCATED',
            'productProvenanceScan',
            `Product scan exceeded cap (${limits.MAX_PRODUCTS_SCANNED}).`
          );
        }
        scannedProducts.push(doc);
      }
    });
    totalCleanupMs += prodRes.cleanupDurationMs;

    // 3. Verify ShoppingSlip collection existence before touching SlipModel
    if (!colReport.hasShoppingSlipsCollection) {
      historicalSchemaCompatibility.schemaMismatchDetected = true;
      historicalSchemaCompatibility.compatibilityNotes.push(
        "Expected collection 'shoppingslips' is absent from database; historical slip conversion cannot be proved complete."
      );
    } else if (!guardedSlipModel) {
      throw Object.assign(
        new Error('SlipModel is required when shoppingslips collection exists.'),
        { isDependencyBlock: true, codeReason: 'MISSING_SLIP_MODEL' }
      );
    } else {
      queriesExecuted.count += 1;
      const slipRes = await streamBoundedCursor({
        stageName: 'shoppingSlipScan',
        model: guardedSlipModel,
        filter: {},
        projection: KNOWN_SLIP_PROJECTION_FIELDS,
        sort: { _id: 1 },
        batchSize,
        defaultQueryMaxMs,
        stageDeadlineAtMs,
        overallDeadlineAtMs,
        nowFn,
        onDoc: (slipDoc) => {
          if (shoppingSlipSummary.totalShoppingSlips >= limits.MAX_SLIPS_SCANNED) {
            throw new AuditPartialBoundaryError(
              'TRUNCATED',
              'shoppingSlipScan',
              `ShoppingSlip scan exceeded cap (${limits.MAX_SLIPS_SCANNED}).`
            );
          }
          shoppingSlipSummary.totalShoppingSlips += 1;

          const statusVal = typeof slipDoc.status === 'string' ? slipDoc.status.trim() : '';
          if (CANONICAL_SLIP_STATUSES.has(statusVal)) {
            byStatus[statusVal] += 1;
          } else {
            byStatus.other += 1;
            historicalSchemaCompatibility.slipsWithUnexpectedStatusCount += 1;
            if (statusVal) unexpectedStatusesSet.add(statusVal);
            else unexpectedStatusesSet.add('<missing>');
          }

          if (slipDoc.slipId !== undefined || slipDoc.legacyOrderId !== undefined || slipDoc.orderRef !== undefined) {
            historicalSchemaCompatibility.slipsWithLegacyLinkFieldsCount += 1;
          }

          if (slipDoc.quotedItems !== undefined && !Array.isArray(slipDoc.quotedItems)) {
            historicalSchemaCompatibility.slipsWithNonArrayQuotedItemsCount += 1;
          } else if (Array.isArray(slipDoc.quotedItems)) {
            for (const qItem of slipDoc.quotedItems) {
              if (!qItem || typeof qItem !== 'object') {
                historicalSchemaCompatibility.slipsWithNonArrayQuotedItemsCount += 1;
                continue;
              }
              shoppingSlipSummary.quotedItemsCount += 1;
              const qProdId = normalizeId(qItem?.product);
              if (qProdId) {
                shoppingSlipSummary.quotedItemsWithProductRefCount += 1;
                slipQuotedProductIds.add(qProdId);
              }
            }
          }

          const rawOrderId = slipDoc.orderId;
          const hasOrderRef = rawOrderId !== undefined && rawOrderId !== null && String(rawOrderId).trim() !== '';
          const validObjRef = hasOrderRef && isValidObjectIdLike(rawOrderId);
          if (hasOrderRef && !validObjRef) {
            historicalSchemaCompatibility.slipsWithNonObjectIdOrderRefCount += 1;
          }

          if (validObjRef) {
            shoppingSlipSummary.withOrderIdCount += 1;
            const oIdStr = normalizeId(rawOrderId);
            if (!slipOrderIdMap.has(oIdStr)) {
              if (slipOrderIdMap.size >= limits.MAX_UNIQUE_SLIP_ORDERS) {
                throw new AuditPartialBoundaryError(
                  'TRUNCATED',
                  'shoppingSlipScan',
                  `Unique slip order references exceeded cap (${limits.MAX_UNIQUE_SLIP_ORDERS}).`
                );
              }
              slipOrderIdMap.set(oIdStr, slipDoc);
            }
            collectedSlips.push(slipDoc);
            if (statusVal === 'converted') {
              shoppingSlipSummary.convertedWithValidOrderIdCount += 1;
            } else {
              shoppingSlipSummary.nonConvertedWithOrderIdCount += 1;
            }
          } else {
            shoppingSlipSummary.withMissingOrNullOrderIdCount += 1;
            if (statusVal === 'converted') {
              shoppingSlipSummary.convertedWithMissingOrderIdCount += 1;
            }
          }
          if (statusVal === 'converted') {
            shoppingSlipSummary.convertedCount += 1;
          }
        }
      });
      totalCleanupMs += slipRes.cleanupDurationMs;
      shoppingSlipSummary.slipScanCompleted = true;
    }

    // 4. Verify Orders collection & linked slip orders
    if (!colReport.hasOrdersCollection) {
      historicalSchemaCompatibility.schemaMismatchDetected = true;
      historicalSchemaCompatibility.compatibilityNotes.push(
        "Expected collection 'orders' is absent from database; linked orders and overlap cannot be verified."
      );
      orderSummary.alternativeOrderLinkageScan.status = 'MISSING_COLLECTION';
      orderSummary.alternativeOrderLinkageScan.reason = "Collection 'orders' not present.";
    } else if (!guardedOrderModel) {
      throw Object.assign(
        new Error('OrderModel is required when orders collection exists.'),
        { isDependencyBlock: true, codeReason: 'MISSING_ORDER_MODEL' }
      );
    } else {
      // 4A. Bounded aggregate Order count (metadata/index count only)
      queriesExecuted.count += 1;
      const countMaxMs = clampQueryBudgetMs(defaultQueryMaxMs, stageDeadlineAtMs, overallDeadlineAtMs, nowFn, 'orderCount');
      orderSummary.totalOrdersCount = await guardedOrderModel.countDocuments({}, { maxTimeMS: countMaxMs }).exec();

      // 4B. Chunked _id lookups for slip-linked Order IDs (zero full collection scan)
      const uniqueSlipOrderIds = Array.from(slipOrderIdMap.keys());
      orderSummary.linkedOrdersQueriedCount = uniqueSlipOrderIds.length;

      const chunkSize = Math.max(1, limits.ORDER_CHUNK_SIZE);
      for (let i = 0; i < uniqueSlipOrderIds.length; i += chunkSize) {
        if (queriesExecuted.count >= limits.MAX_TOTAL_QUERIES) {
          throw new AuditPartialBoundaryError(
            'TRUNCATED',
            'linkedOrdersLookup',
            `Total query budget (${limits.MAX_TOTAL_QUERIES}) exceeded during linked order verification.`
          );
        }
        const sliceIds = uniqueSlipOrderIds.slice(i, i + chunkSize).map(toQueryObjectIdIfValid);
        queriesExecuted.count += 1;
        const linkedRes = await streamBoundedCursor({
          stageName: 'linkedOrdersLookup',
          model: guardedOrderModel,
          filter: { _id: { $in: sliceIds } },
          projection: SANITIZED_ORDER_LINK_PROJECTION,
          batchSize,
          defaultQueryMaxMs,
          stageDeadlineAtMs,
          overallDeadlineAtMs,
          nowFn,
          onDoc: (orderDoc) => {
            if (orderSummary.linkedOrdersFoundCount >= limits.MAX_ORDERS_SCANNED) {
              throw new AuditPartialBoundaryError(
                'TRUNCATED',
                'linkedOrdersLookup',
                `Linked order scan exceeded cap (${limits.MAX_ORDERS_SCANNED}).`
              );
            }
            const oIdStr = normalizeId(orderDoc._id);
            if (!collectedOrdersById.has(oIdStr)) {
              orderSummary.linkedOrdersFoundCount += 1;
            }
            collectedOrdersById.set(oIdStr, orderDoc);
          }
        });
        totalCleanupMs += linkedRes.cleanupDurationMs;
      }

      const missingOrderIds = uniqueSlipOrderIds.filter((id) => !collectedOrdersById.has(id));
      orderSummary.missingLinkedOrdersCount = missingOrderIds.length;
      orderSummary.missingLinkedOrderIdsSample = missingOrderIds.slice(0, DEFAULT_PROVENANCE_LIMITS.MAX_SAMPLES);

      // 4C. Bounded probe for alternative shopping-slip linkage signals on Order documents
      if (orderSummary.totalOrdersCount > limits.MAX_ORDERS_FOR_ALT_SIGNAL_SCAN) {
        orderSummary.alternativeOrderLinkageScan = {
          status: 'SKIPPED_OVER_BOUND',
          scanned: 0,
          explicitSlipFieldCount: 0,
          instructionsSignalCount: 0,
          unlinkedAltSlipOrderCount: 0,
          linkedOrderIdsCoveredCount: 0,
          reason: `Order count (${orderSummary.totalOrdersCount}) exceeds bounded scan limit (${limits.MAX_ORDERS_FOR_ALT_SIGNAL_SCAN}).`
        };
      } else {
        queriesExecuted.count += 1;
        const altFilter = {
          $or: [
            { slipId: { $exists: true, $ne: null } },
            { shoppingSlipId: { $exists: true, $ne: null } },
            { orderSource: { $exists: true, $ne: null } },
            { instructions: { $regex: /^shopping slip order/i } }
          ]
        };
        const altRes = await streamBoundedCursor({
          stageName: 'alternativeOrderLinkageProbe',
          model: guardedOrderModel,
          filter: altFilter,
          projection: SANITIZED_ORDER_LINK_PROJECTION,
          sort: { _id: 1 },
          batchSize,
          defaultQueryMaxMs,
          stageDeadlineAtMs,
          overallDeadlineAtMs,
          nowFn,
          onDoc: (orderDoc) => {
            if (orderSummary.alternativeOrderLinkageScan.scanned >= limits.MAX_ALT_ORDER_SIGNAL_RESULTS) {
              throw new AuditPartialBoundaryError(
                'TRUNCATED',
                'alternativeOrderLinkageProbe',
                `Alternative order probe exceeded cap (${limits.MAX_ALT_ORDER_SIGNAL_RESULTS}).`
              );
            }
            orderSummary.alternativeOrderLinkageScan.scanned += 1;
            const oIdStr = normalizeId(orderDoc._id);

            const hasExplicitField =
              (orderDoc.slipId !== undefined && orderDoc.slipId !== null) ||
              (orderDoc.shoppingSlipId !== undefined && orderDoc.shoppingSlipId !== null) ||
              /slip/i.test(String(orderDoc.orderSource || ''));
            const hasInstrSignal = /^shopping slip order/i.test(String(orderDoc.instructions || '').trim());

            if (hasExplicitField) {
              orderSummary.alternativeOrderLinkageScan.explicitSlipFieldCount += 1;
              historicalSchemaCompatibility.ordersWithExplicitSlipFieldsCount += 1;
            }
            if (hasInstrSignal) {
              orderSummary.alternativeOrderLinkageScan.instructionsSignalCount += 1;
              historicalSchemaCompatibility.ordersWithLegacyInstructionsSlipSignalCount += 1;
            }

            if (slipOrderIdMap.has(oIdStr)) {
              orderSummary.alternativeOrderLinkageScan.linkedOrderIdsCoveredCount += 1;
            } else if (hasExplicitField || hasInstrSignal) {
              orderSummary.alternativeOrderLinkageScan.unlinkedAltSlipOrderCount += 1;
              altSlipOrdersUnlinkedIds.push(oIdStr);
              const items = Array.isArray(orderDoc.items) ? orderDoc.items : [];
              for (const it of items) {
                const pId = normalizeId(it?.product);
                if (pId) altSlipOrderProductRefs.add(pId);
              }
            }
          }
        });
        totalCleanupMs += altRes.cleanupDurationMs;
        orderSummary.alternativeOrderLinkageScan.status = 'COMPLETE';
      }

      // 4D. Bounded regular-order overlap check strictly over suspect/unmarked placeholder products
      const slipLinkedProductRefs = new Set();
      for (const ord of collectedOrdersById.values()) {
        for (const it of Array.isArray(ord.items) ? ord.items : []) {
          const pId = normalizeId(it?.product);
          if (pId) slipLinkedProductRefs.add(pId);
        }
      }

      const suspectProducts = scannedProducts.filter((p) => {
        if (
          p.catalogSource === 'shopping_slip_internal' ||
          p.catalogSource === 'merchant_catalog' ||
          p.isInternalSlipGenerated === true ||
          p.legacyCatalogSource === 'shopping_slip_internal'
        ) {
          return false;
        }
        const pId = normalizeId(p._id);
        if (slipLinkedProductRefs.has(pId) || slipQuotedProductIds.has(pId) || altSlipOrderProductRefs.has(pId)) {
          return true;
        }
        const hasVariants = (Array.isArray(p.variants) && p.variants.length > 0) || (Array.isArray(p.colorVariants) && p.colorVariants.length > 0);
        const isConfirmPlaceholder = p.name === 'Shopping Slip Order' && p.unit === '1 slip';
        const isAcceptPlaceholder = Number(p.stock) === 999 && !String(p.description || '').trim() && !hasVariants;
        return isConfirmPlaceholder || isAcceptPlaceholder;
      });

      if (suspectProducts.length > limits.MAX_REGULAR_OVERLAP_SUSPECTS) {
        throw new AuditPartialBoundaryError(
          'TRUNCATED',
          'regularOrderOverlapCheck',
          `Suspect product count (${suspectProducts.length}) exceeds cap (${limits.MAX_REGULAR_OVERLAP_SUSPECTS}).`
        );
      }

      if (suspectProducts.length > 0) {
        queriesExecuted.count += 1;
        const suspectObjectIds = suspectProducts.map((p) => toQueryObjectIdIfValid(p._id));
        const ovRes = await streamBoundedCursor({
          stageName: 'regularOrderOverlapCheck',
          model: guardedOrderModel,
          filter: { 'items.product': { $in: suspectObjectIds } },
          projection: '_id items.product',
          batchSize,
          defaultQueryMaxMs,
          stageDeadlineAtMs,
          overallDeadlineAtMs,
          nowFn,
          onDoc: (orderDoc) => {
            const oIdStr = normalizeId(orderDoc._id);
            if (!collectedOrdersById.has(oIdStr)) {
              if (collectedOrdersById.size >= limits.MAX_ORDERS_SCANNED) {
                throw new AuditPartialBoundaryError(
                  'TRUNCATED',
                  'regularOrderOverlapCheck',
                  `Collected order count exceeded cap (${limits.MAX_ORDERS_SCANNED}) during overlap check.`
                );
              }
              collectedOrdersById.set(oIdStr, orderDoc);
            }
          }
        });
        totalCleanupMs += ovRes.cleanupDurationMs;
      }
    }
  } catch (err) {
    scanCompleteness.isComplete = false;
    if (err && err.isDependencyBlock) {
      verificationStatus = STAGE_STATUS.BLOCKED_BY_DEPENDENCY;
      scanCompleteness.reason = err.message;
      scanCompleteness.errorCategory = err.codeReason || 'missing_dependency';
    } else {
      const cls = classifyAuditDriverError(err, err?.operationPhase || 'provenance_scan');
      scanCompleteness.reason = sanitizeDiagnosticText(err?.message || 'Provenance verification interrupted.', 260);
      scanCompleteness.errorCategory = cls.errorCategory;
      scanCompleteness.timeoutSource = cls.timeoutSource;
      scanCompleteness.operationPhase = cls.operationPhase;

      if (err instanceof AuditPartialBoundaryError && err.kind === 'TRUNCATED') {
        verificationStatus = STAGE_STATUS.PARTIAL_TRUNCATED;
        scanCompleteness.truncated = true;
      } else if (cls.isTimeout || isTimeoutOrAbortError(err)) {
        verificationStatus = STAGE_STATUS.PARTIAL_TIMEOUT;
        scanCompleteness.timedOut = true;
      } else {
        verificationStatus = STAGE_STATUS.FAILED;
        scanCompleteness.failed = true;
      }
    }
  }

  // Finalize historical schema notes cleanly
  historicalSchemaCompatibility.unexpectedStatuses = Array.from(unexpectedStatusesSet).sort();
  if (
    historicalSchemaCompatibility.slipsWithUnexpectedStatusCount > 0 ||
    historicalSchemaCompatibility.slipsWithNonObjectIdOrderRefCount > 0 ||
    historicalSchemaCompatibility.slipsWithLegacyLinkFieldsCount > 0 ||
    historicalSchemaCompatibility.slipsWithNonArrayQuotedItemsCount > 0 ||
    historicalSchemaCompatibility.ordersWithExplicitSlipFieldsCount > 0
  ) {
    historicalSchemaCompatibility.schemaMismatchDetected = true;
  }

  // 5. Provenance Classification & Uncertainty Accounting
  // Do NOT merge unmarkedNoSlipEvidence into verifiedMerchantCatalog!
  const classifierOrders = Array.from(collectedOrdersById.values());
  const baseAudit = classifyHistoricalProducts({
    products: scannedProducts,
    slips: collectedSlips,
    orders: classifierOrders
  });

  // Also promote products linked via unlinked alternative Order slip signals into ambiguousSkipped / insufficient evidence
  const alreadyFlaggedIds = new Set([
    ...baseAudit.confirmedInternalIds,
    ...baseAudit.reviewRequiredRecords.map((r) => r.id),
    ...baseAudit.ambiguousRecords.map((a) => a.id)
  ]);

  const extraAltAmbiguous = [];
  for (const p of scannedProducts) {
    const pId = normalizeId(p._id);
    if (
      p.catalogSource !== 'shopping_slip_internal' &&
      p.catalogSource !== 'merchant_catalog' &&
      !alreadyFlaggedIds.has(pId) &&
      (altSlipOrderProductRefs.has(pId) || slipQuotedProductIds.has(pId))
    ) {
      extraAltAmbiguous.push({
        id: pId,
        name: sanitizeDiagnosticText(p.name, 100),
        classification: CLASSIFICATION_STATES.AMBIGUOUS_SKIPPED,
        reason: altSlipOrderProductRefs.has(pId)
          ? 'Referenced by an Order with shopping-slip instructions/field not linked from ShoppingSlip.orderId.'
          : 'Referenced by ShoppingSlip.quotedItems without a converted Order link.'
      });
    }
  }

  const adjustedAmbiguousRecords = [...baseAudit.ambiguousRecords, ...extraAltAmbiguous];
  const adjustedAmbiguousCount = adjustedAmbiguousRecords.length;
  const adjustedGenuineUnmarkedCount = Math.max(0, baseAudit.counts.genuineMerchantCatalog - extraAltAmbiguous.length);

  // Determine whether historical provenance context is complete enough to rely on absence of slip evidence
  const altScanStatus = orderSummary.alternativeOrderLinkageScan.status;
  const historicalContextComplete =
    scanCompleteness.isComplete &&
    colReport.hasProductsCollection &&
    colReport.hasShoppingSlipsCollection &&
    colReport.hasOrdersCollection &&
    altScanStatus === 'COMPLETE' &&
    shoppingSlipSummary.convertedWithMissingOrderIdCount === 0 &&
    orderSummary.missingLinkedOrdersCount === 0;

  let unmarkedNoSlipEvidenceCount = 0;
  let insufficientHistoricalEvidenceCount = 0;
  let insufficientEvidenceSamples = [];

  if (historicalContextComplete) {
    unmarkedNoSlipEvidenceCount = adjustedGenuineUnmarkedCount;
  } else {
    insufficientHistoricalEvidenceCount = adjustedGenuineUnmarkedCount;
    const unmarkedSubset = scannedProducts.filter((p) => {
      const pId = normalizeId(p._id);
      return (
        p.catalogSource !== 'shopping_slip_internal' &&
        p.catalogSource !== 'merchant_catalog' &&
        !alreadyFlaggedIds.has(pId) &&
        !altSlipOrderProductRefs.has(pId) &&
        !slipQuotedProductIds.has(pId)
      );
    });
    insufficientEvidenceSamples = makeFallbackUnresolvedProducts(
      unmarkedSubset,
      'Unmarked legacy SKU cannot be conclusively separated from historical internal slip items due to incomplete provenance linkage.'
    );
  }

  const productProvenanceSummary = {
    totalProductsScanned: scannedProducts.length,
    alreadyMarkedInternal: baseAudit.counts.alreadyMarkedInternal,
    verifiedMerchantCatalog: baseAudit.counts.verifiedMerchantCatalog,
    confirmedInternalWithAuthoritativeEvidence: baseAudit.counts.confirmedInternalWithAuthoritativeEvidence,
    reviewRequired: baseAudit.counts.reviewRequired,
    ambiguousSkipped: adjustedAmbiguousCount,
    unmarkedNoSlipEvidenceCount,
    insufficientHistoricalEvidenceCount,
    authoritativeInternalIds: baseAudit.confirmedInternalIds.slice(0, DEFAULT_PROVENANCE_LIMITS.MAX_SAMPLES),
    reviewRequiredCandidates: baseAudit.reviewRequiredRecords.slice(0, DEFAULT_PROVENANCE_LIMITS.MAX_SAMPLES).map((r) => ({
      id: r.id,
      name: sanitizeDiagnosticText(r.name, 100),
      classification: r.classification,
      reason: sanitizeDiagnosticText(r.reason, 180)
    })),
    ambiguousSkippedCandidates: adjustedAmbiguousRecords.slice(0, DEFAULT_PROVENANCE_LIMITS.MAX_SAMPLES).map((a) => ({
      id: a.id,
      name: sanitizeDiagnosticText(a.name, 100),
      classification: a.classification,
      reason: sanitizeDiagnosticText(a.reason, 180)
    })),
    insufficientEvidenceSamples
  };

  // 6. Blocking Reasons & Conservative Migration Policy
  const blockingReasons = [];
  const provenanceLimitations = [];

  if (!scanCompleteness.isComplete) {
    blockingReasons.push(`INCOMPLETE_VERIFICATION_${verificationStatus}`);
  }
  if (!colReport.hasProductsCollection) blockingReasons.push('MISSING_PRODUCTS_COLLECTION');
  if (!colReport.hasShoppingSlipsCollection) {
    blockingReasons.push('MISSING_SHOPPINGSLIPS_COLLECTION');
    provenanceLimitations.push("Expected 'shoppingslips' collection was not found; zero slip links cannot prove absence of historical slip products.");
  }
  if (!colReport.hasOrdersCollection) {
    blockingReasons.push('MISSING_ORDERS_COLLECTION');
    provenanceLimitations.push("Expected 'orders' collection was not found; order lineage and overlap checks could not execute.");
  }
  if (colReport.hasShoppingSlipsCollection && !shoppingSlipSummary.slipScanCompleted) {
    provenanceLimitations.push(
      `ShoppingSlip scan did not complete; observed count (${shoppingSlipSummary.totalShoppingSlips}) is partial and MUST NOT be treated as an empty collection.`
    );
  } else if (colReport.hasShoppingSlipsCollection && shoppingSlipSummary.totalShoppingSlips === 0) {
    provenanceLimitations.push(
      'ShoppingSlip collection contains 0 documents. Prior to adding Product.catalogSource, ShoppingSlip-generated products lacked an authoritative source column; archived or deleted slips cannot be reconstructed from an empty collection.'
    );
  }
  if (colReport.hasShoppingSlipsCollection && shoppingSlipSummary.totalShoppingSlips > 0 && shoppingSlipSummary.withOrderIdCount === 0) {
    provenanceLimitations.push(
      'ShoppingSlip documents exist without any converted orderId links; unconverted/legacy slips without orderId cannot prove or disprove historical slip product creation.'
    );
  }
  if (shoppingSlipSummary.convertedWithMissingOrderIdCount > 0) {
    blockingReasons.push('CONVERTED_SLIP_MISSING_ORDER_REF');
    provenanceLimitations.push(
      `${shoppingSlipSummary.convertedWithMissingOrderIdCount} ShoppingSlip document(s) have status 'converted' but missing/invalid orderId.`
    );
  }
  if (orderSummary.missingLinkedOrdersCount > 0) {
    blockingReasons.push('LINKED_ORDER_NOT_FOUND');
    provenanceLimitations.push(
      `${orderSummary.missingLinkedOrdersCount} ShoppingSlip orderId reference(s) point to missing/deleted Order documents.`
    );
  }
  if (orderSummary.alternativeOrderLinkageScan.status === 'SKIPPED_OVER_BOUND') {
    blockingReasons.push('ALTERNATIVE_ORDER_LINKAGE_SKIPPED_OVER_BOUND');
    provenanceLimitations.push(orderSummary.alternativeOrderLinkageScan.reason);
  }
  if (orderSummary.alternativeOrderLinkageScan.unlinkedAltSlipOrderCount > 0) {
    blockingReasons.push('UNLINKED_ORDER_SLIP_SIGNAL');
    provenanceLimitations.push(
      `${orderSummary.alternativeOrderLinkageScan.unlinkedAltSlipOrderCount} Order document(s) carry slip instructions or explicit slip fields without a corresponding linked ShoppingSlip.orderId.`
    );
  }
  if (historicalSchemaCompatibility.schemaMismatchDetected) {
    blockingReasons.push('HISTORICAL_SCHEMA_COMPATIBILITY_MISMATCH');
  }
  if (productProvenanceSummary.confirmedInternalWithAuthoritativeEvidence > 0) {
    blockingReasons.push('AUTHORITATIVE_INTERNAL_BACKFILL_PENDING');
  }
  if (productProvenanceSummary.reviewRequired > 0) {
    blockingReasons.push('PROVENANCE_MANUAL_REVIEW_REQUIRED');
  }
  if (productProvenanceSummary.ambiguousSkipped > 0) {
    blockingReasons.push('PROVENANCE_AMBIGUOUS_CANDIDATES_PRESENT');
  }

  const readyForFullProvenanceClosure =
    scanCompleteness.isComplete &&
    blockingReasons.length === 0;

  // Conservative migration policy can exclude unresolved / ambiguous / internal / 999-stock-placeholder SKUs
  // ONLY when collections exist and scan completed without timeout/truncation/failed errors.
  const canEvaluateConservativeExclusion =
    scanCompleteness.isComplete &&
    colReport.hasProductsCollection &&
    colReport.hasOrdersCollection &&
    colReport.hasShoppingSlipsCollection &&
    orderSummary.alternativeOrderLinkageScan.status === 'COMPLETE';

  const heuristic999StockUnmarkedCount = scannedProducts.filter((p) =>
    p.catalogSource !== 'shopping_slip_internal' &&
    p.catalogSource !== 'merchant_catalog' &&
    Number(p.stock) === 999 &&
    !String(p.description || '').trim() &&
    !(Array.isArray(p.variants) && p.variants.length > 0) &&
    !(Array.isArray(p.colorVariants) && p.colorVariants.length > 0)
  ).length;

  const conservativeExcludeCount =
    productProvenanceSummary.alreadyMarkedInternal +
    productProvenanceSummary.confirmedInternalWithAuthoritativeEvidence +
    productProvenanceSummary.reviewRequired +
    productProvenanceSummary.ambiguousSkipped;

  const conservativeMigrationPolicy = {
    canSafelyExcludeUnresolvedCandidates: canEvaluateConservativeExclusion,
    excludedCandidateCount: conservativeExcludeCount,
    heuristic999StockUnmarkedCount,
    unmarkedNoSlipEvidenceEligibleCount: unmarkedNoSlipEvidenceCount,
    verifiedMerchantCatalogEligibleCount: productProvenanceSummary.verifiedMerchantCatalog,
    policySummary: !canEvaluateConservativeExclusion
      ? 'BLOCKED: Required collections missing or audit scan did not complete cleanly; do NOT proceed with migration.'
      : blockingReasons.length === 0
        ? 'READY: Full provenance verification complete with zero unresolved candidates.'
        : 'CONSERVATIVE_EXCLUSION_AVAILABLE_AFTER_REVIEW: Unresolved/ambiguous/placeholder candidates can be skipped conservatively (never written as search-enriched or merchant_catalog) while explicitly excluding unverified 999-stock placeholder SKUs.'
  };

  // Strict migration readiness gate stays false whenever any blocking reason exists
  const readyForMetadataBackfill = blockingReasons.length === 0;

  scanCompleteness.queriesExecuted = queriesExecuted.count;

  return {
    verificationVersion: PROVENANCE_VERIFICATION_VERSION,
    readOnly: true,
    verificationStatus,
    overallDeadlineMs,
    executedAt: clockFn().toISOString(),
    dbIdentity: dbIdentity || {
      mode: 'offline_injected_models',
      clusterIdentityVerified: true
    },
    collections: colReport,
    shoppingSlipSummary,
    orderSummary,
    historicalSchemaCompatibility,
    productProvenanceSummary,
    scanCompleteness,
    migrationReadiness: {
      readyForFullProvenanceClosure,
      readyForMetadataBackfill,
      blockingReasons,
      provenanceLimitations,
      conservativeMigrationPolicy
    },
    elapsedMs: Math.round(Math.max(0, nowFn() - startedAtMs - totalCleanupMs)),
    cleanupMs: Math.round(totalCleanupMs * 100) / 100
  };
}

function validateProvenanceCliArgs(opts) {
  if (opts.legacyUseEnvUri) {
    return '--use-env-uri (MONGODB_URI) is permanently disabled. Use --use-audit-env with JESFI_AUDIT_MONGODB_URI.';
  }
  if (!opts.allowReadOnlyConnect || !opts.useAuditEnv || !opts.confirmCluster || !opts.confirmDb) {
    return 'Connection blocked until explicit flags provided: --allow-read-only-connect --use-audit-env --confirm-cluster=cluster0.hxkq0ai.mongodb.net --confirm-db=test';
  }
  if (opts.batchSizeOpt?.invalid || opts.queryMaxTimeMsOpt?.invalid || opts.overallDeadlineMsOpt?.invalid || opts.maxConnectRetriesOpt?.invalid) {
    return 'Invalid numeric budget CLI flag provided.';
  }
  return null;
}

async function runProvenanceCli(env = process.env, argv = process.argv.slice(2)) {
  const opts = parseReadOnlyCliArgs(argv);
  const argErr = validateProvenanceCliArgs(opts);
  if (argErr) {
    console.error(`[Phase 3.3A Provenance Verifier] ${argErr}`);
    process.exit(2);
  }

  const auditUri = env.JESFI_AUDIT_MONGODB_URI;
  if (!auditUri || !String(auditUri).trim()) {
    console.error('[Phase 3.3A Provenance Verifier] Missing JESFI_AUDIT_MONGODB_URI. Do not reuse production MONGODB_URI.');
    process.exit(2);
  }

  let conn = null;
  try {
    const maxConnectRetries = opts.maxConnectRetriesOpt?.present ? opts.maxConnectRetriesOpt.value : 1;
    const opened = await openVerifiedReadOnlyAuditConnection({
      auditUri,
      confirmCluster: opts.confirmCluster,
      confirmDb: opts.confirmDb,
      confirmCollection: opts.confirmCollection || EXPECTED_COLLECTIONS.product,
      maxConnectRetries
    });
    conn = opened.conn;

    if (opts.verifyIdentityOnly) {
      console.log(JSON.stringify({ ok: true, readOnly: true, dbIdentity: opened.dbIdentity }, null, 2));
      return;
    }

    const cliBudgets = {};
    if (opts.batchSizeOpt?.present) cliBudgets.BATCH_SIZE = opts.batchSizeOpt.value;
    if (opts.queryMaxTimeMsOpt?.present) cliBudgets.QUERY_MAX_TIME_MS = opts.queryMaxTimeMsOpt.value;
    if (opts.overallDeadlineMsOpt?.present) cliBudgets.OVERALL_DEADLINE_MS = opts.overallDeadlineMsOpt.value;

    const models = buildIsolatedReadOnlyModels(conn);
    const report = await runHistoricalProvenanceVerification({
      ProductModel: models.ProductModel,
      SlipModel: models.SlipModel,
      OrderModel: models.OrderModel,
      collectionNames: opened.collectionNames || [],
      dbIdentity: opened.dbIdentity,
      budgets: cliBudgets
    });

    console.log(JSON.stringify(report, null, 2));
    if (report.verificationStatus !== STAGE_STATUS.COMPLETE) {
      process.exitCode = 3;
    }
  } finally {
    if (conn && typeof conn.close === 'function') {
      await conn.close(true).catch(() => {});
    }
  }
}

if (require.main === module) {
  runProvenanceCli().catch((err) => {
    const cls = classifyAuditDriverError(err, 'provenance_cli');
    console.error(`[Phase 3.3A Provenance Error] [${cls.errorCategory}]:`, err.message);
    process.exit(1);
  });
}

module.exports = {
  PROVENANCE_VERIFICATION_VERSION,
  EXPECTED_COLLECTIONS,
  CANONICAL_SLIP_STATUSES,
  KNOWN_SLIP_PROJECTION_FIELDS,
  SANITIZED_ORDER_LINK_PROJECTION,
  SANITIZED_PRODUCT_PROVENANCE_PROJECTION,
  DEFAULT_PROVENANCE_LIMITS,
  DEFAULT_PROVENANCE_DEADLINES_MS,
  buildMissingCollectionSetReport,
  runHistoricalProvenanceVerification,
  validateProvenanceCliArgs,
  runProvenanceCli
};
