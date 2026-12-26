'use strict';

/**
 * Safe Deterministic Search Metadata Maintenance Runner (Phase 2B.2)
 *
 * Strictly dry-run by default.
 * Database write execution remains gated and disabled for direct CLI invocation
 * until explicit Phase 2B+ staging authorization & durable rollback journal storage.
 * Supports dependency-injected offline ProductModel / mock cursors for isolated testing.
 */

const crypto = require('crypto');

const {
  PLAN_ACTIONS,
  CLASSIFICATION_OUTCOMES,
  planProductEnrichment,
  buildConditionalUpdateOperation,
  createRollbackJournalEntry,
  buildConditionalRollbackOperation
} = require('../src/search/enrichment/enrichmentService');

const DEFAULT_BATCH_SIZE = 200;

function isLikelyProductionUri(uri) {
  if (!uri || typeof uri !== 'string') return false;
  const low = uri.toLowerCase();
  if (low.includes('localhost') || low.includes('127.0.0.1') || low.includes('jesfi_test') || low.includes('staging')) {
    return false;
  }
  return low.startsWith('mongodb+srv://') || low.includes('mongodb.net') || low.includes('prod');
}

function summarizePlansAndCounts() {
  return {
    totalExamined: 0,
    created: 0,
    updated: 0,
    unchanged: 0,
    ambiguous: 0,
    unclassified: 0,
    protectedSkipped: 0,
    internalSkipped: 0,
    reviewRequired: 0,
    writeAppliedCount: 0,
    concurrencyConflictsSkipped: 0,
    rolledBackCount: 0,
    rollbackSkippedCount: 0
  };
}

/**
 * Executes a bounded cursor-based enrichment dry-run or injected-mock write plan.
 * Always closes cursors in `finally`. Does NOT load the full catalog into memory.
 */
