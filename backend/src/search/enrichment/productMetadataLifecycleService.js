'use strict';

/**
 * Product Search Metadata Lifecycle & Synchronization Service (Phase 2C.1)
 *
 * Bridges deterministic enrichment (`enrichmentService.js`) with merchant product write paths:
 * - Synchronous in-process enrichment on product creation (`POST /api/products`) with 0 extra DB trips.
 * - Classification-input change gating on `PATCH /api/products/:id` so stock/price/image/rating/soldCount
 *   mutations trigger ZERO enrichment calls.
 * - Two-step race-safe synchronization:
 *   Step 1: Operational update atomically sets `searchMeta.isStale = true` when prior metadata exists
 *           (protecting against crash recovery, out-of-order writers, or enrichment exceptions).
 *   Step 2: CAS `updateOne` writes new `searchMeta` conditioned on all classification-relevant fields,
 *           `catalogSource !== 'shopping_slip_internal'`, and non-protected `searchMeta` ownership.
 */

const {
  ENRICHMENT_VERSION,
  CLASSIFICATION_OUTCOMES,
  PLAN_ACTIONS,
  generateSearchMetadata,
  planProductEnrichment,
  buildEnrichmentFingerprint,
  validateExistingSearchMetaForIdempotency,
  isSearchMetadataStale,
  buildConditionalUpdateOperation,
  normalizeProductInput
} = require('./enrichmentService');
const { TAXONOMY_VERSION } = require('../taxonomy/taxonomyService');

const METADATA_LIFECYCLE_STATES = Object.freeze({
  MISSING: 'MISSING',
  CURRENT: 'CURRENT',
  STALE: 'STALE',
  INVALID: 'INVALID',
  PROTECTED: 'PROTECTED',
  AMBIGUOUS: 'AMBIGUOUS',
  UNCLASSIFIED: 'UNCLASSIFIED',
  INTERNAL_SKIPPED: 'INTERNAL_SKIPPED'
});

const CLASSIFICATION_RELEVANT_FIELDS = Object.freeze([
  'name',
  'description',
  'category',
  'unit',
  'brand',
  'variants',
  'colorVariants'
]);

const PROTECTED_PROVENANCE_SOURCES = Object.freeze([
  'manual_review',
  'merchant_provided',
  'ai_assisted'
]);

const ALLOWED_SEARCH_META_KEYS = new Set([
  'taxonomyIds',
  'primaryTaxonomyId',
  'brand',
  'productType',
  'aliases',
  'tags',
  'attributes',
  'taxonomyVersion',
  'enrichmentVersion',
  'inputFingerprint',
  'source',
  'confidence',
  'isManuallyVerified',
  'isStale',
  'staleReason',
  'updatedAt'
]);

/**
 * Validates server-generated searchMeta against schema bounds, allowlisted keys,
 * cross-field taxonomy invariants, and provenance before ANY Product persistence call.
 * (Mongoose `updateOne(..., { runValidators: true })` does not guarantee cross-field subdoc checks.)
 */
function validateGeneratedSearchMetaForPersistence(meta) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    return { valid: false, reason: 'searchMeta must be a plain object' };
  }
  for (const key of Object.keys(meta)) {
    if (!ALLOWED_SEARCH_META_KEYS.has(key)) {
      return { valid: false, reason: `Unsupported searchMeta field '${key}'` };
    }
  }
  const baseCheck = validateExistingSearchMetaForIdempotency(meta);
  if (!baseCheck.valid) return baseCheck;
  if (meta.isManuallyVerified !== undefined && typeof meta.isManuallyVerified !== 'boolean') {
    return { valid: false, reason: 'searchMeta.isManuallyVerified must be a boolean' };
  }
  if (meta.isStale !== undefined && typeof meta.isStale !== 'boolean') {
    return { valid: false, reason: 'searchMeta.isStale must be a boolean' };
  }
  if (meta.staleReason !== undefined && (typeof meta.staleReason !== 'string' || meta.staleReason.length > 160)) {
    return { valid: false, reason: 'searchMeta.staleReason must be a string <= 160 chars' };
  }
  if (meta.brand !== undefined && (typeof meta.brand !== 'string' || meta.brand.length > 80)) {
    return { valid: false, reason: 'searchMeta.brand must be a string <= 80 chars' };
  }
  if (meta.productType !== undefined && (typeof meta.productType !== 'string' || meta.productType.length > 80)) {
    return { valid: false, reason: 'searchMeta.productType must be a string <= 80 chars' };
  }
  if (meta.attributes !== undefined) {
    if (!Array.isArray(meta.attributes) || meta.attributes.length > 12) {
      return { valid: false, reason: 'searchMeta.attributes must be an array <= 12 entries' };
    }
    for (const attr of meta.attributes) {
      if (!attr || typeof attr !== 'object' || typeof attr.key !== 'string' || typeof attr.value !== 'string' || !attr.key.trim() || !attr.value.trim()) {
        return { valid: false, reason: 'searchMeta.attributes entries require non-empty string key and value' };
      }
    }
  }
  return { valid: true, reason: null };
}

