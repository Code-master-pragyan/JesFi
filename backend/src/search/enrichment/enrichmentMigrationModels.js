'use strict';

/**
 * Durable Enrichment Migration & Write-Ahead Journal Models (Phase 2C.2)
 *
 * CRITICAL PRODUCTION SAFETY INVARIANTS:
 * - Both schemas explicitly set `{ autoCreate: false, autoIndex: false }`.
 * - This module MUST NOT be imported on normal Express server startup and NEVER registers
 *   collections or indexes automatically when loaded.
 * - Zero pricing (`wholesalePrice`, `costPrice`, `retailPrice`), customer, payment, or
 *   credential fields exist anywhere in these schemas.
 * - Zero TTL indexes are permitted on journal entries (recovery records must never self-expire).
 */

const mongoose = require('mongoose');
const { TAXONOMY_VERSION, isValidTaxonomyIdFormat } = require('../taxonomy/taxonomyService');

const MIGRATION_OPERATION_TYPES = Object.freeze({
  BACKFILL_ENRICHMENT: 'BACKFILL_ENRICHMENT',
  REPAIR_STALE: 'REPAIR_STALE',
  TAXONOMY_UPGRADE: 'TAXONOMY_UPGRADE'
});

const MIGRATION_MODES = Object.freeze({
  DRY_RUN: 'DRY_RUN',
  APPLY: 'APPLY',
  RESUME: 'RESUME',
  ROLLBACK: 'ROLLBACK',
  VERIFY: 'VERIFY'
});

const RUN_STATUSES = Object.freeze({
  PLANNED: 'PLANNED',
  RUNNING: 'RUNNING',
  PAUSED: 'PAUSED',
  COMPLETED: 'COMPLETED',
  COMPLETED_WITH_CONFLICTS: 'COMPLETED_WITH_CONFLICTS',
  FAILED: 'FAILED',
  ROLLING_BACK: 'ROLLING_BACK',
  ROLLED_BACK: 'ROLLED_BACK',
  ROLLBACK_PARTIAL: 'ROLLBACK_PARTIAL'
});

const ALLOWED_RUN_STATE_TRANSITIONS = Object.freeze({
  [RUN_STATUSES.PLANNED]: new Set([RUN_STATUSES.RUNNING, RUN_STATUSES.FAILED]),
  [RUN_STATUSES.RUNNING]: new Set([
    RUN_STATUSES.PAUSED,
    RUN_STATUSES.COMPLETED,
    RUN_STATUSES.COMPLETED_WITH_CONFLICTS,
    RUN_STATUSES.FAILED,
    RUN_STATUSES.RUNNING // Re-entrant lease takeover on RESUME after crash/expiry
  ]),
  [RUN_STATUSES.PAUSED]: new Set([RUN_STATUSES.RUNNING, RUN_STATUSES.FAILED, RUN_STATUSES.ROLLING_BACK]),
  [RUN_STATUSES.COMPLETED]: new Set([RUN_STATUSES.ROLLING_BACK]),
  [RUN_STATUSES.COMPLETED_WITH_CONFLICTS]: new Set([RUN_STATUSES.ROLLING_BACK]),
  [RUN_STATUSES.FAILED]: new Set([RUN_STATUSES.RUNNING, RUN_STATUSES.ROLLING_BACK]),
  [RUN_STATUSES.ROLLING_BACK]: new Set([
    RUN_STATUSES.ROLLED_BACK,
    RUN_STATUSES.ROLLBACK_PARTIAL,
    RUN_STATUSES.FAILED,
    RUN_STATUSES.ROLLING_BACK // Resumed rollback after crash
  ]),
  [RUN_STATUSES.ROLLBACK_PARTIAL]: new Set([RUN_STATUSES.ROLLING_BACK]),
  [RUN_STATUSES.ROLLED_BACK]: new Set([RUN_STATUSES.ROLLED_BACK]) // Idempotent no-op re-verify
});

function canTransitionRunStatus(fromStatus, toStatus) {
  const allowed = ALLOWED_RUN_STATE_TRANSITIONS[fromStatus];
  return Boolean(allowed && allowed.has(toStatus));
}

const JOURNAL_ENTRY_STATUSES = Object.freeze({
  PLANNED: 'PLANNED',
  PREPARED_WRITE: 'PREPARED_WRITE',
  APPLIED: 'APPLIED',
  CONFLICT_SKIPPED: 'CONFLICT_SKIPPED',
  FAILED: 'FAILED',
  NOOP_SKIPPED: 'NOOP_SKIPPED',
  PREPARED_ROLLBACK: 'PREPARED_ROLLBACK',
  ROLLED_BACK: 'ROLLED_BACK',
  ROLLBACK_CONFLICT: 'ROLLBACK_CONFLICT',
  ROLLBACK_SKIPPED: 'ROLLBACK_SKIPPED'
});

