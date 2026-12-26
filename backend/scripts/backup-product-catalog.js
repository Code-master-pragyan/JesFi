'use strict';

/**
 * JesFi Phase 3.3B — Lightweight Canonical Extended-JSON Catalog Backup & Verifier
 *
 * Security & Fidelity Guarantees:
 * - Reuses `JESFI_AUDIT_MONGODB_URI` ONLY (`--use-audit-env`), never `MONGODB_URI`, never `.env`.
 * - Verifies exact cluster hostname (`cluster0.hxkq0ai.mongodb.net`), DB (`test`), and `products`.
 * - Forces `autoIndex: false, autoCreate: false, autoSearchIndex: false, bufferCommands: false`.
 * - Preserves full Product BSON documents (ObjectId, Date, Int32/Double/Long, searchMeta,
 *   catalogSource, variants, colorVariants) via canonical BSON Extended JSON (`relaxed: false`).
 * - Streams to `.tmp`, verifies stream completion, and atomically renames only upon full EOF.
 * - Writes separate SHA-256 manifest, refuses overwriting existing completed backups,
 *   never prints private wholesale prices/products/credentials, and cleans `.tmp` on failure.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EJSON } = require('bson');

const {
  AUDIT_BUDGET_BOUNDS,
  defaultMonotonicNow,
  streamBoundedCursor,
  classifyAuditDriverError,
  openVerifiedReadOnlyAuditConnection,
  buildIsolatedReadOnlyModels,
  parseReadOnlyCliArgs
} = require('./audit-catalog-search-readiness');

const BACKUP_VERSION = '1.0.0';
const DEFAULT_BACKUP_DIR = 'D:\\JesFi-Backups';
const DEFAULT_BACKUP_MAX_SCAN_DOCS = 10000;
const DEFAULT_BACKUP_DEADLINE_MS = 60000;

function formatSafeTimestamp(d = new Date()) {
  const iso = d.toISOString();
  return iso.replace(/[:.]/g, '-').slice(0, 19) + 'Z';
}

function getBackupPaths(backupDir, backupId) {
  const cleanDir = path.resolve(backupDir);
  const cleanId = String(backupId || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!cleanId) throw new Error('Invalid backupId.');
  return {
    backupId: cleanId,
    dataFilePath: path.join(cleanDir, `${cleanId}.ejson.ndjson`),
    tempFilePath: path.join(cleanDir, `${cleanId}.ejson.ndjson.tmp`),
    manifestFilePath: path.join(cleanDir, `${cleanId}.manifest.json`)
  };
}

/**
 * Executes a bounded read-only streaming EJSON backup of `ProductModel` into `backupDir`.
 * Refuses to overwrite existing completed backups and removes `.tmp` on any failure.
 */
