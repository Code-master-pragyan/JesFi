'use strict';

/**
 * JesFi Phase 3.1 — Strictly Read-Only Catalog Search Readiness Audit Utility
 *
 * Safety Guarantees:
 * - ZERO database writes, ZERO index creation, ZERO schema migrations.
 * - Reuses verified deterministic taxonomy, enrichment, lifecycle & historical audit modules.
 * - Bounded cursor scans (.batchSize, .maxTimeMS, projection omitting wholesalePrice/costPrice).
 * - Never exports customer PII, phone numbers, coordinates, wholesale/cost/margin prices,
 *   or connection string credentials.
 * - Direct CLI connections stay locked behind explicit `--allow-read-only-connect --confirm-db=<name>`
 *   and `--use-env-uri` flags (never auto-connecting on import or bare execution).
 */

const { performance } = require('perf_hooks');
const crypto = require('crypto');
const mongoose = require('mongoose');

const {
  CLASSIFICATION_OUTCOMES,
  generateSearchMetadata,
  validateExistingSearchMetaForIdempotency,
  isSearchMetadataStale
} = require('../src/search/enrichment/enrichmentService');
const { TAXONOMY_VERSION } = require('../src/search/taxonomy/taxonomyService');
const {
  METADATA_LIFECYCLE_STATES,
  isProtectedMetadataSource
} = require('../src/search/enrichment/productMetadataLifecycleService');
const {
  buildPurchasableOptions
} = require('../src/search/retrieval/variantConstraintEvaluator');
const {
  CLASSIFICATION_STATES,
  classifyHistoricalProducts
} = require('./audit-shopping-slip-products');

const STAGE_STATUS = Object.freeze({
  COMPLETE: 'COMPLETE',
  PARTIAL_TIMEOUT: 'PARTIAL_TIMEOUT',
  PARTIAL_TRUNCATED: 'PARTIAL_TRUNCATED',
  FAILED: 'FAILED',
  SKIPPED: 'SKIPPED',
  BLOCKED_BY_DEPENDENCY: 'BLOCKED_BY_DEPENDENCY'
});

const DEFAULT_STAGE_DEADLINES_MS = Object.freeze({
  productScan: 20000,
  parentScope: 10000,
  classificationDiagnostics: 5000,
  historicalSlipAudit: 15000
});

const DEFAULT_HISTORICAL_LIMITS = Object.freeze({
  MAX_SLIPS_SCANNED: 10000,
  MAX_UNIQUE_SLIP_ORDERS: 5000,
  ORDER_CHUNK_SIZE: 200,
  MAX_ORDERS_SCANNED: 10000,
  MAX_ORDER_ITEMS_PROCESSED: 50000,
  MAX_CANDIDATE_PRODUCTS: 5000,
  MAX_REGULAR_OVERLAP_SUSPECTS: 500,
  MAX_TOTAL_QUERIES: 50,
  MAX_BUFFERED_RECORDS: 5000
});

const AUDIT_BUDGET_BOUNDS = Object.freeze({
  BATCH_SIZE: Object.freeze({ min: 10, max: 1000 }),
  MAX_SCAN_DOCS: Object.freeze({ min: 1, max: 25000 }),
  QUERY_MAX_TIME_MS: Object.freeze({ min: 500, max: 60000 }),
  STAGE_DEADLINE_MS: Object.freeze({ min: 500, max: 120000 }),
  OVERALL_DEADLINE_MS: Object.freeze({ min: 1000, max: 180000 }),
  CONNECT_TIMEOUT_MS: Object.freeze({ min: 1000, max: 30000 }),
  SERVER_SELECTION_TIMEOUT_MS: Object.freeze({ min: 1000, max: 30000 }),
  SOCKET_TIMEOUT_MS: Object.freeze({ min: 2000, max: 60000 }),
  MAX_CONNECT_RETRIES: Object.freeze({ min: 0, max: 2 })
});

const DEFAULT_AUDIT_BUDGETS = Object.freeze({
  BATCH_SIZE: 100,
  MAX_SCAN_DOCS: 5000,
  QUERY_MAX_TIME_MS: 10000,
  OVERALL_DEADLINE_MS: 45000,
  STAGE_DEADLINE_MS: DEFAULT_STAGE_DEADLINES_MS,
  HISTORICAL_LIMITS: DEFAULT_HISTORICAL_LIMITS,
  MAX_ISSUE_SAMPLES: 50,
  CLASSIFICATION_GAP_LIMIT_DEFAULT: 300,
  CLASSIFICATION_GAP_LIMIT_MAX: 1000
});

function defaultMonotonicNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function assertBoundedPositiveNumber(val, label, maxAllowed) {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0 || val > maxAllowed) {
    throw new Error(`[ReadOnlyAuditConfig] Invalid budget '${label}': expected finite number in (0, ${maxAllowed}], received ${val}.`);
  }
}

function validateProgrammaticBudgets(cfg) {
  assertBoundedPositiveNumber(cfg.BATCH_SIZE, 'BATCH_SIZE', AUDIT_BUDGET_BOUNDS.BATCH_SIZE.max);
  assertBoundedPositiveNumber(cfg.MAX_SCAN_DOCS, 'MAX_SCAN_DOCS', AUDIT_BUDGET_BOUNDS.MAX_SCAN_DOCS.max);
  assertBoundedPositiveNumber(cfg.QUERY_MAX_TIME_MS, 'QUERY_MAX_TIME_MS', AUDIT_BUDGET_BOUNDS.QUERY_MAX_TIME_MS.max);
  assertBoundedPositiveNumber(cfg.OVERALL_DEADLINE_MS, 'OVERALL_DEADLINE_MS', AUDIT_BUDGET_BOUNDS.OVERALL_DEADLINE_MS.max);
  for (const [k, v] of Object.entries(cfg.STAGE_DEADLINE_MS || {})) {
    assertBoundedPositiveNumber(v, `STAGE_DEADLINE_MS.${k}`, AUDIT_BUDGET_BOUNDS.STAGE_DEADLINE_MS.max);
  }
}

const READ_ONLY_PRODUCT_PROJECTION =
  '_id shop town name category description unit brand retailPrice price originalPrice stock ' +
  'variants.label variants.price variants.stock ' +
  'defaultColorName colorVariants.colorName colorVariants.price colorVariants.stock ' +
  'colorVariants.variants.label colorVariants.variants.price colorVariants.variants.stock ' +
  'isAvailable catalogSource searchMeta isInternalSlipGenerated legacyCatalogSource updatedAt';

const REQUIRED_AUDIT_PROJECTION_FIELDS = Object.freeze([
  '_id', 'shop', 'town', 'name', 'category', 'description', 'unit', 'brand',
  'retailPrice', 'price', 'stock',
  'variants.label', 'variants.price', 'variants.stock',
  'colorVariants.colorName', 'colorVariants.price', 'colorVariants.stock',
  'colorVariants.variants.label', 'colorVariants.variants.price', 'colorVariants.variants.stock',
  'isAvailable', 'catalogSource', 'searchMeta'
]);

const FORBIDDEN_AUDIT_PROJECTION_FIELDS = Object.freeze([
  'wholesalePrice',
  'costPrice'
]);

const PERMITTED_READ_METHODS = new Set([
  'find',
  'findOne',
  'countDocuments',
  'estimatedDocumentCount',
  'distinct',
  'aggregate'
]);

const FORBIDDEN_WRITE_METHODS = new Set([
  'save',
  'create',
  'insertOne',
  'insertMany',
  '$__insertMany',
  'updateOne',
  'updateMany',
  'replaceOne',
  'findOneAndUpdate',
  'findOneAndReplace',
  'findOneAndDelete',
  'findByIdAndUpdate',
  'findByIdAndDelete',
  'deleteOne',
  'deleteMany',
  'bulkWrite',
  'bulkSave',
  'buildBulkWriteOperations',
  'createIndexes',
  'syncIndexes',
  'ensureIndexes',
  'cleanIndexes',
  'createSearchIndex',
  'createSearchIndexes',
  'updateSearchIndex',
  'dropSearchIndex',
  'createCollection',
  'drop',
  'dropCollection',
  'renameCollection',
  'init',
  'useConnection',
  '$__updateConnection',
  'discriminator',
  'compile',
  'recompileSchema',
  'startSession',
  'watch'
]);

const FORBIDDEN_INDIRECT_MODEL_PROPS = new Set([
  'collection',
  'db',
  'base',
  'prototype',
  'schema',
  'mongooseCollection',
  'clientEncryption',
  'models'
]);

const PERMITTED_QUERY_METHODS = new Set([
  'sort',
  'select',
  'projection',
  'batchSize',
  'maxTimeMS',
  'limit',
  'skip',
  'lean',
  'populate',
  'collation',
  'hint',
  'read',
  'allowDiskUse',
  'where',
  'equals',
  'in',
  'nin',
  'ne',
  'gt',
  'gte',
  'lt',
  'lte',
  'regex',
  'exists',
  'and',
  'or',
  'nor',
  'slice',
  'clone',
  'getFilter',
  'getQuery',
  'getOptions',
  'cursor',
  'exec',
  'then',
  'catch',
  'finally',
  'toString',
  'inspect'
]);

const FORBIDDEN_QUERY_METHODS = new Set([
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
  'replaceOne',
  'findOneAndUpdate',
  'findOneAndReplace',
  'findOneAndDelete',
  'findByIdAndUpdate',
  'findByIdAndDelete',
  '_updateOne',
  '_updateMany',
  '_deleteOne',
  '_deleteMany',
  '_replaceOne',
  '_findOneAndUpdate',
  '_findOneAndReplace',
  '_findOneAndDelete',
  '_updateForExec',
  '_castUpdate',
  '_mergeUpdate',
  'setUpdate',
  'writeConcern',
  'w',
  'j',
  'merge'
]);

const FORBIDDEN_QUERY_PROPS = new Set([
  'model',
  'mongooseCollection',
  'collection',
  '_collection',
  'schema'
]);

const GUARDED_MODEL_PROXIES = new WeakSet();

function validateAuditProjectionCompleteness(projectionSpec = READ_ONLY_PRODUCT_PROJECTION) {
  const tokens = new Set(String(projectionSpec || '').trim().split(/\s+/).filter(Boolean));
  const missing = REQUIRED_AUDIT_PROJECTION_FIELDS.filter((f) => !tokens.has(f));
  const leakedSensitive = FORBIDDEN_AUDIT_PROJECTION_FIELDS.filter((f) => tokens.has(f));
  if (missing.length > 0) {
    throw new Error(`[ReadOnlyAuditProjection] Missing required classification/fingerprint fields: ${missing.join(', ')}`);
  }
  if (leakedSensitive.length > 0) {
    throw new Error(`[ReadOnlyAuditProjection] Forbidden sensitive pricing fields in projection: ${leakedSensitive.join(', ')}`);
  }
  return true;
}

function validateAggregatePipelineReadOnly(pipeline) {
  if (!Array.isArray(pipeline)) {
    throw new Error('[ReadOnlyGuard] aggregate pipeline must be an array.');
  }
  const inspectStages = (stages) => {
    for (const stage of stages) {
      if (!stage || typeof stage !== 'object') continue;
      if ('$out' in stage) {
        throw new Error('[ReadOnlyGuard] Forbidden aggregation stage: $out is not permitted in read-only audit.');
      }
      if ('$merge' in stage) {
        throw new Error('[ReadOnlyGuard] Forbidden aggregation stage: $merge is not permitted in read-only audit.');
      }
      if (stage.$lookup && Array.isArray(stage.$lookup.pipeline)) {
        inspectStages(stage.$lookup.pipeline);
      }
      if (stage.$unionWith && Array.isArray(stage.$unionWith.pipeline)) {
        inspectStages(stage.$unionWith.pipeline);
      }
      if (stage.$facet && typeof stage.$facet === 'object') {
        for (const branch of Object.values(stage.$facet)) {
          if (Array.isArray(branch)) inspectStages(branch);
        }
      }
    }
  };
  inspectStages(pipeline);
  return true;
}

function clonePipelineDeep(pipeline) {
  if (!Array.isArray(pipeline)) return pipeline;
  return JSON.parse(JSON.stringify(pipeline));
}

function createReadOnlyQueryGuard(queryTarget, label = 'Model') {
  if (!queryTarget || typeof queryTarget !== 'object') return queryTarget;
  const proxy = new Proxy(queryTarget, {
    set(_t, prop) {
      throw new Error(`[ReadOnlyGuard] Mutation of read-only '${label}' query property '${String(prop)}' is forbidden.`);
    },
    defineProperty(_t, prop) {
      throw new Error(`[ReadOnlyGuard] Defining property '${String(prop)}' on read-only '${label}' query is forbidden.`);
    },
    deleteProperty(_t, prop) {
      throw new Error(`[ReadOnlyGuard] Deleting property '${String(prop)}' on read-only '${label}' query is forbidden.`);
    },
    get(target, prop, receiver) {
      if (typeof prop === 'symbol') {
        const symVal = Reflect.get(target, prop, target);
        return typeof symVal === 'function' ? symVal.bind(target) : symVal;
      }
      if (FORBIDDEN_QUERY_PROPS.has(prop)) {
        throw new Error(`[ReadOnlyGuard] Indirect raw query interface '${prop}' blocked on read-only '${label}'.`);
      }
      if (FORBIDDEN_QUERY_METHODS.has(prop)) {
        return () => {
          throw new Error(`[ReadOnlyGuard] Forbidden query write operation '${prop}' attempted on read-only '${label}'.`);
        };
      }
      if (prop === 'op' || prop === 'options') {
        return Reflect.get(target, prop, target);
      }
      const val = Reflect.get(target, prop, receiver);
      if (typeof val === 'function') {
        if (!PERMITTED_QUERY_METHODS.has(prop)) {
          return () => {
            throw new Error(`[ReadOnlyGuard] Unapproved query operation '${prop}' blocked on read-only '${label}'.`);
          };
        }
        return (...args) => {
          const res = val.apply(target, args);
          if (res === target) return proxy;
          if (prop === 'clone' && res && typeof res === 'object') {
            return createReadOnlyQueryGuard(res, label);
          }
          return res;
        };
      }
      return val;
    }
  });
  return proxy;
}

