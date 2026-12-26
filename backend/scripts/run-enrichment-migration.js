'use strict';

/**
 * JesFi Phase 3.3B — Controlled Live Search Metadata Migration Runner
 *
 * Defaults strictly to `DRY_RUN` (zero database writes).
 * Live writes (`--apply`, `--resume`, `--rollback`) require:
 * - Dedicated `JESFI_MIGRATION_MONGODB_URI` via `--use-migration-env` (never `MONGODB_URI`,
 *   never `.env`, never `JESFI_AUDIT_MONGODB_URI`)
 * - `--allow-live-migration --confirm-cluster=cluster0.hxkq0ai.mongodb.net --confirm-db=test`
 * - Verified backup manifest (`--backup-manifest=<path>`) passing checksum + age validation
 * - Explicit reviewed `--plan-hash=<hash>` (for `--apply`)
 * - Pilot cap by default (`--pilot` limits to <= 10 writes; `--full-migration` caps initial batch <= 25)
 */

const fs = require('fs');
const { verifyCatalogBackupArchive } = require('./backup-product-catalog');
const {
  PILOT_MAX_WRITES,
  CONSERVATIVE_LIVE_MAX_BATCH_SIZE,
  executeEnrichmentMigration,
  executeEnrichmentRollback
} = require('../src/search/enrichment/enrichmentMigrationService');
const { MIGRATION_MODES } = require('../src/search/enrichment/enrichmentMigrationModels');
const {
  EXPECTED_CLUSTER_HOST,
  EXPECTED_DATABASE,
  createMongooseLiveMigrationAdapter,
  openVerifiedMigrationConnection
} = require('../src/search/enrichment/liveMigrationAdapter');
const { classifyAuditDriverError } = require('./audit-catalog-search-readiness');

function parseMigrationCliArgs(argv = []) {
  const args = new Set(argv);
  const getVal = (prefix) => {
    const hit = argv.find((a) => a.startsWith(prefix));
    return hit ? hit.slice(prefix.length).trim() : '';
  };

  let mode = MIGRATION_MODES.DRY_RUN;
  if (args.has('--verify')) mode = MIGRATION_MODES.VERIFY;
  else if (args.has('--rollback')) mode = MIGRATION_MODES.ROLLBACK;
  else if (args.has('--resume')) mode = MIGRATION_MODES.RESUME;
  else if (args.has('--apply')) mode = MIGRATION_MODES.APPLY;

  const pilot = !args.has('--full-migration');
  const rawBatch = parseInt(getVal('--batch-size=') || (pilot ? '10' : String(CONSERVATIVE_LIVE_MAX_BATCH_SIZE)), 10);
  const rawDelay = parseInt(getVal('--batch-delay-ms=') || '250', 10);
  const rawMaxAge = parseFloat(getVal('--max-backup-age-hours=') || '24');

  return {
    mode,
    pilot,
    fullMigration: args.has('--full-migration'),
    allowLiveMigration: args.has('--allow-live-migration'),
    useMigrationEnv: args.has('--use-migration-env'),
    useAuditEnv: args.has('--use-audit-env'),
    checkPrerequisites: args.has('--check-prerequisites'),
    confirmPreviousExecutorStopped: args.has('--confirm-previous-executor-stopped'),
    legacyUseEnvUri: args.has('--use-env-uri'),
    confirmCluster: getVal('--confirm-cluster='),
    confirmDb: getVal('--confirm-db='),
    backupManifestPath: getVal('--backup-manifest='),
    planHash: getVal('--plan-hash='),
    runId: getVal('--run-id=') || '',
    batchSize: Number.isFinite(rawBatch) ? rawBatch : 10,
    batchDelayMs: Number.isFinite(rawDelay) ? rawDelay : 250,
    maxBackupAgeHours: Number.isFinite(rawMaxAge) ? rawMaxAge : 24,
    maxPlannedWrites: pilot ? PILOT_MAX_WRITES : null
  };
}

function validateMigrationCliArgs(opts) {
  if (opts.legacyUseEnvUri) {
    return '--use-env-uri (MONGODB_URI) is permanently forbidden. Never reuse production app credentials for migration.';
  }
  if (!opts.confirmCluster || !opts.confirmDb) {
    return 'Missing required identity confirmation flags: --confirm-cluster=cluster0.hxkq0ai.mongodb.net --confirm-db=test';
  }
  if (opts.confirmCluster.toLowerCase() !== EXPECTED_CLUSTER_HOST) {
    return `Cluster confirmation '${opts.confirmCluster}' must match '${EXPECTED_CLUSTER_HOST}'.`;
  }
  if (opts.confirmDb !== EXPECTED_DATABASE) {
    return `Database confirmation '${opts.confirmDb}' must match '${EXPECTED_DATABASE}'.`;
  }

  const isReadOnlyMode = opts.checkPrerequisites || opts.mode === MIGRATION_MODES.DRY_RUN || opts.mode === MIGRATION_MODES.VERIFY;
  if (isReadOnlyMode) {
    if (!opts.useAuditEnv && !opts.useMigrationEnv) {
      return 'Dry-run/verify/prerequisite-check requires --use-audit-env (JESFI_AUDIT_MONGODB_URI) or --use-migration-env (JESFI_MIGRATION_MONGODB_URI).';
    }
  } else {
    if (!opts.allowLiveMigration || !opts.useMigrationEnv) {
      return 'Write mode requires explicit --allow-live-migration --use-migration-env (JESFI_MIGRATION_MONGODB_URI).';
    }
    if (!opts.backupManifestPath) {
      return 'Write mode requires --backup-manifest=<path-to-verified-manifest.json>.';
    }
    if (opts.mode === MIGRATION_MODES.APPLY && !opts.planHash) {
      return 'APPLY mode requires explicit reviewed --plan-hash=<planHash>.';
    }
    if ((opts.mode === MIGRATION_MODES.RESUME || opts.mode === MIGRATION_MODES.ROLLBACK) && !opts.runId) {
      return `${opts.mode} mode requires --run-id=<runId>.`;
    }
  }

  if (opts.batchSize < 1 || opts.batchSize > CONSERVATIVE_LIVE_MAX_BATCH_SIZE) {
    return `--batch-size must be between 1 and ${CONSERVATIVE_LIVE_MAX_BATCH_SIZE}.`;
  }
  if (opts.pilot && opts.batchSize > PILOT_MAX_WRITES) {
    return `Pilot mode caps --batch-size at <= ${PILOT_MAX_WRITES}.`;
  }
  return null;
}