function isProtectedMetadataSource(meta) {
  if (!meta || typeof meta !== 'object') return false;
  if (meta.isManuallyVerified === true) return true;
  if (meta.source && PROTECTED_PROVENANCE_SOURCES.includes(meta.source)) return true;
  if (meta.source && meta.source !== 'deterministic_enrichment') return true;
  return false;
}

function logLifecycleEvent(logger, level, payload) {
  if (logger && typeof logger[level] === 'function') {
    logger[level](payload);
  }
}

/**
 * Derives authoritative metadata lifecycle state strictly from existing fields without redundant persisted columns.
 */
function deriveMetadataLifecycleState(product = {}) {
  if (!product || typeof product !== 'object') {
    return {
      lifecycleState: METADATA_LIFECYCLE_STATES.MISSING,
      ownership: 'none',
      isProtected: false,
      isManuallyVerified: false,
      needsManualReview: false,
      freshness: 'missing',
      validity: { valid: false, reason: 'No product supplied' },
      classificationOutcome: null,
      currentFingerprint: null
    };
  }

  if (product.catalogSource === 'shopping_slip_internal') {
    return {
      lifecycleState: METADATA_LIFECYCLE_STATES.INTERNAL_SKIPPED,
      ownership: 'internal',
      isProtected: false,
      isManuallyVerified: false,
      needsManualReview: false,
      freshness: 'skipped',
      validity: { valid: true, reason: 'shopping_slip_internal' },
      classificationOutcome: CLASSIFICATION_OUTCOMES.SKIPPED_INTERNAL,
      currentFingerprint: null
    };
  }

  const meta = product.searchMeta || null;
  const currentFingerprint = buildEnrichmentFingerprint(product);

  if (!meta) {
    const preview = planProductEnrichment(product);
    return {
      lifecycleState: preview.outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS
        ? METADATA_LIFECYCLE_STATES.AMBIGUOUS
        : METADATA_LIFECYCLE_STATES.MISSING,
      ownership: 'none',
      isProtected: false,
      isManuallyVerified: false,
      needsManualReview: preview.outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS,
      freshness: 'missing',
      validity: { valid: false, reason: 'Missing searchMeta' },
      classificationOutcome: preview.outcome,
      currentFingerprint
    };
  }

  const isProtected = isProtectedMetadataSource(meta);
  const ownership = isProtected ? (meta.source || 'protected') : 'deterministic_enrichment';
  const validity = validateExistingSearchMetaForIdempotency(meta);
  const staleCheck = isSearchMetadataStale(product);

  if (!validity.valid) {
    return {
      lifecycleState: METADATA_LIFECYCLE_STATES.INVALID,
      ownership,
      isProtected,
      isManuallyVerified: meta.isManuallyVerified === true,
      needsManualReview: isProtected,
      freshness: 'invalid',
      validity,
      classificationOutcome: null,
      currentFingerprint
    };
  }

  if (staleCheck.isStale) {
    return {
      lifecycleState: METADATA_LIFECYCLE_STATES.STALE,
      ownership,
      isProtected,
      isManuallyVerified: meta.isManuallyVerified === true,
      needsManualReview: true,
      freshness: 'stale',
      staleReason: staleCheck.reason,
      validity,
      classificationOutcome: meta.primaryTaxonomyId === 'unclassified.unknown'
        ? CLASSIFICATION_OUTCOMES.UNCLASSIFIED
        : CLASSIFICATION_OUTCOMES.CLASSIFIED,
      currentFingerprint
    };
  }

  if (isProtected) {
    return {
      lifecycleState: METADATA_LIFECYCLE_STATES.PROTECTED,
      ownership,
      isProtected: true,
      isManuallyVerified: meta.isManuallyVerified === true,
      needsManualReview: false,
      freshness: 'current',
      validity,
      classificationOutcome: meta.primaryTaxonomyId === 'unclassified.unknown'
        ? CLASSIFICATION_OUTCOMES.UNCLASSIFIED
        : CLASSIFICATION_OUTCOMES.CLASSIFIED,
      currentFingerprint
    };
  }

  if (meta.primaryTaxonomyId === 'unclassified.unknown') {
    return {
      lifecycleState: METADATA_LIFECYCLE_STATES.UNCLASSIFIED,
      ownership,
      isProtected: false,
      isManuallyVerified: false,
      needsManualReview: false,
      freshness: 'current',
      validity,
      classificationOutcome: CLASSIFICATION_OUTCOMES.UNCLASSIFIED,
      currentFingerprint
    };
  }

  return {
    lifecycleState: METADATA_LIFECYCLE_STATES.CURRENT,
    ownership,
    isProtected: false,
    isManuallyVerified: false,
    needsManualReview: false,
    freshness: 'current',
    validity,
    classificationOutcome: (meta.taxonomyIds && meta.taxonomyIds.length > 1)
      ? CLASSIFICATION_OUTCOMES.MULTI_CATEGORY
      : CLASSIFICATION_OUTCOMES.CLASSIFIED,
    currentFingerprint
  };
}

