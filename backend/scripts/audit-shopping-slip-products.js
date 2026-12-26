'use strict';

/**
 * PHASE 2A.2A.1 HARDENED HISTORICAL SHOPPING SLIP PROVENANCE AUDIT & BACKFILL UTILITY
 *
 * Critical Safety Design:
 * - Pre-Phase-2A.2A Product documents carry no authoritative creation-source column, and both
 *   POST /api/slips/:id/accept and POST /api/slips/:id/confirm queried existing Shop products
 *   via Product.findOne(...) before creating internal records. Therefore, historical heuristic
 *   signals alone (name, unit, stock=999, empty description, slip-only orders) CANNOT conclusively
 *   rule out a reused legitimate merchant product without human review.
 * - Accordingly:
 *   - ALREADY_MARKED_INTERNAL: catalogSource === 'shopping_slip_internal'
 *   - VERIFIED_MERCHANT_CATALOG: explicit catalogSource === 'merchant_catalog' (NEVER overwritten!)
 *   - CONFIRMED_INTERNAL_WITH_AUTHORITATIVE_EVIDENCE: carries persisted non-heuristic internal provenance (e.g. legacySource === 'shopping_slip_internal' / isInternalSlipGenerated === true)
 *   - REVIEW_REQUIRED: heuristic match only; requires explicit --reviewed-ids before write mode
 *   - AMBIGUOUS_SKIPPED: conflicting signals (e.g., regular + slip orders, or name resemblance without slip order evidence)
 * - Dry-run by default; production URIs blocked unless --allow-production --confirm-db=<dbName>.
 */

const fs = require('fs');
const mongoose = require('mongoose');

const CLASSIFICATION_STATES = Object.freeze({
  ALREADY_MARKED_INTERNAL: 'ALREADY_MARKED_INTERNAL',
  VERIFIED_MERCHANT_CATALOG: 'VERIFIED_MERCHANT_CATALOG',
  CONFIRMED_INTERNAL_WITH_AUTHORITATIVE_EVIDENCE: 'CONFIRMED_INTERNAL_WITH_AUTHORITATIVE_EVIDENCE',
  REVIEW_REQUIRED: 'REVIEW_REQUIRED',
  AMBIGUOUS_SKIPPED: 'AMBIGUOUS_SKIPPED',
  GENUINE_MERCHANT_CATALOG: 'GENUINE_MERCHANT_CATALOG'
});

function normalizeId(val) {
  if (!val) return '';
  if (typeof val === 'object' && val._id) return String(val._id);
  return String(val);
}

/**
 * Deterministic historical provenance classifier.
 * Never classifies heuristic-only matches as confirmed provenance.
 */