function createReadOnlyAggregateGuard(aggTarget, label = 'Model') {
  if (!aggTarget || typeof aggTarget !== 'object') return aggTarget;
  const checkLivePipeline = () => {
    if (typeof aggTarget.pipeline === 'function') {
      validateAggregatePipelineReadOnly(aggTarget.pipeline());
    }
  };
  const proxy = new Proxy(aggTarget, {
    set(_t, prop) {
      throw new Error(`[ReadOnlyGuard] Mutation of read-only '${label}' aggregate property '${String(prop)}' is forbidden.`);
    },
    defineProperty(_t, prop) {
      throw new Error(`[ReadOnlyGuard] Defining property '${String(prop)}' on read-only '${label}' aggregate is forbidden.`);
    },
    deleteProperty(_t, prop) {
      throw new Error(`[ReadOnlyGuard] Deleting property '${String(prop)}' on read-only '${label}' aggregate is forbidden.`);
    },
    get(target, prop, receiver) {
      if (typeof prop === 'symbol') {
        const symVal = Reflect.get(target, prop, target);
        return typeof symVal === 'function' ? symVal.bind(target) : symVal;
      }
      if (prop === 'out') {
        return () => {
          throw new Error(`[ReadOnlyGuard] Forbidden aggregation write stage method '.out()' attempted on read-only '${label}'.`);
        };
      }
      if (prop === 'model') {
        throw new Error(`[ReadOnlyGuard] Indirect raw model access via aggregate.model() blocked on read-only '${label}'.`);
      }
      if (prop === 'pipeline') {
        return (...args) => {
          if (args.length > 0) {
            throw new Error(`[ReadOnlyGuard] Mutating aggregate.pipeline(args) blocked on read-only '${label}'.`);
          }
          const current = target.pipeline();
          validateAggregatePipelineReadOnly(current);
          return Object.freeze(clonePipelineDeep(current));
        };
      }
      if (prop === 'append') {
        return (...stages) => {
          validateAggregatePipelineReadOnly(stages);
          const cloned = clonePipelineDeep(stages);
          const res = target.append(...cloned);
          return res === target ? proxy : res;
        };
      }
      const val = Reflect.get(target, prop, receiver);
      if (typeof val === 'function') {
        const allowedAgg = new Set([
          'match', 'project', 'sort', 'limit', 'skip', 'group', 'unwind', 'count',
          'allowDiskUse', 'collation', 'hint', 'read', 'readConcern', 'option',
          'cursor', 'exec', 'explain', 'then', 'catch', 'finally', 'toString'
        ]);
        if (!allowedAgg.has(prop)) {
          return () => {
            throw new Error(`[ReadOnlyGuard] Unapproved aggregate operation '${prop}' blocked on read-only '${label}'.`);
          };
        }
        return (...args) => {
          if (prop === 'exec' || prop === 'cursor' || prop === 'explain' || prop === 'then') {
            checkLivePipeline();
          }
          const res = val.apply(target, args);
          return res === target ? proxy : res;
        };
      }
      return val;
    }
  });
  return proxy;
}

function createReadOnlyModelGuard(targetModel, label = 'Model') {
  if (GUARDED_MODEL_PROXIES.has(targetModel)) {
    return targetModel;
  }
  const validType = targetModel !== null && (typeof targetModel === 'object' || typeof targetModel === 'function');
  if (!validType || Array.isArray(targetModel) || typeof targetModel.find !== 'function') {
    throw new Error(`[ReadOnlyGuard] Invalid model target for ${label}.`);
  }

  const proxy = new Proxy(targetModel, {
    apply(_target, _thisArg, _args) {
      throw new Error(`[ReadOnlyGuard] Direct invocation of read-only '${label}' is forbidden.`);
    },
    construct(_target, _args, _newTarget) {
      throw new Error(`[ReadOnlyGuard] Instantiation of read-only '${label}' is forbidden.`);
    },
    set(_target, prop) {
      throw new Error(`[ReadOnlyGuard] Mutation of read-only '${label}' property '${String(prop)}' is forbidden.`);
    },
    defineProperty(_target, prop) {
      throw new Error(`[ReadOnlyGuard] Defining property '${String(prop)}' on read-only '${label}' is forbidden.`);
    },
    deleteProperty(_target, prop) {
      throw new Error(`[ReadOnlyGuard] Deleting property '${String(prop)}' on read-only '${label}' is forbidden.`);
    },
    get(target, prop, receiver) {
      if (typeof prop === 'symbol') {
        const symVal = Reflect.get(target, prop, target);
        return typeof symVal === 'function' ? symVal.bind(target) : symVal;
      }
      if (FORBIDDEN_INDIRECT_MODEL_PROPS.has(prop)) {
        throw new Error(`[ReadOnlyGuard] Indirect raw interface '${prop}' blocked on read-only '${label}'.`);
      }
      if (FORBIDDEN_WRITE_METHODS.has(prop)) {
        return () => {
          throw new Error(`[ReadOnlyGuard] Forbidden write/DDL operation '${prop}' attempted on read-only '${label}'.`);
        };
      }
      if (prop === 'aggregate') {
        return (pipeline, ...rest) => {
          validateAggregatePipelineReadOnly(pipeline);
          const clonedPipeline = clonePipelineDeep(pipeline);
          if (typeof target.aggregate !== 'function') {
            throw new Error(`[ReadOnlyGuard] aggregate() not supported on '${label}'.`);
          }
          const aggResult = target.aggregate(clonedPipeline, ...rest);
          if (aggResult && typeof aggResult === 'object' && (typeof aggResult.exec === 'function' || typeof aggResult.pipeline === 'function')) {
            return createReadOnlyAggregateGuard(aggResult, label);
          }
          return aggResult;
        };
      }
      if (prop === 'modelName') {
        return Reflect.get(target, prop, target);
      }
      const val = Reflect.get(target, prop, receiver);
      if (typeof val === 'function') {
        if (PERMITTED_READ_METHODS.has(prop)) {
          return (...args) => {
            const res = val.apply(target, args);
            if (res && typeof res === 'object' && (typeof res.cursor === 'function' || typeof res.sort === 'function' || typeof res.exec === 'function')) {
              return createReadOnlyQueryGuard(res, label);
            }
            return res;
          };
        }
        if (['inspect', 'toString', 'valueOf'].includes(prop)) {
          return val.bind(target);
        }
        return () => {
          throw new Error(`[ReadOnlyGuard] Unapproved model operation '${prop}' blocked on read-only '${label}'.`);
        };
      }
      throw new Error(`[ReadOnlyGuard] Unapproved property access '${String(prop)}' blocked on read-only '${label}'.`);
    }
  });
  GUARDED_MODEL_PROXIES.add(proxy);
  return proxy;
}

function isValidObjectIdLike(val) {
  if (!val) return false;
  if (val instanceof mongoose.Types.ObjectId || val._bsontype === 'ObjectId') return true;
  if (typeof val === 'object' && val._id) return isValidObjectIdLike(val._id);
  return typeof val === 'string' && /^[a-f\d]{24}$/i.test(val);
}

function normalizeId(val) {
  if (!val) return '';
  if (typeof val === 'object' && val._id) return String(val._id);
  return String(val);
}

function estimateBsonBytesApprox(val) {
  if (val === null || val === undefined) return 0;
  try {
    // Approximate BSON field + header overhead slightly above compact UTF-8 JSON length
    const jsonBytes = Buffer.byteLength(JSON.stringify(val), 'utf8');
    return Math.round(jsonBytes * 1.18) + 16;
  } catch {
    return 0;
  }
}

function detectMalformedProductFields(p) {
  const issues = [];
  if (!p || typeof p !== 'object') {
    return ['INVALID_DOCUMENT'];
  }
  if (!String(p.name || '').trim()) issues.push('MISSING_NAME');
  if (!String(p.category || '').trim()) issues.push('MISSING_CATEGORY');
  if (!isValidObjectIdLike(p.shop)) issues.push('MISSING_OR_INVALID_SHOP');
  if (!isValidObjectIdLike(p.town)) issues.push('MISSING_OR_INVALID_TOWN');

  const effectivePrice = p.retailPrice !== undefined ? p.retailPrice : p.price;
  if (effectivePrice === undefined || effectivePrice === null || !Number.isFinite(Number(effectivePrice)) || Number(effectivePrice) < 0) {
    issues.push('MISSING_OR_INVALID_PRICE');
  }
  if (p.stock === undefined || p.stock === null || !Number.isFinite(Number(p.stock)) || Number(p.stock) < 0) {
    issues.push('MISSING_OR_INVALID_STOCK');
  }

  if (Array.isArray(p.variants)) {
    for (const v of p.variants) {
      if (!v || !String(v.label || '').trim() || !Number.isFinite(Number(v.price)) || Number(v.price) < 0) {
        issues.push('MALFORMED_VARIANT');
        break;
      }
      if (v.stock !== undefined && v.stock !== null && (!Number.isFinite(Number(v.stock)) || Number(v.stock) < 0)) {
        issues.push('MALFORMED_VARIANT_STOCK');
        break;
      }
    }
  }

  if (Array.isArray(p.colorVariants)) {
    for (const c of p.colorVariants) {
      if (!c || !String(c.colorName || '').trim() || !Number.isFinite(Number(c.price)) || Number(c.price) < 0) {
        issues.push('MALFORMED_COLOR_VARIANT');
        break;
      }
      if (Array.isArray(c.variants)) {
        const badSub = c.variants.some((sv) => !sv || !String(sv.label || '').trim() || !Number.isFinite(Number(sv.price)) || Number(sv.price) < 0);
        if (badSub) {
          issues.push('MALFORMED_COLOR_SUBVARIANT');
          break;
        }
      }
    }
  }

  return issues;
}

class AuditPartialBoundaryError extends Error {
  constructor(kind, stage, message, meta = {}) {
    super(message);
    this.name = 'AuditPartialBoundaryError';
    this.kind = kind; // 'TRUNCATED' | 'TIMEOUT'
    this.stage = stage;
    this.timeoutSource = meta.timeoutSource || null;
    this.operationPhase = meta.operationPhase || null;
    this.errorCategory = meta.errorCategory || null;
  }
}

/**
 * Pure read-only audit executor. Operates over injected Mongoose models or
 * offline test-harness mocks via bounded cursors and sanitized projections.
 */
function classifyPersistedSearchMetaOnly(doc) {
  if (doc?.catalogSource === 'shopping_slip_internal') {
    return METADATA_LIFECYCLE_STATES.INTERNAL_SKIPPED;
  }
  const meta = doc?.searchMeta || null;
  if (!meta || typeof meta !== 'object') {
    return METADATA_LIFECYCLE_STATES.MISSING;
  }
  const validity = validateExistingSearchMetaForIdempotency(meta);
  if (!validity.valid) {
    return METADATA_LIFECYCLE_STATES.INVALID;
  }
  const staleCheck = isSearchMetadataStale(doc);
  if (staleCheck.isStale) {
    return METADATA_LIFECYCLE_STATES.STALE;
  }
  if (isProtectedMetadataSource(meta)) {
    return METADATA_LIFECYCLE_STATES.PROTECTED;
  }
  if (meta.primaryTaxonomyId === 'unclassified.unknown') {
    return METADATA_LIFECYCLE_STATES.UNCLASSIFIED;
  }
  return METADATA_LIFECYCLE_STATES.CURRENT;
}

function isVariantAwareSellable(doc) {
  if (!doc || doc.isAvailable !== true || !Number.isFinite(Number(doc.stock)) || Number(doc.stock) <= 0) {
    return false;
  }
  const options = buildPurchasableOptions(doc);
  return options.some((opt) => Number.isFinite(Number(opt.stock)) && Number(opt.stock) > 0 && Number.isFinite(Number(opt.price)));
}

function sanitizeDiagnosticText(raw, maxLen = 120) {
  if (raw === null || raw === undefined) return '';
  let text = String(raw);
  text = text.replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, '[REDACTED_URI]');
  text = text.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]');
  text = text.replace(/\b(?:\+?91[-\s]?)?[6-9]\d{9}\b/g, '[REDACTED_PHONE]');
  text = text.replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, '[REDACTED_TOKEN]');
  text = text.replace(/\s+/g, ' ').trim();
  return text.slice(0, maxLen);
}

function deriveDiagnosticReasonCode(classification) {
  if (!classification || !classification.outcome) {
    return 'CLASSIFICATION_LIMITATION_UNAVAILABLE';
  }
  const outcome = classification.outcome;
  const ev = classification.evidence || {};
  const conflicts = Array.isArray(ev.conflictingEvidence) ? ev.conflictingEvidence : [];
  const ruleIds = Array.isArray(ev.matchedRuleIds) ? ev.matchedRuleIds : [];
  const candidates = Array.isArray(classification.ambiguityCandidates) ? classification.ambiguityCandidates : [];

  if (outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS) {
    if (conflicts.some((c) => String(c).includes('conflicts with description'))) {
      return 'NAME_DESCRIPTION_CONFLICT';
    }
    if (ruleIds.length > 1) {
      return 'MULTI_LEAF_CONFLICT';
    }
    if (candidates.length > 0) {
      return 'KNOWN_AMBIGUOUS_PHRASE';
    }
    return 'CLASSIFICATION_LIMITATION_UNAVAILABLE';
  }
  if (outcome === CLASSIFICATION_OUTCOMES.UNCLASSIFIED) {
    if (classification.brand) {
      return 'BRAND_ONLY_NO_TYPE';
    }
    return 'NO_MATCHING_RULE';
  }
  return 'CLASSIFICATION_LIMITATION_UNAVAILABLE';
}

function deriveMissingSignals(doc, classification) {
  const missing = [];
  if (classification?.outcome === CLASSIFICATION_OUTCOMES.UNCLASSIFIED) {
    missing.push('product_type_phrase');
    if (!classification?.brand) missing.push('curated_brand');
    if (!String(doc?.description || '').trim()) missing.push('descriptive_context');
  } else if (classification?.outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS) {
    missing.push('disambiguating_product_type_context');
    if ((classification?.evidence?.conflictingEvidence || []).length > 0) {
      missing.push('conflict_resolution_signal');
    }
  }
  return missing;
}

function buildSanitizedGapEntry(doc, gen) {
  const cls = gen?.classification || {};
  const ev = cls.evidence || {};
  const variantLabels = Array.isArray(doc?.variants)
    ? doc.variants.slice(0, 10).map((v) => sanitizeDiagnosticText(v?.label || '', 40)).filter(Boolean)
    : [];
  const colorNames = Array.isArray(doc?.colorVariants)
    ? doc.colorVariants.slice(0, 10).map((c) => sanitizeDiagnosticText(c?.colorName || '', 40)).filter(Boolean)
    : [];

  return {
    productId: normalizeId(doc?._id),
    name: sanitizeDiagnosticText(doc?.name || '', 120),
    category: sanitizeDiagnosticText(doc?.category || '(missing)', 60) || '(missing)',
    unit: sanitizeDiagnosticText(doc?.unit || '', 40),
    variantLabels,
    colorNames,
    detectedBrand: cls.brand ? sanitizeDiagnosticText(cls.brand, 60) : null,
    classificationOutcome: cls.outcome || 'UNKNOWN',
    reasonCode: deriveDiagnosticReasonCode(cls),
    matchedRuleIds: Array.isArray(ev.matchedRuleIds) ? ev.matchedRuleIds.slice(0, 10).map((r) => sanitizeDiagnosticText(r, 60)) : [],
    matchedPhrases: Array.isArray(ev.matchedPhrases) ? ev.matchedPhrases.slice(0, 10).map((p) => sanitizeDiagnosticText(p, 60)) : [],
    conflictingEvidence: Array.isArray(ev.conflictingEvidence) ? ev.conflictingEvidence.slice(0, 8).map((c) => sanitizeDiagnosticText(c, 120)) : [],
    candidateTaxonomyIds: Array.isArray(cls.ambiguityCandidates) ? cls.ambiguityCandidates.slice(0, 8).map((id) => sanitizeDiagnosticText(id, 80)) : [],
    missingSignals: deriveMissingSignals(doc, cls)
  };
}