/**
 * Checks whether an incoming partial product update alters any classification-relevant input.
 * Price-only, stock-only, image-only, availability-only, soldCount, and rating edits return `changed: false`
 * without invoking the classifier.
 */
function hasClassificationInputChanged(prevProduct = {}, incomingPayload = {}) {
  const keys = incomingPayload && typeof incomingPayload === 'object' ? Object.keys(incomingPayload) : [];
  const touchesRelevantKey = keys.some((k) => CLASSIFICATION_RELEVANT_FIELDS.includes(k));
  if (!touchesRelevantKey) {
    return {
      changed: false,
      touchesRelevantKey: false,
      prevFingerprint: null,
      nextFingerprint: null,
      mergedSnapshot: null
    };
  }

  const prevPlain = typeof prevProduct.toObject === 'function' ? prevProduct.toObject() : { ...prevProduct };
  const mergedSnapshot = {
    ...prevPlain,
    ...incomingPayload
  };

  const prevFingerprint = buildEnrichmentFingerprint(prevPlain);
  const nextFingerprint = buildEnrichmentFingerprint(mergedSnapshot);

  return {
    changed: prevFingerprint !== nextFingerprint,
    touchesRelevantKey: true,
    prevFingerprint,
    nextFingerprint,
    mergedSnapshot
  };
}

/**
 * Prepares synchronous `searchMeta` for validated product creation (`POST /api/products`).
 * Zero extra database queries; safely absorbs enrichment exceptions without blocking product creation.
 */
function prepareProductCreationMetadata(productData, options = {}) {
  const t0 = Date.now();
  const { clock = () => new Date(), logger = null, enricherFn = generateSearchMetadata } = options;

  if (!productData || productData.catalogSource === 'shopping_slip_internal') {
    return {
      outcome: METADATA_LIFECYCLE_STATES.INTERNAL_SKIPPED,
      searchMeta: undefined,
      enriched: false,
      durationMs: Date.now() - t0
    };
  }

  try {
    const generated = enricherFn(productData, { now: clock() });
    const { searchMeta, classification } = generated;

    if (classification.outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS || !searchMeta) {
      logLifecycleEvent(logger, 'info', {
        event: 'product_create_metadata_abstained',
        outcome: classification?.outcome || METADATA_LIFECYCLE_STATES.AMBIGUOUS,
        enrichmentVersion: ENRICHMENT_VERSION,
        durationMs: Date.now() - t0
      });
      return {
        outcome: METADATA_LIFECYCLE_STATES.AMBIGUOUS,
        searchMeta: undefined,
        enriched: false,
        classification,
        durationMs: Date.now() - t0
      };
    }

    const cleanMeta = {
      ...searchMeta,
      isStale: false
    };
    const metaCheck = validateGeneratedSearchMetaForPersistence(cleanMeta);
    if (!metaCheck.valid) {
      throw new Error(`Invalid generated searchMeta: ${metaCheck.reason}`);
    }
    productData.searchMeta = cleanMeta;

    const finalState = classification.outcome === CLASSIFICATION_OUTCOMES.UNCLASSIFIED
      ? METADATA_LIFECYCLE_STATES.UNCLASSIFIED
      : METADATA_LIFECYCLE_STATES.CURRENT;

    logLifecycleEvent(logger, 'info', {
      event: 'product_create_metadata_synced',
      outcome: finalState,
      enrichmentVersion: ENRICHMENT_VERSION,
      taxonomyVersion: TAXONOMY_VERSION,
      durationMs: Date.now() - t0
    });

    return {
      outcome: finalState,
      searchMeta: cleanMeta,
      enriched: true,
      classification,
      durationMs: Date.now() - t0
    };
  } catch (err) {
    delete productData.searchMeta;
    logLifecycleEvent(logger, 'warn', {
      event: 'product_create_metadata_error',
      outcome: 'ENRICHMENT_ERROR',
      enrichmentVersion: ENRICHMENT_VERSION,
      durationMs: Date.now() - t0,
      errorMessage: err?.message || 'Unknown enrichment error'
    });
    return {
      outcome: 'ENRICHMENT_ERROR',
      searchMeta: undefined,
      enriched: false,
      error: err?.message || 'Enrichment failed cleanly',
      durationMs: Date.now() - t0
    };
  }
}

