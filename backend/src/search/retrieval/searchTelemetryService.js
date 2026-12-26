'use strict';

/**
 * Privacy-Safe Aggregate Search Telemetry & Observability Service (Phase 2C.4)
 *
 * Strictly stores ONLY bounded fixed-cardinality numeric counters & latency buckets:
 * - ZERO raw query text, normalized query strings, or query tokens.
 * - ZERO customer IDs, phone numbers, coordinates, IP addresses, or user agents.
 * - ZERO product IDs, shop IDs, town IDs, wholesale prices, cost prices, or margins.
 * - Approximate quantiles (p50, p95, p99) computed from fixed O(1) histogram buckets
 *   so memory usage never grows with request volume.
 */

const LATENCY_BUCKET_BOUNDS_MS = Object.freeze([10, 25, 50, 100, 250, 500, 1000, 2500, 5000]);

const KNOWN_SURFACES = Object.freeze([
  'search_v2',
  'search_legacy',
  'suggestions_v2',
  'suggestions_legacy'
]);

const KNOWN_INTENT_TYPES = Object.freeze([
  'exact_product_search',
  'product_type_search',
  'category_discovery',
  'brand_search',
  'brand_product_search',
  'constrained_product_search',
  'attribute_search',
  'occasion_discovery',
  'ambiguous_search',
  'lexical_fallback',
  'unknown_intent',
  'invalid_query'
]);

const KNOWN_CHANNELS = Object.freeze([
  'exact_lexical',
  'exact_lexical_strict',
  'taxonomy_expansion',
  'occasion_need_discovery',
  'brand',
  'product_line',
  'fuzzy_correction',
  'price_only_open_discovery'
]);

function createEmptyCounterMap(keys) {
  const map = {};
  for (const k of keys) map[k] = 0;
  return map;
}

