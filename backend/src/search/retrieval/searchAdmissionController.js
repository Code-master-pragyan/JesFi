'use strict';

/**
 * In-Process Bounded Search Concurrency & Queue Admission Controller (Phase 2C.4)
 *
 * Scope & Architectural Boundary:
 * - Protects a SINGLE Node.js process (e.g., Render single web instance) from CPU,
 *   heap, and MongoDB cursor amplification during concurrent search bursts.
 * - Does NOT act as a distributed multi-instance rate limiter; multi-instance
 *   deployments rely on horizontal process isolation plus upstream ingress limits.
 * - Separate pools for expensive product search (`search`) vs lighter autocomplete
 *   (`suggestions`) so typing bursts cannot starve full search execution.
 * - Guarantees zero leaked permits or dangling timers under normal completion,
 *   thrown errors, queue saturation, queue wait timeout, or client abort/disconnect.
 */

const {
  ADVANCED_RETRIEVAL_BUDGETS,
  SearchTemporarilyBusyError,
  SearchClientAbortedError
} = require('./searchConfig');

function getLaneDefaults(lane) {
  if (lane === 'suggestions') {
    return {
      maxConcurrent: ADVANCED_RETRIEVAL_BUDGETS.MAX_CONCURRENT_SUGGESTIONS,
      maxQueue: ADVANCED_RETRIEVAL_BUDGETS.MAX_SUGGESTIONS_QUEUE_LENGTH,
      queueWaitMs: ADVANCED_RETRIEVAL_BUDGETS.SUGGESTIONS_QUEUE_WAIT_TIMEOUT_MS
    };
  }
  return {
    maxConcurrent: ADVANCED_RETRIEVAL_BUDGETS.MAX_CONCURRENT_EXPENSIVE_SEARCHES,
    maxQueue: ADVANCED_RETRIEVAL_BUDGETS.MAX_EXPENSIVE_QUEUE_LENGTH,
    queueWaitMs: ADVANCED_RETRIEVAL_BUDGETS.QUEUE_WAIT_TIMEOUT_MS
  };
}

function createLaneState() {
  return {
    active: 0,
    peakActive: 0,
    queue: [],
    peakQueued: 0,
    admittedImmediate: 0,
    admittedQueued: 0,
    rejectedQueueFull: 0,
    rejectedQueueTimeout: 0,
    cancelledWhileQueued: 0
  };
}