async function executeCatalogEjsonBackup({
  ProductModel,
  dbIdentity,
  backupDir = DEFAULT_BACKUP_DIR,
  backupId = null,
  maxScanDocs = DEFAULT_BACKUP_MAX_SCAN_DOCS,
  batchSize = 100,
  deadlineMs = DEFAULT_BACKUP_DEADLINE_MS,
  queryMaxTimeMs = 15000,
  nowFn = defaultMonotonicNow,
  clockFn = () => new Date()
}) {
  if (!ProductModel || typeof ProductModel.find !== 'function') {
    throw new Error('executeCatalogEjsonBackup requires a valid guarded ProductModel.');
  }
  if (!dbIdentity || dbIdentity.clusterIdentityVerified !== true || !dbIdentity.connectedDatabase) {
    throw new Error('Verified database and cluster identity required before backup.');
  }

  const startedAt = nowFn();
  const timestamp = clockFn();
  const resolvedId = backupId || `jesfi-products-${dbIdentity.connectedDatabase}-${formatSafeTimestamp(timestamp)}`;
  const paths = getBackupPaths(backupDir, resolvedId);

  fs.mkdirSync(path.dirname(paths.dataFilePath), { recursive: true });
  if (fs.existsSync(paths.dataFilePath) || fs.existsSync(paths.manifestFilePath)) {
    throw new Error(`BACKUP_ALREADY_EXISTS: Refusing to overwrite existing backup '${resolvedId}'.`);
  }
  if (fs.existsSync(paths.tempFilePath)) {
    throw new Error(`BACKUP_TEMP_EXISTS: Stale temp file '${paths.tempFilePath}' exists; remove manually before retrying.`);
  }

  const safeBatchSize = Math.min(AUDIT_BUDGET_BOUNDS.BATCH_SIZE.max, Math.max(10, Number(batchSize) || 100));
  const safeMaxScan = Math.min(50000, Math.max(1, Number(maxScanDocs) || DEFAULT_BACKUP_MAX_SCAN_DOCS));
  const safeDeadlineMs = Math.min(120000, Math.max(100, Number(deadlineMs) || DEFAULT_BACKUP_DEADLINE_MS));
  const deadlineAtMs = startedAt + safeDeadlineMs;

  const hasher = crypto.createHash('sha256');
  const seenIds = new Set();
  let documentCount = 0;
  let byteSize = 0;
  let fd = null;

  try {
    fd = fs.openSync(paths.tempFilePath, 'wx');

    const streamRes = await streamBoundedCursor({
      stageName: 'catalogEjsonBackup',
      model: ProductModel,
      filter: {},
      projection: null,
      sort: { _id: 1 },
      batchSize: safeBatchSize,
      defaultQueryMaxMs: Math.max(100, Number(queryMaxTimeMs) || 15000),
      stageDeadlineAtMs: deadlineAtMs,
      overallDeadlineAtMs: deadlineAtMs,
      nowFn,
      onDoc: (doc) => {
        if (documentCount >= safeMaxScan) {
          throw new Error(`BACKUP_TRUNCATED: Document count exceeded configured maxScanDocs (${safeMaxScan}).`);
        }
        const rawId = doc && doc._id ? String(doc._id) : '';
        if (!rawId) {
          throw new Error('BACKUP_INVALID_DOC: Product document missing _id.');
        }
        if (seenIds.has(rawId)) {
          throw new Error(`BACKUP_DUPLICATE_ID: Duplicate product _id '${rawId}' encountered during cursor scan.`);
        }
        seenIds.add(rawId);

        const serializedLine = `${EJSON.stringify(doc, { relaxed: false })}\n`;
        const buf = Buffer.from(serializedLine, 'utf8');
        fs.writeSync(fd, buf, 0, buf.length);
        hasher.update(buf);
        byteSize += buf.length;
        documentCount += 1;
      }
    });

    if (Number(streamRes.docsYielded) !== documentCount) {
      throw new Error(`BACKUP_INCOMPLETE: Cursor docsYielded (${streamRes.docsYielded}) != serialized count (${documentCount}).`);
    }

    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;

    const sha256 = hasher.digest('hex');
    fs.renameSync(paths.tempFilePath, paths.dataFilePath);

    const manifest = {
      backupVersion: BACKUP_VERSION,
      backupType: 'lightweight_ejson_catalog_backup',
      backupId: paths.backupId,
      format: 'canonical_extended_json_ndjson',
      createdAt: timestamp.toISOString(),
      database: dbIdentity.connectedDatabase,
      collection: dbIdentity.verifiedCollection || 'products',
      dbIdentity: {
        clusterIdentityVerified: true,
        clusterLabelPrefix: dbIdentity.clusterLabelPrefix || null,
        clusterFingerprintSha256: dbIdentity.clusterFingerprintSha256 || null,
        connectedDatabase: dbIdentity.connectedDatabase,
        verifiedCollection: dbIdentity.verifiedCollection || 'products'
      },
      documentCount,
      uniqueProductIdCount: seenIds.size,
      byteSize,
      sha256,
      dataFileName: path.basename(paths.dataFilePath),
      completeness: {
        isComplete: true,
        truncated: false,
        timedOut: false,
        maxScanDocs: safeMaxScan
      },
      limitations: [
        'Single-collection Extended JSON backup of test.products; NOT a cross-collection point-in-time snapshot across orders or shoppingslips.',
        'Backup checksum and parse verification do NOT equate to a verified live database restore.'
      ],
      confidentialNotice: 'Contains confidential commercial pricing and merchant catalog records. Do not commit to Git or print product rows.',
      elapsedMs: Math.round(Math.max(0, nowFn() - startedAt))
    };

    fs.writeFileSync(paths.manifestFilePath, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });

    return {
      ok: true,
      dataFilePath: paths.dataFilePath,
      manifestFilePath: paths.manifestFilePath,
      manifest
    };
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
    if (fs.existsSync(paths.tempFilePath)) {
      try { fs.unlinkSync(paths.tempFilePath); } catch {}
    }
    throw err;
  }
}