async function runMigrationCli(env = process.env, argv = process.argv.slice(2)) {
  const opts = parseMigrationCliArgs(argv);
  const errMsg = validateMigrationCliArgs(opts);
  if (errMsg) {
    console.error(`[Phase 3.3B Migration Error] ${errMsg}`);
    process.exit(2);
  }

  const isReadOnlyMode = opts.checkPrerequisites || opts.mode === MIGRATION_MODES.DRY_RUN || opts.mode === MIGRATION_MODES.VERIFY;
  const connUri = opts.useMigrationEnv
    ? env.JESFI_MIGRATION_MONGODB_URI
    : (isReadOnlyMode ? env.JESFI_AUDIT_MONGODB_URI : '');

  if (!connUri || !String(connUri).trim()) {
    console.error('[Phase 3.3B Migration Error] Missing required environment URI variable.');
    process.exit(2);
  }

  let verifiedManifest = null;
  if (!isReadOnlyMode) {
    const check = verifyCatalogBackupArchive({
      manifestFilePath: opts.backupManifestPath,
      expectedDatabase: EXPECTED_DATABASE,
      expectedCollection: 'products'
    });
    if (!check.valid) {
      console.error(`[Phase 3.3B Migration Error] Backup archive verification failed: ${check.errors.join('; ')}`);
      process.exit(2);
    }
    verifiedManifest = JSON.parse(fs.readFileSync(opts.backupManifestPath, 'utf8'));
  }

  let conn = null;
  try {
    const opened = await openVerifiedMigrationConnection({
      migrationUri: connUri,
      confirmCluster: opts.confirmCluster,
      confirmDb: opts.confirmDb,
      env: isReadOnlyMode && opts.useAuditEnv ? { MONGODB_URI: env.MONGODB_URI } : env
    });
    conn = opened.conn;

    if (opts.checkPrerequisites) {
      console.log(JSON.stringify({
        ok: true,
        mode: 'CHECK_PREREQUISITES',
        prerequisites: opened.prerequisites
      }, null, 2));
      return;
    }

    if (!isReadOnlyMode && !opened.prerequisites.allPrerequisitesReady) {
      throw new Error(
        `MIGRATION_PREREQUISITES_NOT_READY: Missing recommended journal collections or indexes (${opened.prerequisites.missingRecommendedIndexes.join(', ') || 'collections absent'}).`
      );
    }

    const adapter = createMongooseLiveMigrationAdapter({
      ProductModel: opened.models.ProductModel,
      RunModel: opened.models.RunModel,
      JournalModel: opened.models.JournalModel,
      env
    });

    const targetConfig = {
      targetUri: connUri,
      expectedClusterHost: opts.confirmCluster,
      targetDbName: opts.confirmDb,
      expectedTargetDbName: EXPECTED_DATABASE,
      allowControlledLiveMigration: !isReadOnlyMode,
      writeAuthorization: !isReadOnlyMode ? 'LIVE_MIGRATION_AUTHORIZED' : undefined,
      backupManifest: verifiedManifest,
      maxBackupAgeHours: opts.maxBackupAgeHours,
      pilotMode: opts.pilot,
      maxPlannedWrites: opts.maxPlannedWrites,
      batchSize: opts.batchSize,
      planHash: opts.planHash || undefined,
      confirmPreviousExecutorStopped: opts.confirmPreviousExecutorStopped
    };

    const result = opts.mode === MIGRATION_MODES.ROLLBACK
      ? await executeEnrichmentRollback({
        adapter,
        runId: opts.runId,
        targetConfig
      })
      : await executeEnrichmentMigration({
        adapter,
        mode: opts.mode,
        runId: opts.runId || undefined,
        batchSize: opts.batchSize,
        maxPlannedWrites: opts.maxPlannedWrites,
        batchDelayMs: opts.batchDelayMs,
        targetConfig
      });

    console.log(JSON.stringify({
      ok: true,
      mode: opts.mode,
      pilot: opts.pilot,
      prerequisites: opened.prerequisites,
      result
    }, null, 2));
  } finally {
    if (conn && typeof conn.close === 'function') {
      await conn.close(true).catch(() => {});
    }
  }
}

if (require.main === module) {
  runMigrationCli().catch((err) => {
    const cls = classifyAuditDriverError(err, 'migration_cli');
    console.error(`[Phase 3.3B Migration Error] [${cls.errorCategory}]:`, err.message);
    process.exit(1);
  });
}

module.exports = {
  parseMigrationCliArgs,
  validateMigrationCliArgs,
  runMigrationCli
};
