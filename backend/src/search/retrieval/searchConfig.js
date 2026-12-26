'use strict';

/**
 * Shared Feature Flag, End-to-End Request Deadline, Concurrency Budgets,
 * Capability Contract Constants & Overload Errors (Phase 2B.4 + Phase 2C.4).
 *
 * Feature flag stays OFF ('false') by default so production searches remain
 * completely backward-compatible until explicitly flipped after Atlas verification.
 */

const FEATURE_FLAG_ENV_NAME = 'ADVANCED_SEARCH_V2_ENABLED';
const SEARCH_CAPABILITY_HEADER = 'x-jesfi-search-contract';
const CURRENT_SEARCH_CONTRACT_VERSION = '2c3';

const ADVANCED_RETRIEVAL_BUDGETS = Object.freeze({
  CANDIDATE_BATCH_SIZE: 200,
  PRIMARY_MAX_SCAN_DOCS: 25000,
  BROAD_CATEGORY_MAX_SCAN_DOCS: 25000,
  FUZZY_MAX_SCAN_DOCS: 5000,
  MAX_MERGED_CANDIDATES: 5000,
  QUERY_MAX_TIME_MS: 4000,
  CPU_BUDGET_MS: 3500,
  REQUEST_DEADLINE_MS: 4500,
  SUGGESTIONS_DEADLINE_MS: 2000,
  MAX_CONCURRENT_EXPENSIVE_SEARCHES: 6,
  MAX_EXPENSIVE_QUEUE_LENGTH: 12,
  QUEUE_WAIT_TIMEOUT_MS: 350,
  MAX_CONCURRENT_SUGGESTIONS: 12,
  MAX_SUGGESTIONS_QUEUE_LENGTH: 16,
  SUGGESTIONS_QUEUE_WAIT_TIMEOUT_MS: 250,
  MAX_PAGE_LIMIT: 100,
  DEFAULT_SUGGESTIONS_LIMIT: 8
});

class SearchBudgetExceededError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'SearchBudgetExceededError';
    this.status = 503;
    this.code = 'SEARCH_RESOURCE_BUDGET_EXCEEDED';
    this.retryAfterSeconds = Number.isFinite(Number(details.retryAfterSeconds))
      ? Number(details.retryAfterSeconds)
      : 2;
    this.details = details;
  }
}

class SearchTemporarilyBusyError extends Error {
  constructor(message = 'Search service is temporarily busy. Please try again shortly.', details = {}) {
    super(message);
    this.name = 'SearchTemporarilyBusyError';
    this.status = 503;
    this.code = 'SEARCH_TEMPORARILY_BUSY';
    this.retryAfterSeconds = Number.isFinite(Number(details.retryAfterSeconds))
      ? Number(details.retryAfterSeconds)
      : 2;
    this.details = details;
  }
}

class SearchClientAbortedError extends Error {
  constructor(message = 'Search request cancelled by client.') {
    super(message);
    this.name = 'SearchClientAbortedError';
    this.name = 'SearchClientAbortedError';
    this.code = 'SEARCH_CLIENT_ABORTED';
    this.isAborted = true;
  }
}

/**
 * Single end-to-end deadline tracker shared across query parsing, planning,
 * Stage 1 candidate streaming, bounded fuzzy fallback, ranking, and Stage 2 hydration.
 */
function createRequestDeadline(totalBudgetMs = ADVANCED_RETRIEVAL_BUDGETS.REQUEST_DEADLINE_MS) {
  const safeBudgetMs = Math.max(50, Number(totalBudgetMs) || ADVANCED_RETRIEVAL_BUDGETS.REQUEST_DEADLINE_MS);
  const startedAtMs = Date.now();
  const deadlineAtMs = startedAtMs + safeBudgetMs;

  return {
    startedAtMs,
    deadlineAtMs,
    totalBudgetMs: safeBudgetMs,
    elapsedMs() {
      return Math.max(0, Date.now() - startedAtMs);
    },
    remainingMs() {
      return Math.max(0, deadlineAtMs - Date.now());
    },
    remainingMongoMs(minFloorMs = 25, maxCapMs = ADVANCED_RETRIEVAL_BUDGETS.QUERY_MAX_TIME_MS) {
      const rem = deadlineAtMs - Date.now();
      if (rem <= 0) return minFloorMs;
      return Math.max(minFloorMs, Math.min(maxCapMs, rem));
    },
    isExpired() {
      return Date.now() >= deadlineAtMs;
    },
    assertWithinBudget(stage = 'execution') {
      const rem = deadlineAtMs - Date.now();
      if (rem <= 0) {
        throw new SearchBudgetExceededError(
          'Search request exceeded the maximum end-to-end processing deadline.',
          {
            reason: 'request_deadline_exceeded',
            stage,
            totalBudgetMs: safeBudgetMs,
            elapsedMs: Math.max(0, Date.now() - startedAtMs)
          }
        );
      }
    }
  };
}

function isAdvancedSearchEnabled() {
  return String(process.env[FEATURE_FLAG_ENV_NAME] || '') === 'true';
}

function resolveClientSearchContract(req) {
  if (!req || typeof req !== 'object') return 'unspecified';
  const rawHeader = req.headers && (req.headers[SEARCH_CAPABILITY_HEADER] || req.headers[SEARCH_CAPABILITY_HEADER.toLowerCase()]);
  const rawQuery = req.query && req.query.searchContract;
  const candidate = String(rawHeader || rawQuery || '').trim().toLowerCase();
  if (!candidate) return 'unspecified';
  if (candidate === CURRENT_SEARCH_CONTRACT_VERSION) {
    return CURRENT_SEARCH_CONTRACT_VERSION;
  }
  if (candidate === 'legacy') {
    return 'legacy_explicit';
  }
  return 'unsupported';
}

function isClientSearchContractCompatible(req) {
  return resolveClientSearchContract(req) === CURRENT_SEARCH_CONTRACT_VERSION;
}

function shouldUseAdvancedSearchForRequest(req) {
  return isAdvancedSearchEnabled() && isClientSearchContractCompatible(req);
}

module.exports = {
  FEATURE_FLAG_ENV_NAME,
  SEARCH_CAPABILITY_HEADER,
  CURRENT_SEARCH_CONTRACT_VERSION,
  ADVANCED_RETRIEVAL_BUDGETS,
  SearchBudgetExceededError,
  SearchTemporarilyBusyError,
  SearchClientAbortedError,
  createRequestDeadline,
  isAdvancedSearchEnabled,
  resolveClientSearchContract,
  isClientSearchContractCompatible,
  shouldUseAdvancedSearchForRequest
};