function createSearchAdmissionController() {
  const lanes = {
    search: createLaneState(),
    suggestions: createLaneState()
  };

  function makePermit(laneName, waitedMs) {
    const lane = lanes[laneName];
    let released = false;

    return {
      lane: laneName,
      waitedMs,
      isReleased() {
        return released;
      },
      release() {
        if (released) return;
        released = true;
        lane.active = Math.max(0, lane.active - 1);
        drainQueue(laneName);
      }
    };
  }

  function drainQueue(laneName, maxOverride) {
    const lane = lanes[laneName];
    const defaults = getLaneDefaults(laneName);

    while (lane.queue.length > 0) {
      const cap = Number.isFinite(Number(maxOverride)) && Number(maxOverride) > 0
        ? Number(maxOverride)
        : (lane.queue[0].maxConcurrent || defaults.maxConcurrent);
      if (lane.active >= cap) break;

      const waiter = lane.queue.shift();
      if (!waiter || waiter.settled) continue;

      waiter.cleanup();
      if (waiter.isAborted()) {
        lane.cancelledWhileQueued += 1;
        waiter.reject(new SearchClientAbortedError('Queued search request cancelled before admission.'));
        continue;
      }

      waiter.settled = true;
      lane.active += 1;
      if (lane.active > lane.peakActive) lane.peakActive = lane.active;
      lane.admittedQueued += 1;
      const waitedMs = Math.max(0, Date.now() - waiter.enqueuedAtMs);
      waiter.resolve(makePermit(laneName, waitedMs));
    }
  }

  async function acquire(laneName = 'search', options = {}) {
    const cleanLane = laneName === 'suggestions' ? 'suggestions' : 'search';
    const lane = lanes[cleanLane];
    const defaults = getLaneDefaults(cleanLane);

    const maxConcurrent = Number.isFinite(Number(options.maxConcurrent)) && Number(options.maxConcurrent) > 0
      ? Number(options.maxConcurrent)
      : defaults.maxConcurrent;
    const maxQueue = Number.isFinite(Number(options.maxQueue)) && Number(options.maxQueue) >= 0
      ? Number(options.maxQueue)
      : defaults.maxQueue;
    const queueWaitMs = Number.isFinite(Number(options.queueWaitMs)) && Number(options.queueWaitMs) >= 0
      ? Number(options.queueWaitMs)
      : defaults.queueWaitMs;

    const { req = null, res = null, signal = null } = options;

    const isAborted = () => Boolean(
      signal?.aborted ||
      req?.aborted ||
      (res && res.destroyed && !res.writableEnded)
    );

    if (isAborted()) {
      throw new SearchClientAbortedError('Client aborted before search admission.');
    }

    if (lane.active < maxConcurrent) {
      lane.active += 1;
      if (lane.active > lane.peakActive) lane.peakActive = lane.active;
      lane.admittedImmediate += 1;
      return makePermit(cleanLane, 0);
    }

    if (lane.queue.length >= maxQueue) {
      lane.rejectedQueueFull += 1;
      throw new SearchTemporarilyBusyError(
        'Search is temporarily busy handling high traffic. Please retry in a moment.',
        { reason: 'queue_full', lane: cleanLane, retryAfterSeconds: 2 }
      );
    }

    return await new Promise((resolve, reject) => {
      const enqueuedAtMs = Date.now();
      let settled = false;
      let timer = null;

      const waiter = {
        enqueuedAtMs,
        maxConcurrent,
        get settled() { return settled; },
        set settled(val) { settled = val; },
        isAborted,
        resolve,
        reject,
        cleanup: null
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        waiter.cleanup();
        const idx = lane.queue.indexOf(waiter);
        if (idx !== -1) lane.queue.splice(idx, 1);
        lane.cancelledWhileQueued += 1;
        reject(new SearchClientAbortedError('Queued search request cancelled by client.'));
      };

      const onTimeout = () => {
        if (settled) return;
        settled = true;
        waiter.cleanup();
        const idx = lane.queue.indexOf(waiter);
        if (idx !== -1) lane.queue.splice(idx, 1);
        lane.rejectedQueueTimeout += 1;
        reject(
          new SearchTemporarilyBusyError(
            'Search queue wait timeout exceeded. Please retry in a moment.',
            { reason: 'queue_timeout', lane: cleanLane, retryAfterSeconds: 2 }
          )
        );
      };

      waiter.cleanup = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (signal && typeof signal.removeEventListener === 'function') {
          signal.removeEventListener('abort', onAbort);
        }
        if (req && typeof req.removeListener === 'function') {
          req.removeListener('aborted', onAbort);
        }
        if (res && typeof res.removeListener === 'function') {
          res.removeListener('close', onAbort);
        }
      };

      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      if (req && typeof req.on === 'function') {
        req.on('aborted', onAbort);
      }
      if (res && typeof res.on === 'function') {
        res.on('close', onAbort);
      }

      if (queueWaitMs === 0) {
        settled = true;
        waiter.cleanup();
        lane.rejectedQueueTimeout += 1;
        reject(
          new SearchTemporarilyBusyError(
            'Search capacity reached and zero wait queued.',
            { reason: 'queue_timeout', lane: cleanLane, retryAfterSeconds: 2 }
          )
        );
        return;
      }

      timer = setTimeout(onTimeout, queueWaitMs);

      lane.queue.push(waiter);
      if (lane.queue.length > lane.peakQueued) lane.peakQueued = lane.queue.length;
    });
  }

  async function withAdmission(laneName, options, fn) {
    const permit = await acquire(laneName, options);
    try {
      return await fn(permit);
    } finally {
      permit.release();
    }
  }

  function getStats() {
    return {
      search: {
        active: lanes.search.active,
        queued: lanes.search.queue.length,
        peakActive: lanes.search.peakActive,
        peakQueued: lanes.search.peakQueued,
        admittedImmediate: lanes.search.admittedImmediate,
        admittedQueued: lanes.search.admittedQueued,
        rejectedQueueFull: lanes.search.rejectedQueueFull,
        rejectedQueueTimeout: lanes.search.rejectedQueueTimeout,
        cancelledWhileQueued: lanes.search.cancelledWhileQueued
      },
      suggestions: {
        active: lanes.suggestions.active,
        queued: lanes.suggestions.queue.length,
        peakActive: lanes.suggestions.peakActive,
        peakQueued: lanes.suggestions.peakQueued,
        admittedImmediate: lanes.suggestions.admittedImmediate,
        admittedQueued: lanes.suggestions.admittedQueued,
        rejectedQueueFull: lanes.suggestions.rejectedQueueFull,
        rejectedQueueTimeout: lanes.suggestions.rejectedQueueTimeout,
        cancelledWhileQueued: lanes.suggestions.cancelledWhileQueued
      }
    };
  }

  function resetForTests() {
    for (const lane of Object.values(lanes)) {
      while (lane.queue.length > 0) {
        const w = lane.queue.shift();
        w.settled = true;
        if (typeof w.cleanup === 'function') w.cleanup();
      }
      lane.active = 0;
      lane.peakActive = 0;
      lane.peakQueued = 0;
      lane.admittedImmediate = 0;
      lane.admittedQueued = 0;
      lane.rejectedQueueFull = 0;
      lane.rejectedQueueTimeout = 0;
      lane.cancelledWhileQueued = 0;
    }
  }

  return {
    acquire,
    withAdmission,
    getStats,
    resetForTests
  };
}

const defaultSearchAdmissionController = createSearchAdmissionController();

module.exports = {
  createSearchAdmissionController,
  defaultSearchAdmissionController
};