/**
 * Prepares operational update payload with immediate atomic staleness protection
 * on classification-relevant edits (`PATCH /api/products/:id`).
 */
function prepareProductUpdateLifecycle({ existingProduct, updatePayload }) {
  const operationalPatch = { ...(updatePayload || {}) };

  if (!existingProduct || existingProduct.catalogSource === 'shopping_slip_internal') {
    return {
      action: 'INTERNAL_SKIPPED',
      classificationChanged: false,
      requiresPostSync: false,
      operationalPatch
    };
  }

  const change = hasClassificationInputChanged(existingProduct, operationalPatch);
  const existingMeta = existingProduct.searchMeta || null;
  const hasExistingMeta = Boolean(existingMeta);
  const isProtected = isProtectedMetadataSource(existingMeta);

  // Price-only, stock-only, image-only, availability-only edits MUST NOT trigger enrichment
  if (!change.touchesRelevantKey) {
    return {
      action: 'NO_OP_UNRELATED_EDIT',
      classificationChanged: false,
      requiresPostSync: false,
      operationalPatch
    };
  }

  const needsInitialOrRepair = !hasExistingMeta ||
    !validateExistingSearchMetaForIdempotency(existingMeta).valid ||
    existingMeta.isStale === true;

  if (!change.changed && !needsInitialOrRepair) {
    return {
      action: 'NO_OP_FINGERPRINT_UNCHANGED',
      classificationChanged: false,
      requiresPostSync: false,
      operationalPatch
    };
  }

  // Protected metadata must NEVER be overwritten; preserve all protected fields and mark stale atomically
  if (isProtected) {
    operationalPatch['searchMeta.isStale'] = true;
    operationalPatch['searchMeta.staleReason'] = change.changed
      ? 'Classification inputs changed after protected verification'
      : (existingMeta.staleReason || 'Protected metadata requires manual verification review');
    return {
      action: 'PROTECTED_MARKED_STALE',
      classificationChanged: change.changed,
      requiresPostSync: false,
      operationalPatch
    };
  }

  // Step 1 Crash/Race Safety: if automatic metadata already existed, atomically invalidate its freshness
  // alongside the operational write so old taxonomy cannot remain trusted on crash or failure.
  if (hasExistingMeta) {
    operationalPatch['searchMeta.isStale'] = true;
    operationalPatch['searchMeta.staleReason'] = 'Pending synchronization after catalog update';
  }

  return {
    action: 'SYNC_REQUIRED',
    classificationChanged: change.changed,
    requiresPostSync: true,
    operationalPatch
  };
}

/**
 * Executes Step 2 compare-and-set metadata synchronization against the persisted post-update snapshot.
 * Never overwrites stock, prices, variants, internal products, or concurrently verified manual metadata.
 */