const journalMetaSnapshotSchema = new mongoose.Schema({
  taxonomyIds: {
    type: [{ type: String, trim: true, maxlength: 80 }],
    default: undefined,
    validate: {
      validator: (arr) => arr === undefined || arr === null || (Array.isArray(arr) && arr.length <= 8 && arr.every((id) => isValidTaxonomyIdFormat(id))),
      message: 'Journal searchMeta.taxonomyIds must contain at most 8 valid taxonomy IDs.'
    }
  },
  primaryTaxonomyId: { type: String, trim: true, maxlength: 80 },
  brand: { type: String, trim: true, maxlength: 80 },
  productType: { type: String, trim: true, maxlength: 80 },
  aliases: { type: [{ type: String, trim: true, maxlength: 80 }], default: undefined },
  tags: { type: [{ type: String, trim: true, maxlength: 60 }], default: undefined },
  attributes: {
    type: [{
      _id: false,
      key: { type: String, trim: true, maxlength: 40 },
      value: { type: String, trim: true, maxlength: 80 }
    }],
    default: undefined
  },
  taxonomyVersion: { type: String, trim: true, maxlength: 24 },
  enrichmentVersion: { type: String, trim: true, maxlength: 24 },
  inputFingerprint: { type: String, trim: true, maxlength: 80 },
  source: { type: String, trim: true, maxlength: 40 },
  confidence: { type: Number, min: 0, max: 1 },
  isManuallyVerified: { type: Boolean, default: undefined },
  isStale: { type: Boolean, default: undefined },
  staleReason: { type: String, trim: true, maxlength: 160 },
  updatedAt: { type: Date }
}, { _id: false, id: false, strict: 'throw' });

const enrichmentJobRunSchema = new mongoose.Schema({
  runId: { type: String, required: true, trim: true, maxlength: 80 },
  operationType: { type: String, required: true, enum: Object.values(MIGRATION_OPERATION_TYPES) },
  executionMode: { type: String, required: true, enum: Object.values(MIGRATION_MODES) },
  targetDbIdentity: { type: String, required: true, trim: true, maxlength: 120 },
  executionScope: { type: String, enum: ['PILOT', 'FULL'], default: undefined },
  planHash: { type: String, trim: true, maxlength: 64 },
  taxonomyVersion: { type: String, required: true, trim: true, maxlength: 24, default: TAXONOMY_VERSION },
  enrichmentVersion: { type: String, required: true, trim: true, maxlength: 24 },
  status: { type: String, required: true, enum: Object.values(RUN_STATUSES), default: RUN_STATUSES.PLANNED },
  startedAt: { type: Date, required: true },
  updatedAt: { type: Date, required: true },
  completedAt: { type: Date, default: null },
  lastCommittedProductId: { type: mongoose.Schema.Types.ObjectId, default: null },
  highWaterMarkProductId: { type: mongoose.Schema.Types.ObjectId, default: null },
  leaseOwner: { type: String, trim: true, maxlength: 80, default: null },
  leaseAcquiredAt: { type: Date, default: null },
  leaseExpiresAt: { type: Date, default: null },
  batchSize: { type: Number, required: true, min: 1, max: 200, default: 100 },
  processedCount: { type: Number, default: 0, min: 0 },
  plannedCount: { type: Number, default: 0, min: 0 },
  appliedCount: { type: Number, default: 0, min: 0 },
  skippedCount: { type: Number, default: 0, min: 0 },
  conflictCount: { type: Number, default: 0, min: 0 },
  failedCount: { type: Number, default: 0, min: 0 },
  reviewRequiredCount: { type: Number, default: 0, min: 0 },
  rollbackCount: { type: Number, default: 0, min: 0 },
  rollbackConflictCount: { type: Number, default: 0, min: 0 },
  rollbackSkippedCount: { type: Number, default: 0, min: 0 },
  errorSummary: { type: String, trim: true, maxlength: 300, default: null }
}, {
  autoCreate: false,
  autoIndex: false,
  strict: 'throw',
  collection: 'enrichment_job_runs'
});

const enrichmentJournalEntrySchema = new mongoose.Schema({
  runId: { type: String, required: true, trim: true, maxlength: 80 },
  productId: { type: mongoose.Schema.Types.ObjectId, required: true },
  operationId: { type: String, required: true, trim: true, maxlength: 140 },
  hadPreviousMeta: { type: Boolean, required: true },
  previousSearchMeta: { type: journalMetaSnapshotSchema, default: null },
  proposedSearchMeta: { type: journalMetaSnapshotSchema, default: null },
  previousUpdatedAt: { type: Date, default: null },
  expectedUpdatedAt: { type: Date, default: null },
  relevantInputFingerprint: { type: String, required: true, trim: true, maxlength: 80 },
  status: { type: String, required: true, enum: Object.values(JOURNAL_ENTRY_STATUSES), default: JOURNAL_ENTRY_STATUSES.PLANNED },
  createdAt: { type: Date, required: true },
  updatedAt: { type: Date, required: true },
  failureReason: { type: String, trim: true, maxlength: 240, default: null }
}, {
  autoCreate: false,
  autoIndex: false,
  strict: 'throw',
  collection: 'enrichment_journal_entries'
});