function classifyHistoricalProducts({ products = [], slips = [], orders = [] }) {
  const slipByOrderId = new Map();
  for (const s of slips) {
    const oId = normalizeId(s.orderId);
    if (oId) slipByOrderId.set(oId, s);
  }

  const slipOrderIds = new Set(slipByOrderId.keys());
  const slipOrderProductRefs = new Set();
  const nonSlipOrderProductRefs = new Set();

  for (const order of orders) {
    const oId = normalizeId(order._id);
    const isSlipLinked = slipOrderIds.has(oId);
    const items = Array.isArray(order.items) ? order.items : [];
    for (const item of items) {
      const pId = normalizeId(item.product);
      if (!pId) continue;
      if (isSlipLinked) {
        slipOrderProductRefs.add(pId);
      } else {
        nonSlipOrderProductRefs.add(pId);
      }
    }
  }

  const counts = {
    scanned: products.length,
    alreadyMarkedInternal: 0,
    verifiedMerchantCatalog: 0,
    confirmedInternalWithAuthoritativeEvidence: 0,
    reviewRequired: 0,
    ambiguousSkipped: 0,
    genuineMerchantCatalog: 0
  };

  const confirmedInternalIds = [];
  const reviewRequiredRecords = [];
  const ambiguousRecords = [];

  for (const p of products) {
    const pId = normalizeId(p._id);

    // 1. Authoritative existing internal provenance
    if (p.catalogSource === 'shopping_slip_internal') {
      counts.alreadyMarkedInternal += 1;
      continue;
    }

    // 2. Explicit merchant provenance (NEVER overwritten by heuristic inference)
    if (p.catalogSource === 'merchant_catalog') {
      counts.verifiedMerchantCatalog += 1;
      continue;
    }

    // 3. Authoritative non-heuristic internal provenance (if present in legacy/test migration markers)
    if (p.isInternalSlipGenerated === true || p.legacyCatalogSource === 'shopping_slip_internal') {
      counts.confirmedInternalWithAuthoritativeEvidence += 1;
      confirmedInternalIds.push(pId);
      continue;
    }

    const referencedBySlipOrder = slipOrderProductRefs.has(pId);
    const referencedByRegularOrder = nonSlipOrderProductRefs.has(pId);
    const hasVariants =
      (Array.isArray(p.variants) && p.variants.length > 0) ||
      (Array.isArray(p.colorVariants) && p.colorVariants.length > 0);
    const matchesConfirmPlaceholderShape = p.name === 'Shopping Slip Order' && p.unit === '1 slip';
    const matchesAcceptQuoteShape =
      Number(p.stock) === 999 &&
      !String(p.description || '').trim() &&
      !hasVariants;

    // 4. Conflicting evidence: referenced by regular orders alongside slip orders -> always skip
    if (referencedBySlipOrder && referencedByRegularOrder) {
      counts.ambiguousSkipped += 1;
      ambiguousRecords.push({
        id: pId,
        name: p.name,
        classification: CLASSIFICATION_STATES.AMBIGUOUS_SKIPPED,
        reason: 'Referenced by both slip-linked and regular cart orders; preserved as catalog product'
      });
      continue;
    }

    // 5. Internal-looking shape with NO reliable order reference -> ambiguous / manual review skipped
    if (!referencedBySlipOrder && !referencedByRegularOrder && (matchesConfirmPlaceholderShape || (p.name === 'Shopping Slip Order' && Number(p.stock) === 999 && !hasVariants && !String(p.description || '').trim()))) {
      counts.ambiguousSkipped += 1;
      ambiguousRecords.push({
        id: pId,
        name: p.name,
        classification: CLASSIFICATION_STATES.AMBIGUOUS_SKIPPED,
        reason: 'Resembles internal placeholder name/unit without ShoppingSlip/Order lineage'
      });
      continue;
    }

    const reviewSummary = 'Heuristic slip-only lineage without authoritative source marker; requires explicit --reviewed-ids approval';
    // 6. Exclusive slip-order reference + heuristic slip creation metadata -> candidate requiring manual review!
    if (referencedBySlipOrder && !referencedByRegularOrder && (matchesConfirmPlaceholderShape || matchesAcceptQuoteShape)) {
      counts.reviewRequired += 1;
      reviewRequiredRecords.push({
        id: pId,
        name: p.name,
        shopId: p.shop ? normalizeId(p.shop) : null,
        provenance: p.catalogSource || 'legacy_unmarked',
        classification: CLASSIFICATION_STATES.REVIEW_REQUIRED,
        reason: reviewSummary
      });
      continue;
    }

    // 7. Referenced only by slip orders but carries merchant attributes -> likely reused merchant SKU
    if (referencedBySlipOrder) {
      counts.ambiguousSkipped += 1;
      ambiguousRecords.push({
        id: pId,
        name: p.name,
        classification: CLASSIFICATION_STATES.AMBIGUOUS_SKIPPED,
        reason: 'Referenced by slip order but carries merchant attributes (variants/description/non-999 stock)'
      });
      continue;
    }

    counts.genuineMerchantCatalog += 1;
  }

  return {
    counts,
    confirmedInternalIds,
    reviewRequiredRecords,
    ambiguousRecords
  };
}

/**
 * Emits a bounded, credential-free & price-free manual review report for historical
 * Shopping Slip provenance candidates (`REVIEW_REQUIRED` / `AMBIGUOUS_SKIPPED`).
 */