function createSearchTelemetryCollector() {
  let state = null;

  function reset() {
    state = {
      startedAt: new Date().toISOString(),
      totalRequests: 0,
      completedRequests: 0,
      abortedRequests: 0,
      errorRequests: 0,
      budgetExceededCount: 0,
      busyRejectedQueueFullCount: 0,
      busyRejectedQueueTimeoutCount: 0,
      emptyResultCount: 0,
      surfaces: createEmptyCounterMap(KNOWN_SURFACES),
      intentCounts: createEmptyCounterMap(KNOWN_INTENT_TYPES),
      channelCounts: createEmptyCounterMap(KNOWN_CHANNELS),
      capabilityContracts: {
        contract2c3: 0,
        legacyCompat: 0
      },
      metadataHealth: {
        candidatesExaminedTotal: 0,
        metadataRecomputedTotal: 0,
        staleMetaIgnoredTotal: 0,
        parentEligibilityDroppedTotal: 0
      },
      latency: {
        count: 0,
        sumMs: 0,
        maxMs: 0,
        buckets: new Array(LATENCY_BUCKET_BOUNDS_MS.length + 1).fill(0)
      }
    };
  }

  reset();

  function recordLatency(durationMs) {
    const val = Math.max(0, Number(durationMs) || 0);
    state.latency.count += 1;
    state.latency.sumMs += val;
    if (val > state.latency.maxMs) state.latency.maxMs = Math.round(val * 100) / 100;

    let placed = false;
    for (let i = 0; i < LATENCY_BUCKET_BOUNDS_MS.length; i += 1) {
      if (val <= LATENCY_BUCKET_BOUNDS_MS[i]) {
        state.latency.buckets[i] += 1;
        placed = true;
        break;
      }
    }
    if (!placed) {
      state.latency.buckets[LATENCY_BUCKET_BOUNDS_MS.length] += 1;
    }
  }

  function estimateQuantile(q) {
    if (state.latency.count === 0) return 0;
    const targetRank = Math.ceil(state.latency.count * q);
    let cumulative = 0;
    for (let i = 0; i < LATENCY_BUCKET_BOUNDS_MS.length; i += 1) {
      cumulative += state.latency.buckets[i];
      if (cumulative >= targetRank) {
        return LATENCY_BUCKET_BOUNDS_MS[i];
      }
    }
    return state.latency.maxMs || LATENCY_BUCKET_BOUNDS_MS[LATENCY_BUCKET_BOUNDS_MS.length - 1];
  }

  function recordSearchOutcome(event = {}) {
    state.totalRequests += 1;

    const surface = KNOWN_SURFACES.includes(event.surface) ? event.surface : 'search_legacy';
    state.surfaces[surface] += 1;

    if (event.contractVersion === '2c3') {
      state.capabilityContracts.contract2c3 += 1;
    } else {
      state.capabilityContracts.legacyCompat += 1;
    }

    if (event.status === 'aborted') {
      state.abortedRequests += 1;
    } else if (event.status === 'busy_rejected') {
      state.errorRequests += 1;
      if (event.busyReason === 'queue_full') state.busyRejectedQueueFullCount += 1;
      else state.busyRejectedQueueTimeoutCount += 1;
    } else if (event.status === 'budget_exceeded') {
      state.errorRequests += 1;
      state.budgetExceededCount += 1;
    } else if (event.status === 'error') {
      state.errorRequests += 1;
    } else {
      state.completedRequests += 1;
      if (Number(event.resultCount) === 0) {
        state.emptyResultCount += 1;
      }
    }

    if (event.intentType && Object.prototype.hasOwnProperty.call(state.intentCounts, event.intentType)) {
      state.intentCounts[event.intentType] += 1;
    }

    if (Array.isArray(event.activeChannels)) {
      for (const ch of event.activeChannels) {
        if (Object.prototype.hasOwnProperty.call(state.channelCounts, ch)) {
          state.channelCounts[ch] += 1;
        }
      }
    }

    if (Number.isFinite(event.examinedCount)) {
      state.metadataHealth.candidatesExaminedTotal += Math.max(0, Number(event.examinedCount));
    }
    if (Number.isFinite(event.metadataRecomputedCount)) {
      state.metadataHealth.metadataRecomputedTotal += Math.max(0, Number(event.metadataRecomputedCount));
    }
    if (Number.isFinite(event.staleMetaIgnoredCount)) {
      state.metadataHealth.staleMetaIgnoredTotal += Math.max(0, Number(event.staleMetaIgnoredCount));
    }
    if (Number.isFinite(event.parentEligibilityDroppedCount)) {
      state.metadataHealth.parentEligibilityDroppedTotal += Math.max(0, Number(event.parentEligibilityDroppedCount));
    }

    if (event.durationMs !== undefined) {
      recordLatency(event.durationMs);
    }
  }

  function getSnapshot(admissionController = null) {
    const count = state.latency.count;
    const meanMs = count > 0 ? Math.round((state.latency.sumMs / count) * 100) / 100 : 0;
    const bucketHistogram = {};
    for (let i = 0; i < LATENCY_BUCKET_BOUNDS_MS.length; i += 1) {
      bucketHistogram[`le_${LATENCY_BUCKET_BOUNDS_MS[i]}ms`] = state.latency.buckets[i];
    }
    bucketHistogram.gt_5000ms = state.latency.buckets[LATENCY_BUCKET_BOUNDS_MS.length];

    return {
      privacyNotice: 'Aggregate fixed-cardinality metrics only; zero raw queries or PII recorded.',
      startedAt: state.startedAt,
      totalRequests: state.totalRequests,
      completedRequests: state.completedRequests,
      abortedRequests: state.abortedRequests,
      errorRequests: state.errorRequests,
      budgetExceededCount: state.budgetExceededCount,
      busyRejectedCount: state.busyRejectedQueueFullCount + state.busyRejectedQueueTimeoutCount,
      busyRejectedBreakdown: {
        queueFull: state.busyRejectedQueueFullCount,
        queueTimeout: state.busyRejectedQueueTimeoutCount
      },
      emptyResultCount: state.emptyResultCount,
      surfaces: { ...state.surfaces },
      capabilityContracts: { ...state.capabilityContracts },
      intentCounts: { ...state.intentCounts },
      channelCounts: { ...state.channelCounts },
      metadataHealth: { ...state.metadataHealth },
      latencyMs: {
        sampleCount: count,
        meanMs,
        maxMs: state.latency.maxMs,
        approxP50Ms: estimateQuantile(0.50),
        approxP95Ms: estimateQuantile(0.95),
        approxP99Ms: estimateQuantile(0.99),
        histogram: bucketHistogram
      },
      concurrency: admissionController && typeof admissionController.getStats === 'function'
        ? admissionController.getStats()
        : null
    };
  }

  return {
    recordSearchOutcome,
    getSnapshot,
    reset
  };
}

const defaultSearchTelemetry = createSearchTelemetryCollector();

module.exports = {
  LATENCY_BUCKET_BOUNDS_MS,
  KNOWN_SURFACES,
  KNOWN_INTENT_TYPES,
  KNOWN_CHANNELS,
  createSearchTelemetryCollector,
  defaultSearchTelemetry
};