function selectStratifiedDiagnosticSamples(entries, limit) {
  if (!Array.isArray(entries) || entries.length <= limit) {
    return [...(entries || [])].sort((a, b) => a.category.localeCompare(b.category) || a.productId.localeCompare(b.productId));
  }
  const byCategory = new Map();
  for (const item of entries) {
    const key = item.category || '(missing)';
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key).push(item);
  }
  const sortedCategories = Array.from(byCategory.keys()).sort((a, b) => a.localeCompare(b));
  for (const cat of sortedCategories) {
    byCategory.get(cat).sort((a, b) => a.productId.localeCompare(b.productId));
  }

  const selected = [];
  const cursors = new Map(sortedCategories.map((c) => [c, 0]));
  while (selected.length < limit) {
    let addedInRound = false;
    for (const cat of sortedCategories) {
      if (selected.length >= limit) break;
      const list = byCategory.get(cat);
      const idx = cursors.get(cat);
      if (idx < list.length) {
        selected.push(list[idx]);
        cursors.set(cat, idx + 1);
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
  }
  return selected;
}

function clampQueryBudgetMs(defaultQueryMaxMs, stageDeadlineAtMs, overallDeadlineAtMs, nowFn, stageName) {
  const now = nowFn();
  const stageRemaining = stageDeadlineAtMs - now;
  const overallRemaining = overallDeadlineAtMs - now;
  const remaining = Math.min(stageRemaining, overallRemaining);
  if (remaining <= 0) {
    throw new AuditPartialBoundaryError(
      'TIMEOUT',
      stageName,
      `Deadline expired before launching '${stageName}' query (remaining=${remaining}ms).`
    );
  }
  const capped = Math.floor(Math.min(defaultQueryMaxMs, remaining));
  if (capped <= 0) {
    throw new AuditPartialBoundaryError(
      'TIMEOUT',
      stageName,
      `Remaining query budget < 1ms before launching '${stageName}' query.`
    );
  }
  return capped;
}

function isTransientNetworkOrSocketError(err) {
  if (!err) return false;
  const name = String(err.name || '');
  const code = String(err.code || '');
  const msg = String(err.message || '');
  if (
    /MongoNetworkError|MongoNetworkTimeoutError|MongoServerSelectionError/i.test(name) ||
    ['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code)
  ) {
    return true;
  }
  return /socket disconnected|before secure TLS connection|connection timed out|read ECONNRESET|ECONNRESET|Topology is closed|server selection timed out/i.test(msg);
}

function classifyAuditDriverError(err, defaultPhase = 'unknown') {
  if (!err) {
    return {
      isTimeout: false,
      isNetwork: false,
      errorCategory: 'unknown_error',
      timeoutSource: 'none',
      operationPhase: defaultPhase
    };
  }
  if (err instanceof AuditPartialBoundaryError) {
    if (err.kind === 'TRUNCATED') {
      return {
        isTimeout: false,
        isNetwork: false,
        errorCategory: 'truncation_cap',
        timeoutSource: 'none',
        operationPhase: err.operationPhase || defaultPhase
      };
    }
    return {
      isTimeout: true,
      isNetwork: false,
      errorCategory: err.errorCategory || 'stage_deadline_expired',
      timeoutSource: err.timeoutSource || 'stage_deadline',
      operationPhase: err.operationPhase || defaultPhase
    };
  }
  if (err.code === 50 || err.codeName === 'MaxTimeMSExpired' || /operation exceeded time limit|MaxTimeMSExpired|maxtimems/i.test(String(err.message || ''))) {
    return {
      isTimeout: true,
      isNetwork: false,
      errorCategory: 'server_max_time_expired',
      timeoutSource: 'server_max_time_ms',
      operationPhase: defaultPhase
    };
  }
  if (isTransientNetworkOrSocketError(err)) {
    const isTls = /secure TLS|TLS|SSL/i.test(String(err.message || ''));
    return {
      isTimeout: false,
      isNetwork: true,
      errorCategory: isTls ? 'network_tls_disconnect' : 'network_socket_error',
      timeoutSource: 'network_interruption',
      operationPhase: defaultPhase
    };
  }
  if (err.name === 'AbortError' || /\baborted\b/i.test(String(err.message || ''))) {
    return {
      isTimeout: true,
      isNetwork: false,
      errorCategory: 'driver_abort',
      timeoutSource: 'client_abort',
      operationPhase: defaultPhase
    };
  }
  return {
    isTimeout: false,
    isNetwork: false,
    errorCategory: 'unknown_error',
    timeoutSource: 'none',
    operationPhase: defaultPhase
  };
}

function isTimeoutOrAbortError(err) {
  if (!err) return false;
  if (err instanceof AuditPartialBoundaryError && err.kind === 'TIMEOUT') return true;
  if (err.name === 'AbortError' || err.code === 50 || err.codeName === 'MaxTimeMSExpired') return true;
  return /operation exceeded time limit|MaxTimeMSExpired|maxtimems|aborted/i.test(String(err.message || ''));
}

async function streamBoundedCursor({
  stageName,
  model,
  filter = {},
  projection = null,
  sort = null,
  batchSize = 100,
  defaultQueryMaxMs = 10000,
  stageDeadlineAtMs,
  overallDeadlineAtMs,
  nowFn = defaultMonotonicNow,
  onDoc
}) {
  const execStart = nowFn();
  const initialStageRem = stageDeadlineAtMs - execStart;
  const initialOverallRem = overallDeadlineAtMs - execStart;
  const initialCursorBudgetMs = Math.min(initialStageRem, initialOverallRem);

  if (initialCursorBudgetMs <= 0) {
    const isOverall = initialOverallRem < initialStageRem;
    throw new AuditPartialBoundaryError(
      'TIMEOUT',
      stageName,
      `Deadline expired before launching '${stageName}' query (remaining=${Math.round(initialCursorBudgetMs)}ms).`,
      {
        timeoutSource: isOverall ? 'overall_deadline' : 'stage_deadline',
        operationPhase: 'pre_query',
        errorCategory: isOverall ? 'overall_deadline_expired' : 'stage_deadline_expired'
      }
    );
  }

  const serverMaxTimeMs = Math.floor(Math.min(defaultQueryMaxMs, initialCursorBudgetMs));
  if (serverMaxTimeMs <= 0) {
    const isOverall = initialOverallRem < initialStageRem;
    throw new AuditPartialBoundaryError(
      'TIMEOUT',
      stageName,
      `Remaining query budget < 1ms before launching '${stageName}' query.`,
      {
        timeoutSource: isOverall ? 'overall_deadline' : 'stage_deadline',
        operationPhase: 'pre_query',
        errorCategory: isOverall ? 'overall_deadline_expired' : 'stage_deadline_expired'
      }
    );
  }

  const controller = new AbortController();
  let cursor = null;
  let lifetimeAbortSource = null;
  let perOpAborted = false;
  let abortPhase = 'cursor_init';
  let docsYielded = 0;
  let cleanupDurationMs = 0;
  let cursorInitMs = 0;
  let timeToFirstProductMs = null;

  // Stage/Overall cursor-lifetime watchdog (fires ONLY on true stage or overall expiration, NEVER at QUERY_MAX_TIME_MS!)
  const lifetimeTimer = setTimeout(() => {
    const now = nowFn();
    lifetimeAbortSource = (overallDeadlineAtMs <= stageDeadlineAtMs && now >= overallDeadlineAtMs)
      ? 'overall_deadline'
      : 'stage_deadline';
    abortPhase = docsYielded === 0 ? 'initial_find' : 'getMore_batch';
    controller.abort();
    if (cursor && typeof cursor.close === 'function') {
      cursor.close().catch(() => {});
    }
  }, Math.max(1, Math.ceil(initialCursorBudgetMs)));
  if (typeof lifetimeTimer.unref === 'function') lifetimeTimer.unref();

  try {
    const initStart = nowFn();
    let query = model.find(filter, null, { signal: controller.signal });
    if (sort) query = query.sort(sort);
    if (projection) query = query.select(projection);
    query = query.batchSize(batchSize).maxTimeMS(serverMaxTimeMs).lean();
    cursor = query.cursor({ batchSize });
    cursorInitMs = Math.max(0, nowFn() - initStart);

    while (true) {
      const loopNow = nowFn();
      const remStage = stageDeadlineAtMs - loopNow;
      const remOverall = overallDeadlineAtMs - loopNow;
      const remCursor = Math.min(remStage, remOverall);
      const currentPhase = docsYielded === 0 ? 'initial_find' : 'getMore_batch';

      if (lifetimeAbortSource || remCursor <= 0) {
        const src = lifetimeAbortSource || (remOverall <= remStage ? 'overall_deadline' : 'stage_deadline');
        throw new AuditPartialBoundaryError(
          'TIMEOUT',
          stageName,
          src === 'overall_deadline'
            ? `Overall audit deadline expired during '${stageName}' (${currentPhase}, scanned=${docsYielded}).`
            : `Stage '${stageName}' deadline expired during cursor scan (${currentPhase}, scanned=${docsYielded}).`,
          {
            timeoutSource: src,
            operationPhase: currentPhase,
            errorCategory: src === 'overall_deadline' ? 'overall_deadline_expired' : 'stage_deadline_expired'
          }
        );
      }

      if (controller.signal.aborted) {
        throw new AuditPartialBoundaryError(
          'TIMEOUT',
          stageName,
          `Stage '${stageName}' cursor aborted (${currentPhase}, scanned=${docsYielded}).`,
          {
            timeoutSource: perOpAborted ? 'per_operation_timeout' : 'client_abort',
            operationPhase: currentPhase,
            errorCategory: perOpAborted ? 'per_operation_timeout' : 'driver_abort'
          }
        );
      }

      // Per-operation watchdog: guards ONLY this single cursor.next() call and is cleared
      // synchronously in finally so a healthy batch timer NEVER leaks onto later batches!
      const perOpBudgetMs = Math.max(1, Math.floor(Math.min(defaultQueryMaxMs, remCursor)));
      let opTimer = null;
      let opAbortedHere = false;
      let doc = null;

      try {
        opTimer = setTimeout(() => {
          opAbortedHere = true;
          perOpAborted = true;
          abortPhase = currentPhase;
          controller.abort();
          if (cursor && typeof cursor.close === 'function') {
            cursor.close().catch(() => {});
          }
        }, perOpBudgetMs);
        if (typeof opTimer.unref === 'function') opTimer.unref();

        doc = await cursor.next();
      } finally {
        clearTimeout(opTimer);
      }

      if (opAbortedHere && (doc === null || doc === undefined)) {
        throw new AuditPartialBoundaryError(
          'TIMEOUT',
          stageName,
          `Per-operation timeout (${perOpBudgetMs}ms) exceeded during '${stageName}' (${currentPhase}, scanned=${docsYielded}).`,
          {
            timeoutSource: 'per_operation_timeout',
            operationPhase: currentPhase,
            errorCategory: 'per_operation_timeout'
          }
        );
      }

      if (doc === null || doc === undefined) break;

      if (docsYielded === 0) {
        timeToFirstProductMs = Math.max(0, nowFn() - execStart);
      }
      docsYielded += 1;

      try {
        await onDoc(doc);
      } catch (cbErr) {
        if (cbErr instanceof AuditPartialBoundaryError && !cbErr.operationPhase) {
          cbErr.operationPhase = 'on_doc_processing';
        }
        throw cbErr;
      }
    }
  } catch (err) {
    const phase = docsYielded === 0 ? 'initial_find' : 'getMore_batch';
    if (err instanceof AuditPartialBoundaryError) {
      throw err;
    }
    if (lifetimeAbortSource) {
      throw new AuditPartialBoundaryError(
        'TIMEOUT',
        stageName,
        lifetimeAbortSource === 'overall_deadline'
          ? `Overall audit deadline expired during '${stageName}' (${abortPhase}, scanned=${docsYielded}).`
          : `Stage '${stageName}' deadline expired during cursor scan (${abortPhase}, scanned=${docsYielded}).`,
        {
          timeoutSource: lifetimeAbortSource,
          operationPhase: abortPhase,
          errorCategory: lifetimeAbortSource === 'overall_deadline' ? 'overall_deadline_expired' : 'stage_deadline_expired'
        }
      );
    }
    if (perOpAborted) {
      throw new AuditPartialBoundaryError(
        'TIMEOUT',
        stageName,
        `Per-operation timeout (${defaultQueryMaxMs}ms) aborted '${stageName}' during ${abortPhase} after ${docsYielded} docs.`,
        {
          timeoutSource: 'per_operation_timeout',
          operationPhase: abortPhase,
          errorCategory: 'per_operation_timeout'
        }
      );
    }
    const cls = classifyAuditDriverError(err, phase);
    if (cls.isTimeout) {
      throw new AuditPartialBoundaryError(
        'TIMEOUT',
        stageName,
        err?.message || `Stage '${stageName}' query timed out or aborted during ${phase}.`,
        {
          timeoutSource: cls.timeoutSource,
          operationPhase: phase,
          errorCategory: cls.errorCategory
        }
      );
    }
    if (err && typeof err === 'object') {
      err.auditPhase = err.auditPhase || phase;
      err.auditErrorCategory = err.auditErrorCategory || cls.errorCategory;
    }
    throw err;
  } finally {
    clearTimeout(lifetimeTimer);
    const cleanupStart = nowFn();
    if (cursor && typeof cursor.close === 'function') {
      await cursor.close().catch(() => {});
    }
    cleanupDurationMs = Math.max(0, nowFn() - cleanupStart);
  }
  return {
    executionDurationMs: Math.max(0, nowFn() - execStart - cleanupDurationMs),
    cleanupDurationMs,
    cursorInitMs,
    timeToFirstProductMs,
    docsYielded
  };
}

function makeStageReport({
  status = STAGE_STATUS.COMPLETE,
  deadlineMs = 0,
  elapsedMs = 0,
  cleanupMs = 0,
  docsScanned = 0,
  limits = {},
  reason = null,
  sufficientForDownstream = true,
  extra = {}
}) {
  return {
    status,
    isComplete: status === STAGE_STATUS.COMPLETE,
    configuredDeadlineMs: deadlineMs,
    elapsedMs,
    cleanupMs,
    docsScanned,
    limits,
    reason,
    sufficientForDownstream,
    ...extra
  };
}

async function runBoundedHistoricalSlipAudit({
  candidateProducts = [],
  ProductModel = null,
  SlipModel = null,
  OrderModel = null,
  batchSize = 100,
  defaultQueryMaxMs = 8000,
  stageDeadlineMs = DEFAULT_STAGE_DEADLINES_MS.historicalSlipAudit,
  overallDeadlineAtMs,
  limits = DEFAULT_HISTORICAL_LIMITS,
  nowFn = Date.now
}) {
  const stageStarted = nowFn();
  const stageDeadlineAtMs = Math.min(stageStarted + stageDeadlineMs, overallDeadlineAtMs);
  let totalCleanupMs = 0;

  const counters = {
    slipsScanned: 0,
    uniqueSlipOrderRefs: 0,
    ordersScanned: 0,
    orderItemsProcessed: 0,
    candidateProductsEvaluated: 0,
    unmarkedLegacyCandidates: 0,
    suspectProductsChecked: 0,
    queriesExecuted: 0,
    maxBufferedRecords: candidateProducts.length
  };

  if (!SlipModel || !OrderModel) {
    return {
      stage: makeStageReport({
        status: STAGE_STATUS.BLOCKED_BY_DEPENDENCY,
        deadlineMs: stageDeadlineMs,
        elapsedMs: Math.max(0, nowFn() - stageStarted),
        reason: 'SlipModel and OrderModel are required for historical provenance verification.',
        sufficientForDownstream: false,
        extra: { counters }
      }),
      audit: null
    };
  }

  let productsForAudit = candidateProducts;
  try {
    // Support standalone --historical-slip-only mode when productScan did not run first
    if (!Array.isArray(productsForAudit)) {
      productsForAudit = [];
      if (!ProductModel) {
        return {
          stage: makeStageReport({
            status: STAGE_STATUS.BLOCKED_BY_DEPENDENCY,
            deadlineMs: stageDeadlineMs,
            elapsedMs: 0,
            reason: 'ProductModel required in historical-slip-only mode.',
            sufficientForDownstream: false,
            extra: { counters }
          }),
          audit: null
        };
      }
      counters.queriesExecuted += 1;
      const prodRes = await streamBoundedCursor({
        stageName: 'historicalSlipAudit',
        model: ProductModel,
        filter: {},
        projection: '_id shop name unit stock description variants.label colorVariants.colorName catalogSource isInternalSlipGenerated legacyCatalogSource',
        sort: { _id: 1 },
        batchSize,
        defaultQueryMaxMs,
        stageDeadlineAtMs,
        overallDeadlineAtMs,
        nowFn,
        onDoc: (doc) => {
          if (productsForAudit.length >= limits.MAX_CANDIDATE_PRODUCTS) {
            throw new AuditPartialBoundaryError('TRUNCATED', 'historicalSlipAudit', `Candidate products exceeded cap (${limits.MAX_CANDIDATE_PRODUCTS}).`);
          }
          productsForAudit.push(doc);
        }
      });
      totalCleanupMs += prodRes.cleanupDurationMs;
    }

    counters.candidateProductsEvaluated = productsForAudit.length;
    if (productsForAudit.length > limits.MAX_CANDIDATE_PRODUCTS) {
      return {
        stage: makeStageReport({
          status: STAGE_STATUS.PARTIAL_TRUNCATED,
          deadlineMs: stageDeadlineMs,
          elapsedMs: Math.max(0, nowFn() - stageStarted),
          cleanupMs: totalCleanupMs,
          docsScanned: 0,
          limits,
          reason: `Unchecked catalog product count (${productsForAudit.length}) exceeds historical cap (${limits.MAX_CANDIDATE_PRODUCTS}).`,
          sufficientForDownstream: false,
          extra: { counters }
        }),
        audit: null
      };
    }

    // Step 1: Identify unmarked legacy products needing slip/order evidence
    const unmarkedProducts = productsForAudit.filter(
      (p) => p.catalogSource !== 'shopping_slip_internal' &&
        p.catalogSource !== 'merchant_catalog' &&
        p.isInternalSlipGenerated !== true &&
        p.legacyCatalogSource !== 'shopping_slip_internal'
    );
    counters.unmarkedLegacyCandidates = unmarkedProducts.length;

    // Step 2: Zero unmarked candidates -> skip Slip/Order scans safely with authoritative equivalence
    if (unmarkedProducts.length === 0) {
      const quickAudit = classifyHistoricalProducts({ products: productsForAudit, slips: [], orders: [] });
      return {
        stage: makeStageReport({
          status: STAGE_STATUS.COMPLETE,
          deadlineMs: stageDeadlineMs,
          elapsedMs: Math.max(0, nowFn() - stageStarted - totalCleanupMs),
          cleanupMs: totalCleanupMs,
          docsScanned: 0,
          limits,
          reason: 'No unmarked legacy candidates require ShoppingSlip/Order evidence queries.',
          sufficientForDownstream: true,
          extra: { counters }
        }),
        audit: {
          counts: quickAudit.counts,
          authoritativeInternalIds: quickAudit.confirmedInternalIds.slice(0, DEFAULT_AUDIT_BUDGETS.MAX_ISSUE_SAMPLES),
          reviewRequiredCandidates: [],
          ambiguousSkippedCandidates: [],
          unresolvedDueToIncompleteEvidence: []
        }
      };
    }

    // Step 3: Stream linked ShoppingSlip.orderId references with bounded cursor
    const slipOrderIdMap = new Map();
    counters.queriesExecuted += 1;
    let slipScanComplete = false;
    try {
      const slipRes = await streamBoundedCursor({
        stageName: 'historicalSlipAudit',
        model: SlipModel,
        filter: { orderId: { $ne: null } },
        projection: '_id orderId',
        batchSize,
        defaultQueryMaxMs,
        stageDeadlineAtMs,
        overallDeadlineAtMs,
        nowFn,
        onDoc: (slipDoc) => {
          if (counters.slipsScanned >= limits.MAX_SLIPS_SCANNED) {
            throw new AuditPartialBoundaryError('TRUNCATED', 'historicalSlipAudit', `ShoppingSlip scan exceeded cap (${limits.MAX_SLIPS_SCANNED}).`);
          }
          counters.slipsScanned += 1;
          const oId = normalizeId(slipDoc.orderId);
          if (oId && isValidObjectIdLike(slipDoc.orderId)) {
            if (!slipOrderIdMap.has(oId)) {
              if (slipOrderIdMap.size >= limits.MAX_UNIQUE_SLIP_ORDERS) {
                throw new AuditPartialBoundaryError('TRUNCATED', 'historicalSlipAudit', `Unique slip order refs exceeded cap (${limits.MAX_UNIQUE_SLIP_ORDERS}).`);
              }
              slipOrderIdMap.set(oId, slipDoc);
            }
          }
        }
      });
      totalCleanupMs += slipRes.cleanupDurationMs;
      slipScanComplete = true;
    } catch (err) {
      // Critical safety: Incomplete slip scan means unseen slip orders could be misread as regular orders!
      if (err instanceof AuditPartialBoundaryError || isTimeoutOrAbortError(err)) {
        const status = (err.kind === 'TIMEOUT' || isTimeoutOrAbortError(err)) ? STAGE_STATUS.PARTIAL_TIMEOUT : STAGE_STATUS.PARTIAL_TRUNCATED;
        return {
          stage: makeStageReport({
            status,
            deadlineMs: stageDeadlineMs,
            elapsedMs: Math.max(0, nowFn() - stageStarted - totalCleanupMs),
            cleanupMs: totalCleanupMs,
            docsScanned: counters.slipsScanned,
            limits,
            reason: `INCOMPLETE_SLIP_SCAN: ${err.message}`,
            sufficientForDownstream: false,
            extra: { counters }
          }),
          audit: {
            counts: {
              scanned: productsForAudit.length,
              unresolvedDueToIncompleteEvidence: unmarkedProducts.length
            },
            authoritativeInternalIds: [],
            reviewRequiredCandidates: [],
            ambiguousSkippedCandidates: [],
            unresolvedDueToIncompleteEvidence: unmarkedProducts.slice(0, DEFAULT_AUDIT_BUDGETS.MAX_ISSUE_SAMPLES).map((p) => ({
              id: normalizeId(p._id),
              name: sanitizeDiagnosticText(p.name, 100),
              reason: 'Unresolved: ShoppingSlip scan incomplete; regular vs slip order lineage cannot be verified safely.'
            }))
          }
        };
      }
      throw err;
    }

    counters.uniqueSlipOrderRefs = slipOrderIdMap.size;
    const uniqueSlipOrderIds = Array.from(slipOrderIdMap.keys());
    const collectedSlipDocs = Array.from(slipOrderIdMap.values());
    const collectedOrdersById = new Map();
    const slipOrderProductRefs = new Set();

    // Step 4: Retrieve slip-linked Orders using indexed _id chunks (zero full Order.find({}) scan!)
    const chunkSize = Math.max(1, limits.ORDER_CHUNK_SIZE);
    for (let i = 0; i < uniqueSlipOrderIds.length; i += chunkSize) {
      if (counters.queriesExecuted >= limits.MAX_TOTAL_QUERIES) {
        throw new AuditPartialBoundaryError('TRUNCATED', 'historicalSlipAudit', `Total query budget (${limits.MAX_TOTAL_QUERIES}) exceeded during slip order lookup.`);
      }
      const idStrings = uniqueSlipOrderIds.slice(i, i + chunkSize);
      const idTargets = idStrings.map((s) => (mongoose.Types.ObjectId.isValid(s) ? new mongoose.Types.ObjectId(s) : s));
      counters.queriesExecuted += 1;
      const chunkRes = await streamBoundedCursor({
        stageName: 'historicalSlipAudit',
        model: OrderModel,
        filter: { _id: { $in: idTargets } },
        projection: '_id items.product',
        batchSize,
        defaultQueryMaxMs,
        stageDeadlineAtMs,
        overallDeadlineAtMs,
        nowFn,
        onDoc: (orderDoc) => {
          if (counters.ordersScanned >= limits.MAX_ORDERS_SCANNED) {
            throw new AuditPartialBoundaryError('TRUNCATED', 'historicalSlipAudit', `Orders scanned exceeded cap (${limits.MAX_ORDERS_SCANNED}).`);
          }
          counters.ordersScanned += 1;
          const oId = normalizeId(orderDoc._id);
          collectedOrdersById.set(oId, orderDoc);
          const items = Array.isArray(orderDoc.items) ? orderDoc.items : [];
          for (const it of items) {
            if (counters.orderItemsProcessed >= limits.MAX_ORDER_ITEMS_PROCESSED) {
              throw new AuditPartialBoundaryError('TRUNCATED', 'historicalSlipAudit', `Order items processed exceeded cap (${limits.MAX_ORDER_ITEMS_PROCESSED}).`);
            }
            counters.orderItemsProcessed += 1;
            const pId = normalizeId(it.product);
            if (pId) slipOrderProductRefs.add(pId);
          }
        }
      });
      totalCleanupMs += chunkRes.cleanupDurationMs;
    }

    // Step 5: Identify suspect products whose regular-order overlap could affect classification
    const suspectProducts = unmarkedProducts.filter((p) => {
      const pId = normalizeId(p._id);
      if (slipOrderProductRefs.has(pId)) return true;
      const hasVariants = (Array.isArray(p.variants) && p.variants.length > 0) || (Array.isArray(p.colorVariants) && p.colorVariants.length > 0);
      const confirmShape = p.name === 'Shopping Slip Order' && p.unit === '1 slip';
      const acceptShape = Number(p.stock) === 999 && !String(p.description || '').trim() && !hasVariants;
      return confirmShape || (p.name === 'Shopping Slip Order' && acceptShape);
    });
    counters.suspectProductsChecked = suspectProducts.length;

    // Step 6: Bounded regular-order overlap check strictly over suspect product IDs
    let overlapComplete = true;
    let overlapIncompleteReason = null;
    if (suspectProducts.length > 0) {
      if (suspectProducts.length > limits.MAX_REGULAR_OVERLAP_SUSPECTS) {
        overlapComplete = false;
        overlapIncompleteReason = `INCOMPLETE_REGULAR_ORDER_OVERLAP: Suspect count (${suspectProducts.length}) exceeds cap (${limits.MAX_REGULAR_OVERLAP_SUSPECTS}).`;
      } else {
        const suspectIds = suspectProducts.map((p) => (mongoose.Types.ObjectId.isValid(normalizeId(p._id)) ? new mongoose.Types.ObjectId(normalizeId(p._id)) : p._id));
        if (counters.queriesExecuted >= limits.MAX_TOTAL_QUERIES) {
          overlapComplete = false;
          overlapIncompleteReason = `INCOMPLETE_REGULAR_ORDER_OVERLAP: Total query budget (${limits.MAX_TOTAL_QUERIES}) reached.`;
        } else {
          try {
            counters.queriesExecuted += 1;
            const ovRes = await streamBoundedCursor({
              stageName: 'historicalSlipAudit',
              model: OrderModel,
              filter: { 'items.product': { $in: suspectIds } },
              projection: '_id items.product',
              batchSize,
              defaultQueryMaxMs,
              stageDeadlineAtMs,
              overallDeadlineAtMs,
              nowFn,
              onDoc: (orderDoc) => {
                const oId = normalizeId(orderDoc._id);
                if (slipOrderIdMap.has(oId)) return; // Already loaded as slip-linked order
                if (counters.ordersScanned >= limits.MAX_ORDERS_SCANNED) {
                  throw new AuditPartialBoundaryError('TRUNCATED', 'historicalSlipAudit', `Orders scanned exceeded cap (${limits.MAX_ORDERS_SCANNED}) during overlap verification.`);
                }
                counters.ordersScanned += 1;
                collectedOrdersById.set(oId, orderDoc);
                const items = Array.isArray(orderDoc.items) ? orderDoc.items : [];
                counters.orderItemsProcessed += items.length;
                if (counters.orderItemsProcessed > limits.MAX_ORDER_ITEMS_PROCESSED) {
                  throw new AuditPartialBoundaryError('TRUNCATED', 'historicalSlipAudit', `Order items processed exceeded cap (${limits.MAX_ORDER_ITEMS_PROCESSED}).`);
                }
              }
            });
            totalCleanupMs += ovRes.cleanupDurationMs;
          } catch (err) {
            if (err instanceof AuditPartialBoundaryError || isTimeoutOrAbortError(err)) {
              overlapComplete = false;
              overlapIncompleteReason = `INCOMPLETE_REGULAR_ORDER_OVERLAP: ${err.message}`;
            } else {
              throw err;
            }
          }
        }
      }
    }

    // Critical safety: Never trust unverified regular-order overlap as complete evidence
    if (!slipScanComplete || !overlapComplete) {
      const isTimeout = /timed out|deadline expired|MaxTimeMSExpired|AbortError/i.test(String(overlapIncompleteReason || ''));
      return {
        stage: makeStageReport({
          status: isTimeout ? STAGE_STATUS.PARTIAL_TIMEOUT : STAGE_STATUS.PARTIAL_TRUNCATED,
          deadlineMs: stageDeadlineMs,
          elapsedMs: Math.max(0, nowFn() - stageStarted - totalCleanupMs),
          cleanupMs: totalCleanupMs,
          docsScanned: counters.slipsScanned + counters.ordersScanned,
          limits,
          reason: overlapIncompleteReason,
          sufficientForDownstream: false,
          extra: { counters }
        }),
        audit: {
          counts: {
            scanned: productsForAudit.length,
            unresolvedDueToIncompleteEvidence: suspectProducts.length
          },
          authoritativeInternalIds: [],
          reviewRequiredCandidates: [],
          ambiguousSkippedCandidates: [],
          unresolvedDueToIncompleteEvidence: suspectProducts.slice(0, DEFAULT_AUDIT_BUDGETS.MAX_ISSUE_SAMPLES).map((p) => ({
            id: normalizeId(p._id),
            name: sanitizeDiagnosticText(p.name, 100),
            reason: 'Unresolved: regular-order overlap verification incomplete; requires complete re-audit before provenance decisions.'
          }))
        }
      };
    }

    // Step 7: Semantic equivalence with authoritative classifyHistoricalProducts
    const histAudit = classifyHistoricalProducts({
      products: productsForAudit,
      slips: collectedSlipDocs,
      orders: Array.from(collectedOrdersById.values())
    });
    counters.maxBufferedRecords = Math.max(counters.maxBufferedRecords, collectedOrdersById.size + collectedSlipDocs.length);

    return {
      stage: makeStageReport({
        status: STAGE_STATUS.COMPLETE,
        deadlineMs: stageDeadlineMs,
        elapsedMs: Math.max(0, nowFn() - stageStarted - totalCleanupMs),
        cleanupMs: totalCleanupMs,
        docsScanned: counters.slipsScanned + counters.ordersScanned,
        limits,
        reason: null,
        sufficientForDownstream: true,
        extra: { counters }
      }),
      audit: {
        counts: histAudit.counts,
        authoritativeInternalIds: histAudit.confirmedInternalIds.slice(0, DEFAULT_AUDIT_BUDGETS.MAX_ISSUE_SAMPLES),
        reviewRequiredCandidates: histAudit.reviewRequiredRecords.slice(0, DEFAULT_AUDIT_BUDGETS.MAX_ISSUE_SAMPLES).map((r) => ({
          id: r.id,
          name: sanitizeDiagnosticText(r.name || '', 100),
          shopId: r.shopId,
          provenance: r.provenance,
          classification: r.classification
        })),
        ambiguousSkippedCandidates: histAudit.ambiguousRecords.slice(0, DEFAULT_AUDIT_BUDGETS.MAX_ISSUE_SAMPLES).map((a) => ({
          id: a.id,
          name: sanitizeDiagnosticText(a.name || '', 100),
          classification: a.classification,
          reason: sanitizeDiagnosticText(a.reason || '', 140)
        })),
        unresolvedDueToIncompleteEvidence: []
      }
    };
  } catch (err) {
    if (err instanceof AuditPartialBoundaryError || isTimeoutOrAbortError(err)) {
      const status = (err.kind === 'TIMEOUT' || isTimeoutOrAbortError(err)) ? STAGE_STATUS.PARTIAL_TIMEOUT : STAGE_STATUS.PARTIAL_TRUNCATED;
      return {
        stage: makeStageReport({
          status,
          deadlineMs: stageDeadlineMs,
          elapsedMs: Math.max(0, nowFn() - stageStarted - totalCleanupMs),
          cleanupMs: totalCleanupMs,
          docsScanned: counters.slipsScanned + counters.ordersScanned,
          limits,
          reason: err.message,
          sufficientForDownstream: false,
          extra: { counters }
        }),
        audit: null
      };
    }
    throw err;
  }
}

/**
 * Pure read-only audit executor. Operates over injected Mongoose models or
 * offline test-harness mocks via independent stages, bounded cursors, and sanitized outputs.
 */
async function runCatalogReadinessAudit({
  ProductModel,
  ShopModel = null,
  TownModel = null,
  SlipModel = null,
  OrderModel = null,
  dbIdentity = null,
  budgets = {},
  options = {},
  classifyProductFn = generateSearchMetadata,
  nowFn = defaultMonotonicNow
}) {
  if (!ProductModel || typeof ProductModel.find !== 'function') {
    throw new Error('runCatalogReadinessAudit requires a valid ProductModel or offline mock.');
  }

  validateAuditProjectionCompleteness(READ_ONLY_PRODUCT_PROJECTION);

  const stageDeadlines = {
    ...DEFAULT_STAGE_DEADLINES_MS,
    ...(budgets.STAGE_DEADLINE_MS || {})
  };
  const historicalLimits = {
    ...DEFAULT_HISTORICAL_LIMITS,
    ...(budgets.HISTORICAL_LIMITS || {})
  };
  const cfg = {
    ...DEFAULT_AUDIT_BUDGETS,
    ...budgets,
    STAGE_DEADLINE_MS: stageDeadlines,
    HISTORICAL_LIMITS: historicalLimits
  };
  validateProgrammaticBudgets(cfg);

  const guardedProductModel = createReadOnlyModelGuard(ProductModel, 'Product');
  const guardedShopModel = ShopModel ? createReadOnlyModelGuard(ShopModel, 'Shop') : null;
  const guardedTownModel = TownModel ? createReadOnlyModelGuard(TownModel, 'Town') : null;
  const guardedSlipModel = SlipModel ? createReadOnlyModelGuard(SlipModel, 'ShoppingSlip') : null;
  const guardedOrderModel = OrderModel ? createReadOnlyModelGuard(OrderModel, 'Order') : null;

  const skipHistoricalSlipAudit = Boolean(options.skipHistoricalSlipAudit);
  const historicalSlipOnly = Boolean(options.historicalSlipOnly);
  const includeClassificationGaps = Boolean(options.includeClassificationGaps);
  const classificationGapLimit = Math.min(
    cfg.CLASSIFICATION_GAP_LIMIT_MAX,
    Math.max(1, Number(options.classificationGapLimit) || cfg.CLASSIFICATION_GAP_LIMIT_DEFAULT)
  );

  const auditStartedAtMs = nowFn();
  const overallDeadlineAtMs = auditStartedAtMs + (budgets.OVERALL_DEADLINE_MS ?? cfg.OVERALL_DEADLINE_MS);

  const summary = {
    auditVersion: '3.2.0',
    taxonomyVersion: TAXONOMY_VERSION,
    readOnly: true,
    auditStatus: 'COMPLETE',
    overallDeadlineMs: budgets.OVERALL_DEADLINE_MS ?? cfg.OVERALL_DEADLINE_MS,
    executedAt: new Date().toISOString(),
    dbIdentity: dbIdentity || { mode: 'offline_injected_models' },
    stages: {
      productScan: null,
      parentScope: null,
      classificationDiagnostics: null,
      historicalSlipAudit: null
    },
    completeness: {
      isComplete: true,
      truncated: false,
      timedOut: false,
      truncationReason: null,
      timeoutStage: null,
      maxScanDocs: cfg.MAX_SCAN_DOCS,
      scannedProducts: 0
    },
    inventory: {
      totalProducts: 0,
      countScope: 'full_catalog',
      isObservedPartialCount: false,
      docLevelAvailableProducts: 0,
      docLevelUnavailableProducts: 0,
      docLevelInStockProducts: 0,
      docLevelOutOfStockProducts: 0,
      docLevelAvailableAndInStockProducts: 0,
      variantAwareSellableProducts: 0,
      activeParentScopeSellableProducts: null,
      distinctShopCount: 0,
      distinctTownCount: 0,
      withVariantsCount: 0,
      withColorVariantsCount: 0,
      byExistingCategory: {}
    },
    diagnostics: {
      connectionAndIdentityMs: dbIdentity?.connectionAndIdentityMs ?? null,
      connectAttempts: dbIdentity?.connectAttempts ?? 1,
      productCursorInitMs: 0,
      timeToFirstProductMs: null,
      productIterationDurationMs: 0,
      successfullyScannedProducts: 0,
      classificationDurationMs: 0,
      classificationAvgMs: 0,
      classificationMaxMs: 0,
      cursorBatchSize: cfg.BATCH_SIZE,
      queryTimeoutConfigMs: cfg.QUERY_MAX_TIME_MS,
      effectiveBudgetsMs: {
        overallDeadlineMs: cfg.OVERALL_DEADLINE_MS,
        productScanStageMs: cfg.STAGE_DEADLINE_MS.productScan,
        parentScopeStageMs: cfg.STAGE_DEADLINE_MS.parentScope,
        classificationDiagnosticsStageMs: cfg.STAGE_DEADLINE_MS.classificationDiagnostics,
        historicalSlipStageMs: cfg.STAGE_DEADLINE_MS.historicalSlipAudit,
        perOperationTimeoutMs: cfg.QUERY_MAX_TIME_MS
      },
      timeoutSource: 'none',
      operationPhase: 'none',
      cursorCleanupDurationMs: 0,
      errorCategory: 'none',
      getMoreTimingLimitationNote: 'MongoDB Node driver cursor.next() abstracts buffered reads vs wire getMore round-trips unless driver command APM listeners are attached; batch boundaries are inferred at cursorBatchSize intervals.'
    },
    dataQuality: {
      productsWithIssues: 0,
      issueCounts: {},
      sampleProductIdsByIssue: {}
    },
    provenanceCoverage: {
      merchant_catalog: 0,
      shopping_slip_internal: 0,
      legacy_unmarked: 0,
      other_or_invalid: 0
    },
    persistedSearchMetaSummary: {
      [METADATA_LIFECYCLE_STATES.CURRENT]: 0,
      [METADATA_LIFECYCLE_STATES.STALE]: 0,
      [METADATA_LIFECYCLE_STATES.INVALID]: 0,
      [METADATA_LIFECYCLE_STATES.PROTECTED]: 0,
      [METADATA_LIFECYCLE_STATES.MISSING]: 0,
      [METADATA_LIFECYCLE_STATES.UNCLASSIFIED]: 0,
      [METADATA_LIFECYCLE_STATES.INTERNAL_SKIPPED]: 0
    },
    projectedEnrichmentCoverage: {
      automaticallyClassifiable: 0,
      multiCategoryCount: 0,
      ambiguousCount: 0,
      unclassifiedCount: 0,
      skippedInternalCount: 0,
      brandRecognizedCount: 0,
      brandCoverageRate: 0,
      taxonomyDistribution: {},
      brandDistribution: {}
    },
    storageEstimate: {
      scopeNote: 'Estimated MongoDB Product document BSON searchMeta growth only; does NOT estimate Atlas Search index storage.',
      estimateScope: 'full_catalog',
      isPartialEstimate: false,
      productsIncludedInEstimate: 0,
      productsExcludedFromEstimate: 0,
      exclusionReasons: {
        ambiguousNoMeta: 0,
        skippedInternalNoMeta: 0,
        alreadyUpToDate: 0
      },
      classifiedMetadataGrowthKB: 0,
      unclassifiedStubGrowthKB: 0,
      sampledCurrentBytesAvg: 0,
      estimatedAddedSearchMetaBytesAvg: 0,
      estimatedTotalCatalogGrowthBytes: 0,
      estimatedTotalCatalogGrowthKB: 0
    },
    classificationDiagnostics: null,
    parentScopeSummary: null,
    historicalSlipAudit: null,
    migrationReadiness: {
      readyForMetadataBackfill: false,
      blockingReasons: []
    },
    elapsedMs: 0,
    cleanupMs: 0
  };

  let totalCleanupMs = 0;
  const shopSet = new Set();
  const townSet = new Set();
  const sellableCandidateRefs = []; // { shopId, townId } for variant-aware sellable products
  const historicalCandidateProducts = historicalSlipOnly ? null : [];
  const rawDiagnosticEntries = [];
  const diagnosticCategoryTotals = {};
  const diagnosticReasonCounts = {};
  let sumBaselineBytes = 0;
  let sumClassifiedGrowthBytes = 0;
  let sumUnclassifiedGrowthBytes = 0;

  // =========================================================================
  // STAGE 1: Product Scan (single-pass projection, lifecycle & classification)
  // =========================================================================
  if (historicalSlipOnly) {
    summary.stages.productScan = makeStageReport({
      status: STAGE_STATUS.SKIPPED,
      deadlineMs: cfg.STAGE_DEADLINE_MS.productScan,
      reason: 'Skipped because --historical-slip-only mode was selected.',
      sufficientForDownstream: true
    });
  } else {
    const prodStarted = nowFn();
    const prodDeadlineAtMs = Math.min(prodStarted + cfg.STAGE_DEADLINE_MS.productScan, overallDeadlineAtMs);
    let prodStatus = STAGE_STATUS.COMPLETE;
    let prodReason = null;
    let prodCleanupMs = 0;
    let prodErrMeta = { timeoutSource: 'none', operationPhase: 'none', errorCategory: 'none' };
    let clsDurationMs = 0;
    let clsMaxMs = 0;
    let scanRes = null;

    try {
      scanRes = await streamBoundedCursor({
        stageName: 'productScan',
        model: guardedProductModel,
        filter: {},
        projection: READ_ONLY_PRODUCT_PROJECTION,
        sort: { _id: 1 },
        batchSize: cfg.BATCH_SIZE,
        defaultQueryMaxMs: cfg.QUERY_MAX_TIME_MS,
        stageDeadlineAtMs: prodDeadlineAtMs,
        overallDeadlineAtMs,
        nowFn,
        onDoc: (doc) => {
          if (summary.inventory.totalProducts >= cfg.MAX_SCAN_DOCS) {
            throw new AuditPartialBoundaryError(
              'TRUNCATED',
              'productScan',
              `Read-only catalog audit stopped at scan cap (${cfg.MAX_SCAN_DOCS} docs); more documents remain.`,
              { operationPhase: 'on_doc_processing', errorCategory: 'truncation_cap' }
            );
          }
          summary.inventory.totalProducts += 1;

          const isAvail = doc.isAvailable === true;
          const hasStock = Number(doc.stock) > 0;
          if (isAvail) summary.inventory.docLevelAvailableProducts += 1;
          else summary.inventory.docLevelUnavailableProducts += 1;
          if (hasStock) summary.inventory.docLevelInStockProducts += 1;
          else summary.inventory.docLevelOutOfStockProducts += 1;
          if (isAvail && hasStock) summary.inventory.docLevelAvailableAndInStockProducts += 1;

          const sId = normalizeId(doc.shop);
          const tId = normalizeId(doc.town);
          if (sId) shopSet.add(sId);
          if (tId) townSet.add(tId);

          if (isVariantAwareSellable(doc)) {
            summary.inventory.variantAwareSellableProducts += 1;
            if (doc.catalogSource !== 'shopping_slip_internal') {
              sellableCandidateRefs.push({ shopId: sId, townId: tId });
            }
          }

          if (Array.isArray(doc.variants) && doc.variants.length > 0) summary.inventory.withVariantsCount += 1;
          if (Array.isArray(doc.colorVariants) && doc.colorVariants.length > 0) summary.inventory.withColorVariantsCount += 1;

          const catKey = sanitizeDiagnosticText(doc.category || '(missing)', 60) || '(missing)';
          summary.inventory.byExistingCategory[catKey] = (summary.inventory.byExistingCategory[catKey] || 0) + 1;

          const fieldIssues = detectMalformedProductFields(doc);
          if (fieldIssues.length > 0) {
            summary.dataQuality.productsWithIssues += 1;
            for (const iss of fieldIssues) {
              summary.dataQuality.issueCounts[iss] = (summary.dataQuality.issueCounts[iss] || 0) + 1;
              if (!summary.dataQuality.sampleProductIdsByIssue[iss]) summary.dataQuality.sampleProductIdsByIssue[iss] = [];
              if (summary.dataQuality.sampleProductIdsByIssue[iss].length < cfg.MAX_ISSUE_SAMPLES) {
                summary.dataQuality.sampleProductIdsByIssue[iss].push(normalizeId(doc._id));
              }
            }
          }

          if (doc.catalogSource === 'merchant_catalog') summary.provenanceCoverage.merchant_catalog += 1;
          else if (doc.catalogSource === 'shopping_slip_internal') summary.provenanceCoverage.shopping_slip_internal += 1;
          else if (doc.catalogSource === undefined || doc.catalogSource === null || doc.catalogSource === '') summary.provenanceCoverage.legacy_unmarked += 1;
          else summary.provenanceCoverage.other_or_invalid += 1;

          // 1. Pure persisted metadata inspection (does NOT invoke projected classifier!)
          const persistedState = classifyPersistedSearchMetaOnly(doc);
          if (Object.prototype.hasOwnProperty.call(summary.persistedSearchMetaSummary, persistedState)) {
            summary.persistedSearchMetaSummary[persistedState] += 1;
          }

          // 2. Single-pass projected classification reused across coverage, diagnostics & storage
          const clsStart = nowFn();
          const gen = classifyProductFn(doc);
          const clsSingleMs = Math.max(0, nowFn() - clsStart);
          clsDurationMs += clsSingleMs;
          if (clsSingleMs > clsMaxMs) clsMaxMs = clsSingleMs;
          const outcome = gen?.classification?.outcome;
          if (outcome === CLASSIFICATION_OUTCOMES.SKIPPED_INTERNAL) {
            summary.projectedEnrichmentCoverage.skippedInternalCount += 1;
          } else if (outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS) {
            summary.projectedEnrichmentCoverage.ambiguousCount += 1;
          } else if (outcome === CLASSIFICATION_OUTCOMES.UNCLASSIFIED) {
            summary.projectedEnrichmentCoverage.unclassifiedCount += 1;
          } else if (outcome === CLASSIFICATION_OUTCOMES.CLASSIFIED || outcome === CLASSIFICATION_OUTCOMES.MULTI_CATEGORY) {
            summary.projectedEnrichmentCoverage.automaticallyClassifiable += 1;
            if (outcome === CLASSIFICATION_OUTCOMES.MULTI_CATEGORY) {
              summary.projectedEnrichmentCoverage.multiCategoryCount += 1;
            }
          }

          const taxKey = gen?.searchMeta?.primaryTaxonomyId || 'unclassified_or_skipped';
          summary.projectedEnrichmentCoverage.taxonomyDistribution[taxKey] =
            (summary.projectedEnrichmentCoverage.taxonomyDistribution[taxKey] || 0) + 1;

          if (gen?.searchMeta?.brand) {
            summary.projectedEnrichmentCoverage.brandRecognizedCount += 1;
            const bKey = gen.searchMeta.brand;
            summary.projectedEnrichmentCoverage.brandDistribution[bKey] =
              (summary.projectedEnrichmentCoverage.brandDistribution[bKey] || 0) + 1;
          }

          // Storage accounting with explicit inclusion/exclusion reconciliation
          sumBaselineBytes += estimateBsonBytesApprox(doc);
          if (!gen?.searchMeta) {
            summary.storageEstimate.productsExcludedFromEstimate += 1;
            if (outcome === CLASSIFICATION_OUTCOMES.SKIPPED_INTERNAL) {
              summary.storageEstimate.exclusionReasons.skippedInternalNoMeta += 1;
            } else {
              summary.storageEstimate.exclusionReasons.ambiguousNoMeta += 1;
            }
          } else if (persistedState === METADATA_LIFECYCLE_STATES.CURRENT || persistedState === METADATA_LIFECYCLE_STATES.PROTECTED) {
            summary.storageEstimate.productsExcludedFromEstimate += 1;
            summary.storageEstimate.exclusionReasons.alreadyUpToDate += 1;
          } else {
            const prevB = doc.searchMeta ? estimateBsonBytesApprox({ searchMeta: doc.searchMeta }) : 0;
            const nextB = estimateBsonBytesApprox({ searchMeta: gen.searchMeta });
            const deltaB = Math.max(0, nextB - prevB);
            summary.storageEstimate.productsIncludedInEstimate += 1;
            if (outcome === CLASSIFICATION_OUTCOMES.UNCLASSIFIED) {
              sumUnclassifiedGrowthBytes += deltaB;
            } else {
              sumClassifiedGrowthBytes += deltaB;
            }
          }

          // Collect sanitized gap diagnostic item only when opted in
          if (includeClassificationGaps && (outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS || outcome === CLASSIFICATION_OUTCOMES.UNCLASSIFIED)) {
            const entry = buildSanitizedGapEntry(doc, gen);
            diagnosticCategoryTotals[entry.category] = (diagnosticCategoryTotals[entry.category] || 0) + 1;
            diagnosticReasonCounts[entry.reasonCode] = (diagnosticReasonCounts[entry.reasonCode] || 0) + 1;
            if (rawDiagnosticEntries.length < cfg.HISTORICAL_LIMITS.MAX_BUFFERED_RECORDS) {
              rawDiagnosticEntries.push(entry);
            }
          }

          if (historicalCandidateProducts && historicalCandidateProducts.length < cfg.HISTORICAL_LIMITS.MAX_BUFFERED_RECORDS) {
            historicalCandidateProducts.push({
              _id: doc._id,
              name: doc.name,
              unit: doc.unit,
              stock: doc.stock,
              description: doc.description,
              shop: doc.shop,
              variants: doc.variants,
              colorVariants: doc.colorVariants,
              catalogSource: doc.catalogSource,
              isInternalSlipGenerated: doc.isInternalSlipGenerated,
              legacyCatalogSource: doc.legacyCatalogSource
            });
          }
        }
      });
      prodCleanupMs = scanRes.cleanupDurationMs;
      summary.diagnostics.productCursorInitMs = Math.round(scanRes.cursorInitMs * 100) / 100;
      summary.diagnostics.timeToFirstProductMs = scanRes.timeToFirstProductMs !== null
        ? Math.round(scanRes.timeToFirstProductMs * 100) / 100
        : null;
    } catch (err) {
      const cls = classifyAuditDriverError(err, err?.auditPhase || (summary.inventory.totalProducts === 0 ? 'initial_find' : 'getMore_batch'));
      prodErrMeta = {
        timeoutSource: cls.timeoutSource,
        operationPhase: cls.operationPhase,
        errorCategory: cls.errorCategory
      };
      if (err instanceof AuditPartialBoundaryError || cls.isTimeout) {
        prodStatus = (err?.kind === 'TRUNCATED') ? STAGE_STATUS.PARTIAL_TRUNCATED : STAGE_STATUS.PARTIAL_TIMEOUT;
        prodReason = err.message;
      } else {
        prodStatus = STAGE_STATUS.FAILED;
        prodReason = err.message;
      }
    }

    totalCleanupMs += prodCleanupMs;
    const prodRawElapsedMs = Math.max(0, nowFn() - prodStarted - prodCleanupMs);
    const roundedClsTotalMs = Math.round(clsDurationMs * 100) / 100;
    summary.diagnostics.successfullyScannedProducts = summary.inventory.totalProducts;
    summary.diagnostics.classificationDurationMs = roundedClsTotalMs;
    summary.diagnostics.classificationAvgMs = summary.inventory.totalProducts > 0
      ? Math.round((clsDurationMs / summary.inventory.totalProducts) * 1000) / 1000
      : 0;
    summary.diagnostics.classificationMaxMs = Math.round(clsMaxMs * 1000) / 1000;
    summary.diagnostics.productIterationDurationMs = Math.round(Math.max(0, prodRawElapsedMs - clsDurationMs) * 100) / 100;
    summary.diagnostics.cursorCleanupDurationMs += Math.round(prodCleanupMs * 100) / 100;
    summary.diagnostics.timeoutSource = prodErrMeta.timeoutSource;
    summary.diagnostics.operationPhase = prodErrMeta.operationPhase;
    summary.diagnostics.errorCategory = prodErrMeta.errorCategory;

    summary.completeness.scannedProducts = summary.inventory.totalProducts;
    summary.inventory.distinctShopCount = shopSet.size;
    summary.inventory.distinctTownCount = townSet.size;
    const prodComplete = prodStatus === STAGE_STATUS.COMPLETE;
    summary.inventory.countScope = prodComplete ? 'full_catalog' : 'observed_scanned_subset_only';
    summary.inventory.isObservedPartialCount = !prodComplete;
    summary.storageEstimate.estimateScope = prodComplete ? 'full_catalog' : 'partial_scanned_subset_only';
    summary.storageEstimate.isPartialEstimate = !prodComplete;

    const nonInternalCount = Math.max(0, summary.inventory.totalProducts - summary.projectedEnrichmentCoverage.skippedInternalCount);
    summary.projectedEnrichmentCoverage.brandCoverageRate = nonInternalCount > 0
      ? Math.round((summary.projectedEnrichmentCoverage.brandRecognizedCount / nonInternalCount) * 10000) / 10000
      : 0;

    const totalGrowthBytes = sumClassifiedGrowthBytes + sumUnclassifiedGrowthBytes;
    if (summary.inventory.totalProducts > 0) {
      summary.storageEstimate.sampledCurrentBytesAvg = Math.round(sumBaselineBytes / summary.inventory.totalProducts);
    }
    if (summary.storageEstimate.productsIncludedInEstimate > 0) {
      summary.storageEstimate.estimatedAddedSearchMetaBytesAvg = Math.round(
        totalGrowthBytes / summary.storageEstimate.productsIncludedInEstimate
      );
    }
    summary.storageEstimate.classifiedMetadataGrowthKB = Math.round((sumClassifiedGrowthBytes / 1024) * 100) / 100;
    summary.storageEstimate.unclassifiedStubGrowthKB = Math.round((sumUnclassifiedGrowthBytes / 1024) * 100) / 100;
    summary.storageEstimate.estimatedTotalCatalogGrowthBytes = totalGrowthBytes;
    summary.storageEstimate.estimatedTotalCatalogGrowthKB = Math.round((totalGrowthBytes / 1024) * 100) / 100;

    summary.stages.productScan = makeStageReport({
      status: prodStatus,
      deadlineMs: cfg.STAGE_DEADLINE_MS.productScan,
      elapsedMs: Math.round(prodRawElapsedMs),
      cleanupMs: Math.round(prodCleanupMs),
      docsScanned: summary.inventory.totalProducts,
      limits: {
        maxScanDocs: cfg.MAX_SCAN_DOCS,
        batchSize: cfg.BATCH_SIZE,
        queryTimeoutMs: cfg.QUERY_MAX_TIME_MS
      },
      reason: prodReason,
      sufficientForDownstream: prodStatus === STAGE_STATUS.COMPLETE,
      extra: {
        timeoutSource: prodErrMeta.timeoutSource,
        operationPhase: prodErrMeta.operationPhase,
        errorCategory: prodErrMeta.errorCategory
      }
    });
  }

  // =========================================================================
  // STAGE 2: Parent Scope (Shop & Town availability + order-acceptance distinction)
  // =========================================================================
  if (historicalSlipOnly) {
    summary.stages.parentScope = makeStageReport({
      status: STAGE_STATUS.SKIPPED,
      deadlineMs: cfg.STAGE_DEADLINE_MS.parentScope,
      reason: 'Skipped because --historical-slip-only mode was selected.',
      sufficientForDownstream: true
    });
  } else if (!guardedShopModel || !guardedTownModel) {
    summary.stages.parentScope = makeStageReport({
      status: STAGE_STATUS.BLOCKED_BY_DEPENDENCY,
      deadlineMs: cfg.STAGE_DEADLINE_MS.parentScope,
      reason: 'ShopModel and TownModel were not provided.',
      sufficientForDownstream: false
    });
  } else {
    const parentStarted = nowFn();
    const parentDeadlineAtMs = Math.min(parentStarted + cfg.STAGE_DEADLINE_MS.parentScope, overallDeadlineAtMs);
    let parentCleanupMs = 0;
    let parentStatus = STAGE_STATUS.COMPLETE;
    let parentReason = null;
    const shops = [];
    const towns = [];

    try {
      const shopRes = await streamBoundedCursor({
        stageName: 'parentScope',
        model: guardedShopModel,
        filter: {},
        projection: '_id isActive isAcceptingOrders town category',
        batchSize: cfg.BATCH_SIZE,
        defaultQueryMaxMs: cfg.QUERY_MAX_TIME_MS,
        stageDeadlineAtMs: parentDeadlineAtMs,
        overallDeadlineAtMs,
        nowFn,
        onDoc: (doc) => { shops.push(doc); }
      });
      parentCleanupMs += shopRes.cleanupDurationMs;

      const townRes = await streamBoundedCursor({
        stageName: 'parentScope',
        model: guardedTownModel,
        filter: {},
        projection: '_id isActive',
        batchSize: cfg.BATCH_SIZE,
        defaultQueryMaxMs: cfg.QUERY_MAX_TIME_MS,
        stageDeadlineAtMs: parentDeadlineAtMs,
        overallDeadlineAtMs,
        nowFn,
        onDoc: (doc) => { towns.push(doc); }
      });
      parentCleanupMs += townRes.cleanupDurationMs;

      const activeTownIds = new Set(towns.filter((t) => t.isActive === true).map((t) => normalizeId(t._id)));
      const shopMap = new Map(shops.map((s) => [normalizeId(s._id), s]));

      let activeParentCheckoutEligible = 0;
      let activeParentBrowsingOnly = 0;
      for (const ref of sellableCandidateRefs) {
        if (!activeTownIds.has(ref.townId)) continue;
        const shop = shopMap.get(ref.shopId);
        if (!shop || shop.isActive !== true) continue;
        activeParentBrowsingOnly += 1;
        if (shop.isAcceptingOrders !== false) {
          activeParentCheckoutEligible += 1;
        }
      }

      summary.inventory.activeParentScopeSellableProducts = activeParentCheckoutEligible;
      const isProdComplete = historicalSlipOnly || summary.stages.productScan?.status === STAGE_STATUS.COMPLETE;
      summary.parentScopeSummary = {
        totalTowns: towns.length,
        activeTowns: activeTownIds.size,
        totalShops: shops.length,
        activeShops: shops.filter((s) => s.isActive === true).length,
        inactiveShops: shops.filter((s) => s.isActive !== true).length,
        temporarilyClosedShops: shops.filter((s) => s.isActive === true && s.isAcceptingOrders === false).length,
        shopsAcceptingOrders: shops.filter((s) => s.isActive === true && s.isAcceptingOrders !== false).length,
        browsingEligibleProducts: activeParentBrowsingOnly,
        checkoutEligibleProducts: activeParentCheckoutEligible,
        productCountsScope: isProdComplete ? 'full_catalog' : 'observed_scanned_subset_only',
        eligibilityDisclaimer: 'Parent-scope counts enforce active town, active shop, and isAcceptingOrders; cart/delivery/slot rules still govern runtime checkout.'
      };
    } catch (err) {
      if (err instanceof AuditPartialBoundaryError || isTimeoutOrAbortError(err)) {
        parentStatus = (err.kind === 'TIMEOUT' || isTimeoutOrAbortError(err)) ? STAGE_STATUS.PARTIAL_TIMEOUT : STAGE_STATUS.PARTIAL_TRUNCATED;
        parentReason = err.message;
      } else {
        parentStatus = STAGE_STATUS.FAILED;
        parentReason = err.message;
      }
    }

    totalCleanupMs += parentCleanupMs;
    summary.stages.parentScope = makeStageReport({
      status: parentStatus,
      deadlineMs: cfg.STAGE_DEADLINE_MS.parentScope,
      elapsedMs: Math.max(0, nowFn() - parentStarted - parentCleanupMs),
      cleanupMs: parentCleanupMs,
      docsScanned: shops.length + towns.length,
      limits: { batchSize: cfg.BATCH_SIZE },
      reason: parentReason,
      sufficientForDownstream: parentStatus === STAGE_STATUS.COMPLETE
    });
  }

  // =========================================================================
  // STAGE 3: Classification-Gap Diagnostics (opt-in, sanitized, stratified)
  // =========================================================================
  if (historicalSlipOnly || !includeClassificationGaps) {
    summary.stages.classificationDiagnostics = makeStageReport({
      status: STAGE_STATUS.SKIPPED,
      deadlineMs: cfg.STAGE_DEADLINE_MS.classificationDiagnostics,
      reason: historicalSlipOnly
        ? 'Skipped in --historical-slip-only mode.'
        : 'Opt-in --include-classification-gaps flag not requested.',
      sufficientForDownstream: true
    });
  } else {
    const diagStarted = nowFn();
    const diagDeadlineAtMs = Math.min(diagStarted + cfg.STAGE_DEADLINE_MS.classificationDiagnostics, overallDeadlineAtMs);
    if (nowFn() > diagDeadlineAtMs) {
      summary.stages.classificationDiagnostics = makeStageReport({
        status: STAGE_STATUS.PARTIAL_TIMEOUT,
        deadlineMs: cfg.STAGE_DEADLINE_MS.classificationDiagnostics,
        elapsedMs: 0,
        reason: 'Overall deadline expired before classificationDiagnostics ran.',
        sufficientForDownstream: false
      });
    } else {
      const totalEligible = summary.projectedEnrichmentCoverage.ambiguousCount + summary.projectedEnrichmentCoverage.unclassifiedCount;
      const sampled = selectStratifiedDiagnosticSamples(rawDiagnosticEntries, classificationGapLimit);
      const productScanComplete = summary.stages.productScan?.status === STAGE_STATUS.COMPLETE;
      const truncatedBySampleLimit = sampled.length < totalEligible;
      const incompleteSourceData = !productScanComplete;
      const diagStatus = productScanComplete
        ? STAGE_STATUS.COMPLETE
        : (summary.stages.productScan?.status || STAGE_STATUS.PARTIAL_TRUNCATED);

      let diagReason = null;
      if (incompleteSourceData && truncatedBySampleLimit) {
        diagReason = 'Source productScan incomplete AND diagnostic sample capped by classificationGapLimit.';
      } else if (incompleteSourceData) {
        diagReason = 'Source productScan incomplete; diagnostic entries reflect only observed scanned subset.';
      } else if (truncatedBySampleLimit) {
        diagReason = 'Diagnostic sample capped by classificationGapLimit.';
      }

      summary.classificationDiagnostics = {
        totalEligibleDiagnosticProducts: totalEligible,
        includedCount: sampled.length,
        omittedCount: Math.max(0, totalEligible - sampled.length),
        isSampleComplete: sampled.length === totalEligible && productScanComplete,
        incompleteSourceData,
        sourceDataStatus: summary.stages.productScan?.status || 'UNKNOWN',
        samplingStrategy: 'deterministic_category_stratified_round_robin',
        limitApplied: classificationGapLimit,
        truncatedByLimit: truncatedBySampleLimit,
        truncatedBySampleLimit,
        summaryByCategory: diagnosticCategoryTotals,
        reasonCodeDistribution: diagnosticReasonCounts,
        entries: sampled
      };
      summary.stages.classificationDiagnostics = makeStageReport({
        status: diagStatus,
        deadlineMs: cfg.STAGE_DEADLINE_MS.classificationDiagnostics,
        elapsedMs: Math.round(Math.max(0, nowFn() - diagStarted)),
        docsScanned: rawDiagnosticEntries.length,
        limits: { classificationGapLimit },
        reason: diagReason,
        sufficientForDownstream: diagStatus === STAGE_STATUS.COMPLETE
      });
    }
  }

  // =========================================================================
  // STAGE 4: Bounded Historical Shopping Slip Provenance Audit
  // =========================================================================
  const productScanStatus = summary.stages.productScan?.status;
  const productScanIncomplete = !historicalSlipOnly && productScanStatus !== STAGE_STATUS.COMPLETE;

  if (skipHistoricalSlipAudit) {
    summary.stages.historicalSlipAudit = makeStageReport({
      status: STAGE_STATUS.SKIPPED,
      deadlineMs: cfg.STAGE_DEADLINE_MS.historicalSlipAudit,
      reason: 'Skipped because --skip-historical-slip-audit was requested.',
      sufficientForDownstream: false
    });
  } else if (productScanIncomplete && summary.inventory.totalProducts === 0) {
    summary.stages.historicalSlipAudit = makeStageReport({
      status: STAGE_STATUS.BLOCKED_BY_DEPENDENCY,
      deadlineMs: cfg.STAGE_DEADLINE_MS.historicalSlipAudit,
      reason: `Blocked by incomplete productScan (${productScanStatus}): 0 products scanned due to scan interruption; zero scanned products does NOT imply zero legacy candidates.`,
      sufficientForDownstream: false,
      extra: {
        isPartialScope: true,
        zeroScannedDoesNotImplyZeroLegacy: true,
        upstreamProductScanStatus: productScanStatus
      }
    });
    summary.historicalSlipAudit = null;
  } else {
    const histRes = await runBoundedHistoricalSlipAudit({
      candidateProducts: historicalCandidateProducts,
      ProductModel: guardedProductModel,
      SlipModel: guardedSlipModel,
      OrderModel: guardedOrderModel,
      batchSize: cfg.BATCH_SIZE,
      defaultQueryMaxMs: cfg.QUERY_MAX_TIME_MS,
      stageDeadlineMs: cfg.STAGE_DEADLINE_MS.historicalSlipAudit,
      overallDeadlineAtMs,
      limits: cfg.HISTORICAL_LIMITS,
      nowFn
    });

    if (productScanIncomplete) {
      const downgradedStatus = histRes.stage.status === STAGE_STATUS.COMPLETE
        ? STAGE_STATUS.PARTIAL_TRUNCATED
        : histRes.stage.status;
      histRes.stage = makeStageReport({
        status: downgradedStatus,
        deadlineMs: cfg.STAGE_DEADLINE_MS.historicalSlipAudit,
        elapsedMs: histRes.stage.elapsedMs,
        cleanupMs: histRes.stage.cleanupMs,
        docsScanned: histRes.stage.docsScanned,
        limits: histRes.stage.limits,
        reason: `Partial-scope provenance check over incomplete productScan subset (${summary.inventory.totalProducts} scanned, status=${productScanStatus})${histRes.stage.reason ? `: ${histRes.stage.reason}` : '.'}`,
        sufficientForDownstream: false,
        extra: {
          counters: histRes.stage.counters,
          isPartialScope: true,
          upstreamProductScanStatus: productScanStatus
        }
      });
      if (histRes.audit) {
        histRes.audit.isPartialScope = true;
        histRes.audit.scopeNote = 'Observed scanned subset only; incomplete productScan means unseen legacy candidates may exist in un-scanned catalog documents.';
      }
    }

    summary.stages.historicalSlipAudit = histRes.stage;
    summary.historicalSlipAudit = histRes.audit;
    totalCleanupMs += histRes.stage.cleanupMs || 0;
  }

  // =========================================================================
  // OVERALL STATUS, COMPLETENESS & MIGRATION READINESS RECONCILIATION
  // =========================================================================
  const executedStages = Object.entries(summary.stages).filter(([, s]) => s && s.status !== STAGE_STATUS.SKIPPED);
  const failedStage = executedStages.find(([, s]) => s.status === STAGE_STATUS.FAILED);
  const timeoutStage = executedStages.find(([, s]) => s.status === STAGE_STATUS.PARTIAL_TIMEOUT);
  const truncatedStage = executedStages.find(([, s]) => s.status === STAGE_STATUS.PARTIAL_TRUNCATED);
  const blockedStage = executedStages.find(([, s]) => s.status === STAGE_STATUS.BLOCKED_BY_DEPENDENCY);

  if (failedStage) {
    summary.auditStatus = STAGE_STATUS.FAILED;
    summary.completeness.truncationReason = failedStage[1].reason;
  } else if (timeoutStage) {
    summary.auditStatus = STAGE_STATUS.PARTIAL_TIMEOUT;
    summary.completeness.timedOut = true;
    summary.completeness.timeoutStage = timeoutStage[0];
    summary.completeness.truncationReason = timeoutStage[1].reason;
  } else if (truncatedStage) {
    summary.auditStatus = STAGE_STATUS.PARTIAL_TRUNCATED;
    summary.completeness.truncated = true;
    summary.completeness.truncationReason = truncatedStage[1].reason;
  } else if (blockedStage) {
    summary.auditStatus = STAGE_STATUS.BLOCKED_BY_DEPENDENCY;
    summary.completeness.truncationReason = blockedStage[1].reason;
  } else {
    summary.auditStatus = STAGE_STATUS.COMPLETE;
  }
  summary.completeness.isComplete = summary.auditStatus === STAGE_STATUS.COMPLETE;
  if (!summary.completeness.isComplete && (summary.completeness.timedOut || (summary.inventory.totalProducts > 0 && failedStage))) {
    summary.completeness.truncated = true;
  }

  const blockingReasons = [];
  if (!historicalSlipOnly && summary.stages.productScan?.status !== STAGE_STATUS.COMPLETE) {
    blockingReasons.push(`PRODUCT_SCAN_${summary.stages.productScan?.status || 'INCOMPLETE'}`);
  }
  if (summary.stages.historicalSlipAudit?.status !== STAGE_STATUS.COMPLETE || !summary.stages.historicalSlipAudit?.sufficientForDownstream) {
    blockingReasons.push(`MANDATORY_HISTORICAL_PROVENANCE_${summary.stages.historicalSlipAudit?.status || 'INCOMPLETE'}`);
  }
  if (historicalSlipOnly) {
    blockingReasons.push('PRODUCT_SCAN_SKIPPED_IN_HISTORICAL_ONLY_MODE');
  }
  summary.migrationReadiness = {
    readyForMetadataBackfill: blockingReasons.length === 0,
    blockingReasons
  };

  summary.diagnostics.cursorCleanupDurationMs = Math.round(totalCleanupMs * 100) / 100;
  summary.cleanupMs = Math.round(totalCleanupMs);
  summary.elapsedMs = Math.round(Math.max(0, nowFn() - auditStartedAtMs - totalCleanupMs));
  return summary;
}

function parseIntCliFlag(argv, prefix, bounds) {
  const hit = argv.find((a) => a.startsWith(prefix));
  if (!hit) return { present: false, value: null, invalid: false };
  const raw = hit.slice(prefix.length).trim();
  const parsed = Number(raw);
  if (!raw || !Number.isInteger(parsed) || parsed < bounds.min || parsed > bounds.max) {
    return { present: true, value: null, invalid: true, raw };
  }
  return { present: true, value: parsed, invalid: false };
}

function parseReadOnlyCliArgs(argv = []) {
  const args = new Set(argv);
  const getVal = (prefix) => {
    const hit = argv.find((a) => a.startsWith(prefix));
    return hit ? hit.slice(prefix.length).trim() : '';
  };
  const gapRes = parseIntCliFlag(argv, '--classification-gap-limit=', {
    min: 1,
    max: DEFAULT_AUDIT_BUDGETS.CLASSIFICATION_GAP_LIMIT_MAX
  });
  const batchRes = parseIntCliFlag(argv, '--batch-size=', AUDIT_BUDGET_BOUNDS.BATCH_SIZE);
  const queryMaxRes = parseIntCliFlag(argv, '--query-max-time-ms=', AUDIT_BUDGET_BOUNDS.QUERY_MAX_TIME_MS);
  const prodStageRes = parseIntCliFlag(argv, '--product-scan-deadline-ms=', AUDIT_BUDGET_BOUNDS.STAGE_DEADLINE_MS);
  const overallRes = parseIntCliFlag(argv, '--overall-deadline-ms=', AUDIT_BUDGET_BOUNDS.OVERALL_DEADLINE_MS);
  const retriesRes = parseIntCliFlag(argv, '--max-connect-retries=', AUDIT_BUDGET_BOUNDS.MAX_CONNECT_RETRIES);

  return {
    allowReadOnlyConnect: args.has('--allow-read-only-connect'),
    useAuditEnv: args.has('--use-audit-env'),
    legacyUseEnvUri: args.has('--use-env-uri'),
    confirmCluster: getVal('--confirm-cluster='),
    confirmDb: getVal('--confirm-db='),
    confirmCollection: getVal('--confirm-collection=') || 'products',
    verifyIdentityOnly: args.has('--verify-identity-only'),
    skipHistoricalSlipAudit: args.has('--skip-historical-slip-audit'),
    historicalSlipOnly: args.has('--historical-slip-only'),
    includeClassificationGaps: args.has('--include-classification-gaps'),
    hasExplicitGapLimit: gapRes.present,
    invalidGapLimit: gapRes.invalid,
    classificationGapLimit: gapRes.present && !gapRes.invalid
      ? gapRes.value
      : DEFAULT_AUDIT_BUDGETS.CLASSIFICATION_GAP_LIMIT_DEFAULT,
    batchSizeOpt: batchRes,
    queryMaxTimeMsOpt: queryMaxRes,
    productScanDeadlineMsOpt: prodStageRes,
    overallDeadlineMsOpt: overallRes,
    maxConnectRetriesOpt: retriesRes
  };
}

function validateCliArgsCombination(opts) {
  if (opts.legacyUseEnvUri) {
    return '--use-env-uri (MONGODB_URI) is disabled for safety. Use --use-audit-env with dedicated read-only JESFI_AUDIT_MONGODB_URI.';
  }
  if (!opts.allowReadOnlyConnect || !opts.useAuditEnv || !opts.confirmCluster || !opts.confirmDb) {
    return 'Connection blocked until explicit flags provided: --allow-read-only-connect --use-audit-env --confirm-cluster=<clusterHost> --confirm-db=<dbName> [--confirm-collection=products]';
  }
  if (opts.skipHistoricalSlipAudit && opts.historicalSlipOnly) {
    return 'Incompatible flags: --skip-historical-slip-audit cannot be combined with --historical-slip-only.';
  }
  if (opts.verifyIdentityOnly && (opts.skipHistoricalSlipAudit || opts.historicalSlipOnly || opts.includeClassificationGaps || opts.hasExplicitGapLimit)) {
    return 'Incompatible flags: --verify-identity-only cannot be combined with catalog audit stage flags.';
  }
  if (opts.historicalSlipOnly && (opts.includeClassificationGaps || opts.hasExplicitGapLimit)) {
    return 'Incompatible flags: --historical-slip-only cannot be combined with --include-classification-gaps or --classification-gap-limit.';
  }
  if (opts.hasExplicitGapLimit && !opts.includeClassificationGaps) {
    return 'Invalid flags: --classification-gap-limit requires --include-classification-gaps.';
  }
  if (opts.invalidGapLimit) {
    return `Invalid --classification-gap-limit value (must be integer 1..${DEFAULT_AUDIT_BUDGETS.CLASSIFICATION_GAP_LIMIT_MAX}).`;
  }
  if (opts.batchSizeOpt?.invalid) {
    return `Invalid --batch-size value (must be integer ${AUDIT_BUDGET_BOUNDS.BATCH_SIZE.min}..${AUDIT_BUDGET_BOUNDS.BATCH_SIZE.max}).`;
  }
  if (opts.queryMaxTimeMsOpt?.invalid) {
    return `Invalid --query-max-time-ms value (must be integer ${AUDIT_BUDGET_BOUNDS.QUERY_MAX_TIME_MS.min}..${AUDIT_BUDGET_BOUNDS.QUERY_MAX_TIME_MS.max}).`;
  }
  if (opts.productScanDeadlineMsOpt?.invalid) {
    return `Invalid --product-scan-deadline-ms value (must be integer ${AUDIT_BUDGET_BOUNDS.STAGE_DEADLINE_MS.min}..${AUDIT_BUDGET_BOUNDS.STAGE_DEADLINE_MS.max}).`;
  }
  if (opts.overallDeadlineMsOpt?.invalid) {
    return `Invalid --overall-deadline-ms value (must be integer ${AUDIT_BUDGET_BOUNDS.OVERALL_DEADLINE_MS.min}..${AUDIT_BUDGET_BOUNDS.OVERALL_DEADLINE_MS.max}).`;
  }
  if (opts.maxConnectRetriesOpt?.invalid) {
    return `Invalid --max-connect-retries value (must be integer ${AUDIT_BUDGET_BOUNDS.MAX_CONNECT_RETRIES.min}..${AUDIT_BUDGET_BOUNDS.MAX_CONNECT_RETRIES.max}).`;
  }
  return null;
}

function extractClusterHostUnsafeInternal(uri) {
  if (!uri || typeof uri !== 'string') return '';
  const trimmed = uri.trim();
  const afterScheme = trimmed.replace(/^mongodb(?:\+srv)?:\/\//i, '');
  const atIdx = afterScheme.indexOf('@');
  const hostAndPath = atIdx >= 0 ? afterScheme.slice(atIdx + 1) : afterScheme;
  const slashIdx = hostAndPath.indexOf('/');
  const hostSegment = (slashIdx >= 0 ? hostAndPath.slice(0, slashIdx) : hostAndPath.split('?')[0]).trim();
  const firstHost = hostSegment.split(',')[0].split(':')[0].trim().toLowerCase();
  return firstHost;
}

function verifyExpectedClusterIdentity(rawUri, expectedCluster) {
  const actualHost = extractClusterHostUnsafeInternal(rawUri);
  const expectedNorm = String(expectedCluster || '').trim().toLowerCase();
  if (!actualHost || !expectedNorm) {
    return { matched: false, reason: 'Cluster host or expected cluster identifier is missing.' };
  }
  const matched =
    actualHost === expectedNorm ||
    actualHost.startsWith(`${expectedNorm}.`);
  return {
    matched,
    reason: matched ? null : 'Connected cluster host does not match --confirm-cluster expectation.'
  };
}

function inspectUriStructureSafely(uri) {
  if (!uri || typeof uri !== 'string') {
    return { present: false, scheme: null, defaultOrExplicitDb: 'unknown' };
  }
  const trimmed = uri.trim();
  const scheme = trimmed.startsWith('mongodb+srv://') ? 'mongodb+srv' : (trimmed.startsWith('mongodb://') ? 'mongodb' : 'invalid');
  const afterScheme = trimmed.replace(/^mongodb(?:\+srv)?:\/\//i, '');
  const atIdx = afterScheme.indexOf('@');
  const hostAndPath = atIdx >= 0 ? afterScheme.slice(atIdx + 1) : afterScheme;
  const slashIdx = hostAndPath.indexOf('/');
  const pathPlusQuery = slashIdx >= 0 ? hostAndPath.slice(slashIdx + 1) : '';
  const rawDbName = pathPlusQuery.split('?')[0].trim();
  const host = extractClusterHostUnsafeInternal(trimmed);
  const clusterPrefix = host ? host.split('.')[0] : '';
  const clusterFingerprintSha256 = host
    ? crypto.createHash('sha256').update(host).digest('hex').slice(0, 12)
    : null;
  return {
    present: true,
    scheme,
    hasCredentialsSegment: atIdx >= 0,
    explicitDbInPath: rawDbName || null,
    resolvedDefaultDbName: rawDbName || 'test',
    clusterLabelPrefix: clusterPrefix || null,
    clusterFingerprintSha256
  };
}

/**
 * Isolated connection + cluster/DB/collection verifier.
 * - Uses ONLY explicit `auditUri` (never falls back to production `MONGODB_URI`).
 * - Forces `autoIndex: false`, `autoCreate: false`, `bufferCommands: false`.
 * - Verifies cluster identity, database name, and required collection existence.
 * - Closes connection cleanly on any error or timeout via `try/finally` in caller or helper.
 */
async function openVerifiedReadOnlyAuditConnection({
  auditUri,
  confirmCluster,
  confirmDb,
  confirmCollection = 'products',
  maxConnectRetries = 1,
  retryDelayMs = 250,
  nowFn = defaultMonotonicNow,
  createConnectionFn = (uri, opts) => mongoose.createConnection(uri, opts)
}) {
  const uriInfo = inspectUriStructureSafely(auditUri);
  if (!uriInfo.present || uriInfo.scheme === 'invalid') {
    throw new Error('[Phase 3.1.1 Audit] Dedicated audit URI (JESFI_AUDIT_MONGODB_URI) is missing or invalid.');
  }

  const clusterCheck = verifyExpectedClusterIdentity(auditUri, confirmCluster);
  if (!clusterCheck.matched) {
    throw new Error(`[Phase 3.1.1 Audit] Cluster identity mismatch: ${clusterCheck.reason}`);
  }

  if (uriInfo.explicitDbInPath && uriInfo.explicitDbInPath !== confirmDb) {
    throw new Error(
      `[Phase 3.1.1 Audit] URI database path '${uriInfo.explicitDbInPath}' does not match --confirm-db='${confirmDb}'.`
    );
  }

  const clampedRetries = Math.min(AUDIT_BUDGET_BOUNDS.MAX_CONNECT_RETRIES.max, Math.max(0, Number(maxConnectRetries) || 0));
  const connOptions = {
    connectTimeoutMS: 10000,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 20000,
    maxPoolSize: 3,
    autoIndex: false,
    autoCreate: false,
    autoSearchIndex: false,
    bufferCommands: false,
    readPreference: 'primaryPreferred'
  };

  const connectStartedAt = nowFn();
  let lastErr = null;
  for (let attempt = 1; attempt <= clampedRetries + 1; attempt += 1) {
    let conn = null;
    try {
      conn = await createConnectionFn(auditUri, connOptions);
      if (conn && typeof conn.asPromise === 'function') {
        conn = await conn.asPromise();
      }

      const connectedDb = conn?.name || uriInfo.resolvedDefaultDbName || 'test';
      if (connectedDb !== confirmDb) {
        throw new Error(`Connected DB '${connectedDb}' does not match --confirm-db='${confirmDb}'. Aborting read-only audit.`);
      }

      const cols = await conn.db.listCollections({}, { nameOnly: true }).toArray();
      const collectionNames = cols.map((c) => c.name).sort();
      if (!collectionNames.includes(confirmCollection)) {
        throw new Error(`Expected collection '${confirmCollection}' missing in DB '${connectedDb}'.`);
      }

      return {
        conn,
        collectionNames,
        dbIdentity: {
          mode: 'live_read_only',
          clusterIdentityVerified: true,
          clusterLabelPrefix: uriInfo.clusterLabelPrefix,
          clusterFingerprintSha256: uriInfo.clusterFingerprintSha256,
          connectedDatabase: connectedDb,
          uriExplicitDbInPath: uriInfo.explicitDbInPath,
          verifiedCollection: confirmCollection,
          collectionCount: collectionNames.length,
          hasProductsCollection: collectionNames.includes('products'),
          hasShopsCollection: collectionNames.includes('shops'),
          hasTownsCollection: collectionNames.includes('towns'),
          autoIndex: false,
          autoCreate: false,
          autoSearchIndex: false,
          bufferCommands: false,
          connectAttempts: attempt,
          connectionAndIdentityMs: Math.round(Math.max(0, nowFn() - connectStartedAt))
        }
      };
    } catch (err) {
      if (conn && typeof conn.close === 'function') {
        await conn.close(true).catch(() => {});
      }
      lastErr = err;
      if (!isTransientNetworkOrSocketError(err) || attempt > clampedRetries) {
        throw err;
      }
      if (retryDelayMs > 0) {
        await new Promise((r) => setTimeout(r, retryDelayMs));
      }
    }
  }
  throw lastErr;
}

function buildIsolatedReadOnlyModels(conn) {
  const schemaOpts = {
    strict: false,
    autoIndex: false,
    autoCreate: false,
    autoSearchIndex: false,
    bufferCommands: false
  };
  const makeModel = (modelName, collectionName) =>
    conn.model(modelName, new mongoose.Schema({}, schemaOpts), collectionName);

  return {
    ProductModel: createReadOnlyModelGuard(makeModel('AuditProduct', 'products'), 'Product'),
    ShopModel: createReadOnlyModelGuard(makeModel('AuditShop', 'shops'), 'Shop'),
    TownModel: createReadOnlyModelGuard(makeModel('AuditTown', 'towns'), 'Town'),
    SlipModel: createReadOnlyModelGuard(makeModel('AuditShoppingSlip', 'shoppingslips'), 'ShoppingSlip'),
    OrderModel: createReadOnlyModelGuard(makeModel('AuditOrder', 'orders'), 'Order')
  };
}

async function runCli(env = process.env, argv = process.argv.slice(2)) {
  const opts = parseReadOnlyCliArgs(argv);
  const argErr = validateCliArgsCombination(opts);
  if (argErr) {
    console.error(`[Phase 3.2B Read-Only Audit] ${argErr}`);
    process.exit(2);
  }

  // Strictly read dedicated JESFI_AUDIT_MONGODB_URI ONLY (never loads backend/.env, never falls back to MONGODB_URI)
  const auditUri = env.JESFI_AUDIT_MONGODB_URI;
  if (!auditUri || !String(auditUri).trim()) {
    console.error('[Phase 3.2B Read-Only Audit] Missing JESFI_AUDIT_MONGODB_URI. Do not reuse production MONGODB_URI.');
    process.exit(2);
  }

  let conn = null;
  try {
    const maxConnectRetries = opts.maxConnectRetriesOpt?.present ? opts.maxConnectRetriesOpt.value : 1;
    const opened = await openVerifiedReadOnlyAuditConnection({
      auditUri,
      confirmCluster: opts.confirmCluster,
      confirmDb: opts.confirmDb,
      confirmCollection: opts.confirmCollection,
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
    if (opts.productScanDeadlineMsOpt?.present) {
      cliBudgets.STAGE_DEADLINE_MS = { productScan: opts.productScanDeadlineMsOpt.value };
    }

    const models = buildIsolatedReadOnlyModels(conn);
    const report = await runCatalogReadinessAudit({
      ...models,
      dbIdentity: opened.dbIdentity,
      budgets: cliBudgets,
      options: {
        skipHistoricalSlipAudit: opts.skipHistoricalSlipAudit,
        historicalSlipOnly: opts.historicalSlipOnly,
        includeClassificationGaps: opts.includeClassificationGaps,
        classificationGapLimit: opts.classificationGapLimit
      }
    });
    console.log(JSON.stringify(report, null, 2));
    if (report.auditStatus !== STAGE_STATUS.COMPLETE) {
      process.exitCode = 3;
    }
  } finally {
    if (conn && typeof conn.close === 'function') {
      await conn.close(true).catch(() => {});
    }
  }
}

if (require.main === module) {
  runCli().catch((err) => {
    const cls = classifyAuditDriverError(err, 'connection_or_cli');
    console.error(`[Phase 3.2D Read-Only Audit Error] [${cls.errorCategory}]:`, err.message);
    process.exit(1);
  });
}

module.exports = {
  STAGE_STATUS,
  AUDIT_BUDGET_BOUNDS,
  DEFAULT_STAGE_DEADLINES_MS,
  DEFAULT_HISTORICAL_LIMITS,
  DEFAULT_AUDIT_BUDGETS,
  READ_ONLY_PRODUCT_PROJECTION,
  REQUIRED_AUDIT_PROJECTION_FIELDS,
  FORBIDDEN_AUDIT_PROJECTION_FIELDS,
  AuditPartialBoundaryError,
  defaultMonotonicNow,
  normalizeId,
  clampQueryBudgetMs,
  isTimeoutOrAbortError,
  streamBoundedCursor,
  validateAuditProjectionCompleteness,
  validateAggregatePipelineReadOnly,
  createReadOnlyModelGuard,
  detectMalformedProductFields,
  classifyAuditDriverError,
  inspectUriStructureSafely,
  verifyExpectedClusterIdentity,
  openVerifiedReadOnlyAuditConnection,
  buildIsolatedReadOnlyModels,
  classifyPersistedSearchMetaOnly,
  isVariantAwareSellable,
  sanitizeDiagnosticText,
  buildSanitizedGapEntry,
  selectStratifiedDiagnosticSamples,
  parseReadOnlyCliArgs,
  validateCliArgsCombination,
  runCatalogReadinessAudit,
  runCli
};