function generateHistoricalManualReviewReport({ products = [], slips = [], orders = [], maxEntries = 1000 }) {
  const audit = classifyHistoricalProducts({ products, slips, orders });
  const shopById = new Map(products.map((p) => [normalizeId(p._id), p]));
  const combined = [
    ...audit.reviewRequiredRecords.map((r) => ({
      productId: r.id,
      name: String(r.name || '').slice(0, 120),
      shopId: r.shopId || (shopById.get(r.id)?.shop ? normalizeId(shopById.get(r.id).shop) : null),
      provenance: r.provenance || shopById.get(r.id)?.catalogSource || 'legacy_unmarked',
      outcome: CLASSIFICATION_STATES.REVIEW_REQUIRED,
      reasonCode: 'HISTORICAL_SLIP_HEURISTIC_CANDIDATE',
      proposedAction: 'HUMAN_REVIEW_FOR_REVIEWED_IDS',
      evidenceSummary: String(r.reason || '').slice(0, 200)
    })),
    ...audit.ambiguousRecords.map((a) => ({
      productId: a.id,
      name: String(a.name || '').slice(0, 120),
      shopId: shopById.get(a.id)?.shop ? normalizeId(shopById.get(a.id).shop) : null,
      provenance: shopById.get(a.id)?.catalogSource || 'legacy_unmarked',
      outcome: CLASSIFICATION_STATES.AMBIGUOUS_SKIPPED,
      reasonCode: 'HISTORICAL_PROVENANCE_AMBIGUOUS',
      proposedAction: 'KEEP_AS_CATALOG_OR_VERIFY_MANUAL',
      evidenceSummary: String(a.reason || '').slice(0, 200)
    }))
  ].slice(0, maxEntries);

  const escapeCsv = (val) => `"${String(val === null || val === undefined ? '' : val).replace(/"/g, '""')}"`;
  const headers = ['productId', 'name', 'shopId', 'provenance', 'outcome', 'reasonCode', 'proposedAction', 'evidenceSummary'];
  const csv = [
    headers.join(','),
    ...combined.map((row) => headers.map((h) => escapeCsv(row[h])).join(','))
  ].join('\n');

  return {
    counts: audit.counts,
    confirmedInternalCount: audit.confirmedInternalIds.length,
    entries: combined,
    csv
  };
}

function loadReviewedIdsFromArgs(rawIds, filePath) {
  const out = new Set();
  if (rawIds) {
    for (const part of String(rawIds).split(',')) {
      const clean = part.trim();
      if (clean) out.add(clean);
    }
  }
  if (filePath) {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const clean = line.trim();
      if (clean && !clean.startsWith('#')) out.add(clean);
    }
  }
  return out;
}

function parseCliArgs(argv) {
  const args = new Set(argv);
  const getValue = (prefix) => {
    const found = argv.find((a) => a.startsWith(prefix));
    return found ? found.slice(prefix.length) : '';
  };
  const reviewedIdsRaw = getValue('--reviewed-ids=');
  const reviewedIdsFile = getValue('--reviewed-ids-file=');
  return {
    write: args.has('--write'),
    allowProduction: args.has('--allow-production'),
    confirmDb: getValue('--confirm-db='),
    targetUri: getValue('--uri=') || (args.has('--use-env-uri') ? process.env.MONGODB_URI : ''),
    batchSize: Math.min(500, Math.max(10, parseInt(getValue('--batch-size=') || '100', 10) || 100)),
    afterId: getValue('--after-id='),
    reviewedIds: loadReviewedIdsFromArgs(reviewedIdsRaw, reviewedIdsFile)
  };
}

function isLikelyProductionUri(uri) {
  if (!uri) return true;
  const lower = String(uri).toLowerCase();
  const isLocal = lower.includes('localhost') || lower.includes('127.0.0.1') || lower.includes('::1');
  return !isLocal;
}

/**
 * Hardened conditional audit/backfill runner.
 * Write mode revalidates evidence and NEVER writes REVIEW_REQUIRED records unless explicitly
 * listed in `reviewedIds` AND still valid for reclassification (never overwrites explicit merchant_catalog).
 */