/**
 * Verifies an Extended JSON backup archive + manifest strictly offline:
 * - Reads manifest without modifying anything
 * - Recomputes SHA-256 and exact byte count over the NDJSON archive
 * - Parses every line via canonical `EJSON.parse(..., { relaxed: false })`
 * - Validates unique `_id`s, document count, required BSON types, and round-trip parseability.
 */
function verifyCatalogBackupArchive({
  manifestFilePath,
  dataFilePath = null,
  expectedDatabase = 'test',
  expectedCollection = 'products'
}) {
  const errors = [];
  if (!manifestFilePath || !fs.existsSync(manifestFilePath)) {
    return { valid: false, errors: ['Manifest file does not exist.'], summary: null };
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestFilePath, 'utf8'));
  } catch (err) {
    return { valid: false, errors: [`Manifest JSON invalid: ${err.message}`], summary: null };
  }

  if (!manifest || manifest.backupVersion !== BACKUP_VERSION) {
    errors.push(`Unsupported or missing backupVersion '${manifest?.backupVersion}'.`);
  }
  if (!manifest?.completeness || manifest.completeness.isComplete !== true || manifest.completeness.truncated || manifest.completeness.timedOut) {
    errors.push('Manifest completeness flag indicates incomplete, truncated, or timed-out backup.');
  }
  if (expectedDatabase && manifest.database !== expectedDatabase) {
    errors.push(`Manifest database '${manifest.database}' does not match expected '${expectedDatabase}'.`);
  }
  if (expectedCollection && manifest.collection !== expectedCollection) {
    errors.push(`Manifest collection '${manifest.collection}' does not match expected '${expectedCollection}'.`);
  }
  if (!manifest.sha256 || !/^[a-f0-9]{64}$/i.test(String(manifest.sha256))) {
    errors.push('Manifest missing valid SHA-256 digest.');
  }

  const resolvedDataPath = dataFilePath || path.join(path.dirname(manifestFilePath), String(manifest.dataFileName || ''));
  if (!resolvedDataPath || !fs.existsSync(resolvedDataPath)) {
    errors.push('Backup NDJSON data file does not exist.');
    return { valid: false, errors, summary: null };
  }

  const rawBuffer = fs.readFileSync(resolvedDataPath);
  const actualByteSize = rawBuffer.length;
  const actualSha256 = crypto.createHash('sha256').update(rawBuffer).digest('hex');

  if (Number(manifest.byteSize) !== actualByteSize) {
    errors.push(`Byte size mismatch: manifest=${manifest.byteSize}, actual=${actualByteSize}.`);
  }
  if (String(manifest.sha256).toLowerCase() !== actualSha256.toLowerCase()) {
    errors.push(`SHA-256 checksum mismatch: manifest=${manifest.sha256}, actual=${actualSha256}.`);
  }

  const text = rawBuffer.toString('utf8');
  if (text.length > 0 && !text.endsWith('\n')) {
    errors.push('Backup archive appears truncated (missing trailing newline).');
  }

  const lines = text.split('\n').filter((line) => line.length > 0);
  const uniqueIds = new Set();
  let bsonDatesCount = 0;
  let searchMetaPresentCount = 0;
  let explicitCatalogSourceCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    let parsed;
    try {
      parsed = EJSON.parse(lines[i], { relaxed: false });
    } catch (parseErr) {
      errors.push(`EJSON parse error on line ${i + 1}: ${parseErr.message}`);
      break;
    }
    if (!parsed || typeof parsed !== 'object' || !parsed._id) {
      errors.push(`Line ${i + 1} missing _id.`);
      continue;
    }
    const idStr = String(parsed._id);
    if (uniqueIds.has(idStr)) {
      errors.push(`Duplicate product _id '${idStr}' on line ${i + 1}.`);
    } else {
      uniqueIds.add(idStr);
    }
    if (parsed.createdAt instanceof Date || parsed.updatedAt instanceof Date) {
      bsonDatesCount += 1;
    }
    if (parsed.searchMeta !== undefined) searchMetaPresentCount += 1;
    if (parsed.catalogSource !== undefined) explicitCatalogSourceCount += 1;

    // Confirm EJSON round-trip serialization does not throw
    try {
      EJSON.stringify(parsed, { relaxed: false });
    } catch (rtErr) {
      errors.push(`BSON round-trip serialization failed on line ${i + 1}: ${rtErr.message}`);
    }
  }

  if (Number(manifest.documentCount) !== lines.length) {
    errors.push(`Document count mismatch: manifest=${manifest.documentCount}, parsedLines=${lines.length}.`);
  }
  if (Number(manifest.uniqueProductIdCount) !== uniqueIds.size) {
    errors.push(`Unique ID count mismatch: manifest=${manifest.uniqueProductIdCount}, uniqueParsed=${uniqueIds.size}.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    summary: {
      backupId: manifest.backupId || null,
      database: manifest.database || null,
      collection: manifest.collection || null,
      documentCount: lines.length,
      uniqueProductIdCount: uniqueIds.size,
      byteSize: actualByteSize,
      sha256: actualSha256,
      bsonDatesCount,
      searchMetaPresentCount,
      explicitCatalogSourceCount
    }
  };
}

function validateBackupCliArgs(argv = [], opts) {
  const args = new Set(argv);
  const getVal = (prefix) => {
    const hit = argv.find((a) => a.startsWith(prefix));
    return hit ? hit.slice(prefix.length).trim() : '';
  };
  const verifyMode = args.has('--verify');
  const manifestPath = getVal('--manifest=');
  const dataFilePath = getVal('--data-file=');
  const backupDir = getVal('--backup-dir=') || DEFAULT_BACKUP_DIR;
  const backupId = getVal('--backup-id=') || '';
  const maxScanRaw = getVal('--max-scan=');
  const maxScanDocs = maxScanRaw ? parseInt(maxScanRaw, 10) : DEFAULT_BACKUP_MAX_SCAN_DOCS;

  if (verifyMode) {
    if (!manifestPath) {
      return { error: '--verify requires --manifest=<path-to-manifest.json>.' };
    }
    return {
      verifyMode: true,
      manifestPath,
      dataFilePath: dataFilePath || null,
      confirmDb: getVal('--confirm-db=') || 'test',
      confirmCollection: getVal('--confirm-collection=') || 'products'
    };
  }

  if (opts.legacyUseEnvUri) {
    return { error: '--use-env-uri (MONGODB_URI) is blocked. Use --use-audit-env with JESFI_AUDIT_MONGODB_URI.' };
  }
  if (!opts.allowReadOnlyConnect || !opts.useAuditEnv || !opts.confirmCluster || !opts.confirmDb) {
    return {
      error: 'Live backup requires: --allow-read-only-connect --use-audit-env --confirm-cluster=cluster0.hxkq0ai.mongodb.net --confirm-db=test [--confirm-collection=products]'
    };
  }
  if (!Number.isInteger(maxScanDocs) || maxScanDocs < 1 || maxScanDocs > 50000) {
    return { error: '--max-scan must be an integer between 1 and 50000.' };
  }

  return {
    verifyMode: false,
    backupDir,
    backupId: backupId || null,
    maxScanDocs
  };
}

async function runBackupCli(env = process.env, argv = process.argv.slice(2)) {
  const opts = parseReadOnlyCliArgs(argv);
  const parsed = validateBackupCliArgs(argv, opts);
  if (parsed.error) {
    console.error(`[Phase 3.3B Backup Error] ${parsed.error}`);
    process.exit(2);
  }

  if (parsed.verifyMode) {
    const res = verifyCatalogBackupArchive({
      manifestFilePath: parsed.manifestPath,
      dataFilePath: parsed.dataFilePath,
      expectedDatabase: parsed.confirmDb,
      expectedCollection: parsed.confirmCollection
    });
    console.log(JSON.stringify(res, null, 2));
    if (!res.valid) process.exitCode = 1;
    return;
  }

  const auditUri = env.JESFI_AUDIT_MONGODB_URI;
  if (!auditUri || !String(auditUri).trim()) {
    console.error('[Phase 3.3B Backup Error] Missing JESFI_AUDIT_MONGODB_URI. Do not reuse production MONGODB_URI.');
    process.exit(2);
  }

  let conn = null;
  try {
    const opened = await openVerifiedReadOnlyAuditConnection({
      auditUri,
      confirmCluster: opts.confirmCluster,
      confirmDb: opts.confirmDb,
      confirmCollection: opts.confirmCollection || 'products',
      maxConnectRetries: opts.maxConnectRetriesOpt?.present ? opts.maxConnectRetriesOpt.value : 1
    });
    conn = opened.conn;
    const models = buildIsolatedReadOnlyModels(conn);
    const out = await executeCatalogEjsonBackup({
      ProductModel: models.ProductModel,
      dbIdentity: opened.dbIdentity,
      backupDir: parsed.backupDir,
      backupId: parsed.backupId,
      maxScanDocs: parsed.maxScanDocs,
      batchSize: opts.batchSizeOpt?.present ? opts.batchSizeOpt.value : 100,
      deadlineMs: opts.overallDeadlineMsOpt?.present ? opts.overallDeadlineMsOpt.value : DEFAULT_BACKUP_DEADLINE_MS,
      queryMaxTimeMs: opts.queryMaxTimeMsOpt?.present ? opts.queryMaxTimeMsOpt.value : 15000
    });

    // Print sanitized manifest summary only (never raw Product docs)
    console.log(JSON.stringify({
      ok: true,
      dataFilePath: out.dataFilePath,
      manifestFilePath: out.manifestFilePath,
      manifest: out.manifest
    }, null, 2));
  } finally {
    if (conn && typeof conn.close === 'function') {
      await conn.close(true).catch(() => {});
    }
  }
}

if (require.main === module) {
  runBackupCli().catch((err) => {
    const cls = classifyAuditDriverError(err, 'backup_cli');
    console.error(`[Phase 3.3B Backup Error] [${cls.errorCategory}]:`, err.message);
    process.exit(1);
  });
}

module.exports = {
  BACKUP_VERSION,
  DEFAULT_BACKUP_DIR,
  DEFAULT_BACKUP_MAX_SCAN_DOCS,
  DEFAULT_BACKUP_DEADLINE_MS,
  getBackupPaths,
  executeCatalogEjsonBackup,
  verifyCatalogBackupArchive,
  validateBackupCliArgs,
  runBackupCli
};