async function executePostUpdateMetadataSync({ ProductModel, persistedProduct, options = {} }) {
  const t0 = Date.now();
  const { clock = () => new Date(), logger = null, plannerFn = planProductEnrichment } = options;

  if (!ProductModel || !persistedProduct) {
    return { outcome: 'INVALID_ARGS', casApplied: false, casConflictCount: 0, durationMs: Date.now() - t0 };
  }

  if (persistedProduct.catalogSource === 'shopping_slip_internal') {
    return { outcome: 'INTERNAL_SKIPPED', casApplied: false, casConflictCount: 0, durationMs: Date.now() - t0 };
  }

  if (isProtectedMetadataSource(persistedProduct.searchMeta)) {
    return { outcome: 'PROTECTED_SKIPPED', casApplied: false, casConflictCount: 0, durationMs: Date.now() - t0 };
  }

  let plan;
  try {
    plan = plannerFn(persistedProduct, { clock, forceRecompute: true });
  } catch (err) {
    logLifecycleEvent(logger, 'warn', {
      event: 'product_update_enrichment_error',
      outcome: 'ENRICHMENT_ERROR',
      productId: String(persistedProduct._id || ''),
      enrichmentVersion: ENRICHMENT_VERSION,
      durationMs: Date.now() - t0,
      errorMessage: err?.message || 'Enrichment failed cleanly'
    });
    return {
      outcome: 'ENRICHMENT_ERROR',
      casApplied: false,
      casConflictCount: 0,
      error: err?.message || 'Enrichment failed',
      durationMs: Date.now() - t0
    };
  }

  const buildSnapshotCasFilter = (prod) => {
    const filter = {
      _id: prod._id,
      catalogSource: { $ne: 'shopping_slip_internal' },
      name: prod.name,
      category: prod.category,
      'searchMeta.isManuallyVerified': { $ne: true },
      'searchMeta.source': { $nin: Array.from(PROTECTED_PROVENANCE_SOURCES) }
    };
    filter.description = prod.description !== undefined ? prod.description : { $in: [undefined, null, ''] };
    filter.unit = prod.unit !== undefined ? prod.unit : { $in: [undefined, null] };
    filter.brand = prod.brand !== undefined ? prod.brand : { $exists: false };

    if (Array.isArray(prod.variants)) {
      filter.variants = { $size: prod.variants.length };
      prod.variants.forEach((v, idx) => {
        if (v && v.label !== undefined) filter[`variants.${idx}.label`] = v.label;
      });
    } else {
      filter.variants = { $exists: false };
    }

    if (Array.isArray(prod.colorVariants)) {
      filter.colorVariants = { $size: prod.colorVariants.length };
      prod.colorVariants.forEach((cv, idx) => {
        if (cv && cv.colorName !== undefined) filter[`colorVariants.${idx}.colorName`] = cv.colorName;
      });
    } else {
      filter.colorVariants = { $exists: false };
    }
    if (prod.searchMeta && typeof prod.searchMeta === 'object') {
      if (prod.searchMeta.updatedAt) {
        const d = prod.searchMeta.updatedAt instanceof Date ? prod.searchMeta.updatedAt : new Date(prod.searchMeta.updatedAt);
        if (!Number.isNaN(d.getTime())) filter['searchMeta.updatedAt'] = d;
      }
      if (prod.searchMeta.inputFingerprint) {
        filter['searchMeta.inputFingerprint'] = prod.searchMeta.inputFingerprint;
      }
    }
    return filter;
  };

  // Ambiguous OR formerly classified becoming unclassifiable: do NOT overwrite with guessed taxonomy; mark prior searchMeta stale cleanly via CAS
  if (plan.outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS || plan.action === PLAN_ACTIONS.REVIEW_REQUIRED) {
    if (!persistedProduct.searchMeta) {
      logLifecycleEvent(logger, 'info', {
        event: 'product_update_ambiguous_abstained',
        outcome: classificationOutcomeForLog(plan),
        productId: String(persistedProduct._id || ''),
        enrichmentVersion: ENRICHMENT_VERSION,
        durationMs: Date.now() - t0
      });
      return {
        outcome: plan.outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS ? METADATA_LIFECYCLE_STATES.AMBIGUOUS : 'REVIEW_REQUIRED',
        casApplied: false,
        casConflictCount: 0,
        durationMs: Date.now() - t0
      };
    }
    const filter = buildSnapshotCasFilter(persistedProduct);
    const update = {
      $set: {
        'searchMeta.isStale': true,
        'searchMeta.staleReason': String(plan.reason || 'Product requires review after catalog edit').slice(0, 155)
      }
    };
    const res = await ProductModel.updateOne(filter, update);
    const modified = Number(res?.modifiedCount ?? res?.nModified ?? 0);
    return {
      outcome: modified > 0 ? (plan.action === PLAN_ACTIONS.REVIEW_REQUIRED ? 'REVIEW_REQUIRED_STALE' : 'AMBIGUOUS_MARKED_STALE') : 'CAS_CONFLICT_SKIPPED',
      casApplied: modified > 0,
      casConflictCount: modified === 0 ? 1 : 0,
      durationMs: Date.now() - t0
    };
  }

  // Handle CLASSIFIED, MULTI_CATEGORY, or UNCLASSIFIED (with valid unclassified.unknown baseline)
  if (plan.proposedMeta) {
    const cleanMeta = { ...plan.proposedMeta, isStale: false };
    delete cleanMeta.staleReason;
    const metaCheck = validateGeneratedSearchMetaForPersistence(cleanMeta);
    if (!metaCheck.valid) {
      logLifecycleEvent(logger, 'warn', {
        event: 'product_update_invalid_generated_meta',
        outcome: 'INVALID_GENERATED_METADATA',
        productId: String(persistedProduct._id || ''),
        errorMessage: metaCheck.reason,
        durationMs: Date.now() - t0
      });
      return {
        outcome: 'INVALID_GENERATED_METADATA',
        casApplied: false,
        casConflictCount: 0,
        error: metaCheck.reason,
        durationMs: Date.now() - t0
      };
    }
    // Reuse enrichmentService CAS builder if action is CREATE/UPDATE; build equivalent CAS filter for UNCLASSIFIED too
    const casOp = buildConditionalUpdateOperation(persistedProduct, {
      ...plan,
      action: plan.action === PLAN_ACTIONS.SKIP_UNCLASSIFIED ? PLAN_ACTIONS.CREATE_METADATA : plan.action,
      proposedMeta: cleanMeta
    });

    if (!casOp) {
      const filter = buildSnapshotCasFilter(persistedProduct);
      const res = await ProductModel.updateOne(filter, { $set: { searchMeta: cleanMeta } }, { runValidators: true });
      const modified = Number(res?.modifiedCount ?? res?.nModified ?? 0);
      return {
        outcome: modified > 0 ? 'SYNCED_UNCLASSIFIED' : 'CAS_CONFLICT_SKIPPED',
        casApplied: modified > 0,
        casConflictCount: modified === 0 ? 1 : 0,
        searchMeta: modified > 0 ? cleanMeta : null,
        durationMs: Date.now() - t0
      };
    }

    casOp.update = { $set: { searchMeta: cleanMeta } };
    const res = await ProductModel.updateOne(casOp.filter, casOp.update, { runValidators: true });
    const modified = Number(res?.modifiedCount ?? res?.nModified ?? 0);

    logLifecycleEvent(logger, 'info', {
      event: modified > 0 ? 'product_update_cas_synced' : 'product_update_cas_conflict',
      outcome: modified > 0 ? plan.outcome : 'CAS_CONFLICT_SKIPPED',
      productId: String(persistedProduct._id || ''),
      enrichmentVersion: ENRICHMENT_VERSION,
      casConflictCount: modified === 0 ? 1 : 0,
      durationMs: Date.now() - t0
    });

    return {
      outcome: modified > 0
        ? (plan.outcome === CLASSIFICATION_OUTCOMES.UNCLASSIFIED ? METADATA_LIFECYCLE_STATES.UNCLASSIFIED : METADATA_LIFECYCLE_STATES.CURRENT)
        : 'CAS_CONFLICT_SKIPPED',
      casApplied: modified > 0,
      casConflictCount: modified === 0 ? 1 : 0,
      searchMeta: modified > 0 ? cleanMeta : null,
      durationMs: Date.now() - t0
    };
  }

  return {
    outcome: 'NO_CHANGE',
    casApplied: false,
    casConflictCount: 0,
    durationMs: Date.now() - t0
  };
}

function classificationOutcomeForLog(plan) {
  return plan?.outcome || METADATA_LIFECYCLE_STATES.AMBIGUOUS;
}

module.exports = {
  METADATA_LIFECYCLE_STATES,
  CLASSIFICATION_RELEVANT_FIELDS,
  PROTECTED_PROVENANCE_SOURCES,
  ALLOWED_SEARCH_META_KEYS,
  isProtectedMetadataSource,
  validateGeneratedSearchMetaForPersistence,
  deriveMetadataLifecycleState,
  hasClassificationInputChanged,
  prepareProductCreationMetadata,
  prepareProductUpdateLifecycle,
  executePostUpdateMetadataSync
};