async function executeAuditBackfill({
  ProductModel,
  SlipModel,
  OrderModel,
  write = false,
  batchSize = 100,
  afterId = '',
  reviewedIds = []
}) {
  const reviewedSet = new Set(Array.from(reviewedIds || []).map(String));
  const boundedBatchSize = Math.min(500, Math.max(1, Number(batchSize) || 100));

  const productQuery = {};
  if (afterId && mongoose.Types.ObjectId.isValid(afterId)) {
    productQuery._id = { $gt: new mongoose.Types.ObjectId(afterId) };
  }

  const [products, slips, orders] = await Promise.all([
    ProductModel.find(productQuery).sort({ _id: 1 }).lean(),
    SlipModel.find({ orderId: { $ne: null } }).select('_id orderId quotedItems').lean(),
    OrderModel.find({}).select('_id items').lean()
  ]);

  const audit = classifyHistoricalProducts({ products, slips, orders });
  const reviewCandidateIdSet = new Set(audit.reviewRequiredRecords.map((r) => r.id));

  // Only confirmed authoritative IDs OR explicitly manually-reviewed REVIEW_REQUIRED IDs are eligible for writes
  const eligibleWriteIds = [
    ...audit.confirmedInternalIds,
    ...Array.from(reviewedSet).filter((id) => reviewCandidateIdSet.has(id))
  ];
  const uniqueWriteIds = Array.from(new Set(eligibleWriteIds));
  const rejectedReviewedIds = Array.from(reviewedSet).filter(
    (id) => !reviewCandidateIdSet.has(id) && !audit.confirmedInternalIds.includes(id)
  );

  let updatedCount = 0;

  if (write && uniqueWriteIds.length > 0) {
    for (let i = 0; i < uniqueWriteIds.length; i += boundedBatchSize) {
      const slice = uniqueWriteIds.slice(i, i + boundedBatchSize);
      const res = await ProductModel.updateMany(
        {
          _id: { $in: slice },
          catalogSource: { $nin: ['merchant_catalog', 'shopping_slip_internal'] }
        },
        { $set: { catalogSource: 'shopping_slip_internal' } }
      );
      updatedCount += Number(res?.modifiedCount ?? res?.nModified ?? 0);
    }
  }

  return {
    mode: write ? 'WRITE' : 'DRY_RUN',
    ...audit,
    eligibleWriteCount: uniqueWriteIds.length,
    rejectedReviewedIds,
    updatedCount,
    lastProcessedId: products.length > 0 ? normalizeId(products[products.length - 1]._id) : null
  };
}

async function runCli() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!opts.targetUri) {
    console.error('[ABORT] Missing database URI. Pass --uri=<non_prod_uri> (or --use-env-uri with staging env).');
    process.exit(1);
  }
  if (isLikelyProductionUri(opts.targetUri) && !opts.allowProduction) {
    console.error('[ABORT] Non-local/production MongoDB URI blocked by default. Re-run with --allow-production --confirm-db=<dbName> if intentional.');
    process.exit(1);
  }

  await mongoose.connect(opts.targetUri, { serverSelectionTimeoutMS: 5000 });
  const actualDbName = mongoose.connection.name;
  if (isLikelyProductionUri(opts.targetUri) && opts.confirmDb !== actualDbName) {
    await mongoose.disconnect();
    console.error(`[ABORT] Connected DB '${actualDbName}' does not match --confirm-db='${opts.confirmDb}'.`);
    process.exit(1);
  }

  const Product = require('../src/models/Product');
  const ShoppingSlip = require('../src/models/ShoppingSlip');
  const Order = require('../src/models/Order');

  const summary = await executeAuditBackfill({
    ProductModel: Product,
    SlipModel: ShoppingSlip,
    OrderModel: Order,
    write: opts.write,
    batchSize: opts.batchSize,
    afterId: opts.afterId,
    reviewedIds: opts.reviewedIds
  });

  // Ensure no credentials are printed
  console.log(JSON.stringify(summary, null, 2));
  await mongoose.disconnect();
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error('[ERROR]', err.message);
    process.exit(1);
  });
}

module.exports = {
  CLASSIFICATION_STATES,
  classifyHistoricalProducts,
  generateHistoricalManualReviewReport,
  executeAuditBackfill,
  isLikelyProductionUri,
  parseCliArgs
};