async function executeEnrichmentMaintenance({
  ProductModel,
  batchSize = DEFAULT_BATCH_SIZE,
  write = false,
  writeAuthorizedForTest = false,
  allowLiveDbWrites = false,
  targetUri = '',
  clock = () => new Date(),
  runId = `enrich_${crypto.randomBytes(4).toString('hex')}`
}) {
  if (!ProductModel || typeof ProductModel.find !== 'function') {
    throw new Error('executeEnrichmentMaintenance requires a valid ProductModel or mock model.');
  }

  if (write && !writeAuthorizedForTest) {
    if (!allowLiveDbWrites) {
      throw new Error(
        'Database write mode is disabled during Phase 2B.2 until staging authorization & durable journal storage are configured.'
      );
    }
    if (isLikelyProductionUri(targetUri)) {
      throw new Error('Refusing direct enrichment write against production-looking URI.');
    }
  }

  const safeBatchSize = Math.min(500, Math.max(1, Number(batchSize) || DEFAULT_BATCH_SIZE));
  const summary = summarizePlansAndCounts();
  const plannedChanges = [];
  const rollbackJournal = [];

  const projection = 'name description category unit brand variants colorVariants catalogSource searchMeta updatedAt';
  const cursor = ProductModel.find({})
    .sort({ _id: 1 })
    .select(projection)
    .batchSize(safeBatchSize)
    .lean()
    .cursor({ batchSize: safeBatchSize });

  try {
    let pendingBatch = [];

    const flushBatch = async (batch) => {
      for (const product of batch) {
        summary.totalExamined += 1;
        const plan = planProductEnrichment(product, { clock });

        if (plan.action === PLAN_ACTIONS.SKIP_INTERNAL) {
          summary.internalSkipped += 1;
          continue;
        }
        if (plan.action === PLAN_ACTIONS.SKIP_PROTECTED) {
          summary.protectedSkipped += 1;
          continue;
        }
        if (plan.action === PLAN_ACTIONS.NO_CHANGE) {
          summary.unchanged += 1;
          continue;
        }
        if (plan.outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS) {
          summary.ambiguous += 1;
        }
        if (plan.outcome === CLASSIFICATION_OUTCOMES.UNCLASSIFIED) {
          summary.unclassified += 1;
        }
        if (plan.action === PLAN_ACTIONS.REVIEW_REQUIRED) {
          summary.reviewRequired += 1;
          continue;
        }
        if (plan.action === PLAN_ACTIONS.SKIP_UNCLASSIFIED) {
          continue;
        }

        if (plan.action === PLAN_ACTIONS.CREATE_METADATA) summary.created += 1;
        else if (plan.action === PLAN_ACTIONS.UPDATE_METADATA) summary.updated += 1;

        const journalEntry = createRollbackJournalEntry(runId, plan);
        plannedChanges.push({
          productId: plan.productId,
          action: plan.action,
          primaryTaxonomyId: plan.proposedMeta?.primaryTaxonomyId || null,
          reason: plan.reason
        });

        if (write) {
          const op = buildConditionalUpdateOperation(product, plan);
          if (!op) continue;
          const res = await ProductModel.updateOne(op.filter, op.update);
          const modified = Number(res?.modifiedCount ?? res?.nModified ?? 0);
          if (modified > 0) {
            summary.writeAppliedCount += 1;
            if (journalEntry) rollbackJournal.push(journalEntry);
          } else {
            summary.concurrencyConflictsSkipped += 1;
          }
        } else if (journalEntry) {
          rollbackJournal.push(journalEntry);
        }
      }
    };

    while (true) {
      const doc = await cursor.next();
      if (doc === null || doc === undefined) break;
      pendingBatch.push(doc);
      if (pendingBatch.length >= safeBatchSize) {
        const chunk = pendingBatch;
        pendingBatch = [];
        await flushBatch(chunk);
      }
    }
    if (pendingBatch.length > 0) {
      await flushBatch(pendingBatch);
    }
  } finally {
    if (cursor && typeof cursor.close === 'function') {
      try {
        await cursor.close();
      } catch {
        // Ignore close cleanup error
      }
    }
  }

  return {
    runId,
    mode: write ? 'WRITE' : 'DRY_RUN',
    batchSize: safeBatchSize,
    summary,
    plannedChanges,
    rollbackJournal
  };
}

/**
 * Executes conditional non-destructive rollback over an isolated or authorized journal.
 */
async function executeNonDestructiveRollback({
  ProductModel,
  rollbackJournal = [],
  writeAuthorizedForTest = false
}) {
  if (!ProductModel || typeof ProductModel.updateOne !== 'function') {
    throw new Error('executeNonDestructiveRollback requires a valid ProductModel or mock.');
  }
  if (!writeAuthorizedForTest) {
    throw new Error('Live rollback writes remain disabled in Phase 2B.2 until durable journal authorization.');
  }

  let rolledBackCount = 0;
  let skippedConflictCount = 0;

  for (const entry of rollbackJournal) {
    const op = buildConditionalRollbackOperation(entry);
    if (!op) {
      skippedConflictCount += 1;
      continue;
    }
    const res = await ProductModel.updateOne(op.filter, op.update);
    const modified = Number(res?.modifiedCount ?? res?.nModified ?? 0);
    if (modified > 0) rolledBackCount += 1;
    else skippedConflictCount += 1;
  }

  return { rolledBackCount, skippedConflictCount };
}

if (require.main === module) {
  console.log(
    JSON.stringify({
      status: 'DISABLED_CLI_DB_CONNECTION',
      message:
        'Phase 2B.2 maintenance runner does not connect to production MongoDB. Use dry-run offline tests via backend/test-search-enrichment.js.'
    })
  );
  process.exit(0);
}

module.exports = {
  DEFAULT_BATCH_SIZE,
  isLikelyProductionUri,
  executeEnrichmentMaintenance,
  executeNonDestructiveRollback
};