/**
 * Documented future production indexes for Phase 3 manual creation ONLY.
 * Never created automatically at backend startup. Zero TTL expiry on recovery journals.
 */
const RECOMMENDED_MIGRATION_INDEXES = Object.freeze([
  {
    collection: 'enrichment_job_runs',
    keys: { runId: 1 },
    options: { unique: true, name: 'uniq_enrichment_run_id' }
  },
  {
    collection: 'enrichment_job_runs',
    keys: { targetDbIdentity: 1 },
    options: {
      unique: true,
      name: 'uniq_active_enrichment_lock',
      partialFilterExpression: {
        status: { $in: [RUN_STATUSES.RUNNING, RUN_STATUSES.ROLLING_BACK] }
      }
    }
  },
  {
    collection: 'enrichment_job_runs',
    keys: { status: 1, updatedAt: -1 },
    options: { name: 'idx_enrichment_run_status' }
  },
  {
    collection: 'enrichment_journal_entries',
    keys: { runId: 1, productId: 1 },
    options: { unique: true, name: 'uniq_journal_run_product' }
  },
  {
    collection: 'enrichment_journal_entries',
    keys: { operationId: 1 },
    options: { unique: true, name: 'uniq_journal_operation_id' }
  },
  {
    collection: 'enrichment_journal_entries',
    keys: { runId: 1, status: 1, _id: 1 },
    options: { name: 'idx_journal_run_status_cursor' }
  }
]);

function stripDisallowedSnapshotKeys(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  const allowed = [
    'taxonomyIds', 'primaryTaxonomyId', 'brand', 'productType', 'aliases', 'tags',
    'attributes', 'taxonomyVersion', 'enrichmentVersion', 'inputFingerprint',
    'source', 'confidence', 'isManuallyVerified', 'isStale', 'staleReason', 'updatedAt'
  ];
  for (const key of allowed) {
    if (raw[key] !== undefined) {
      out[key] = raw[key];
    }
  }
  return out;
}

function validateRunDocument(doc) {
  try {
    const RunModel = mongoose.models.__OfflineEnrichmentJobRunValidation ||
      mongoose.model('__OfflineEnrichmentJobRunValidation', enrichmentJobRunSchema);
    const instance = new RunModel(doc);
    const err = instance.validateSync();
    return err ? { valid: false, error: err.message } : { valid: true, error: null, doc: instance.toObject() };
  } catch (err) {
    return { valid: false, error: err?.message || 'Run validation error' };
  }
}

function validateJournalEntryDocument(doc) {
  try {
    const EntryModel = mongoose.models.__OfflineEnrichmentJournalEntryValidation ||
      mongoose.model('__OfflineEnrichmentJournalEntryValidation', enrichmentJournalEntrySchema);
    const instance = new EntryModel(doc);
    const err = instance.validateSync();
    return err ? { valid: false, error: err.message } : { valid: true, error: null, doc: instance.toObject() };
  } catch (err) {
    return { valid: false, error: err?.message || 'Journal entry validation error' };
  }
}

/**
 * Lazy model registration ONLY for explicitly initialized maintenance adapters.
 * Preserves `{ autoCreate: false, autoIndex: false }`.
 */
function getEnrichmentMigrationModels(conn = mongoose) {
  const EnrichmentJobRun = conn.models.EnrichmentJobRun || conn.model('EnrichmentJobRun', enrichmentJobRunSchema);
  const EnrichmentJournalEntry = conn.models.EnrichmentJournalEntry || conn.model('EnrichmentJournalEntry', enrichmentJournalEntrySchema);
  return { EnrichmentJobRun, EnrichmentJournalEntry };
}

module.exports = {
  MIGRATION_OPERATION_TYPES,
  MIGRATION_MODES,
  RUN_STATUSES,
  ALLOWED_RUN_STATE_TRANSITIONS,
  JOURNAL_ENTRY_STATUSES,
  RECOMMENDED_MIGRATION_INDEXES,
  enrichmentJobRunSchema,
  enrichmentJournalEntrySchema,
  canTransitionRunStatus,
  stripDisallowedSnapshotKeys,
  validateRunDocument,
  validateJournalEntryDocument,
  getEnrichmentMigrationModels
};
