# JesFi Phase 3.1 — Infrastructure-Aware Search Readiness, Audit & Atlas Architecture

## 1. Verified Infrastructure Snapshot
- **MongoDB Atlas:** `Cluster0` (`JesFi` / `Project 0`), **M0 Free**, MongoDB **8.0.40**, **AWS Mumbai (`ap-south-1`)**, `149.84 MB / 512 MB` storage, `17 / 500` connections observed, operational target likely `test.products` (`417` docs), **automated backups inactive**, Search + Vector index limit **3** combined (`1` used by `sample_mflix.movies.default`, **`2` slots free**, `0` JesFi product search indexes). Conventional indexes (`8` READY): `_id_`, `shop_1`, `town_1`, `category_1`, `isAvailable_1`, `name_text_description_text`, `shop_1_isAvailable_1_stock_1`, `town_1_isAvailable_1_stock_1`.
- **Render Web Service:** `JesFi-backend` (`api.jesfi.in`), **Free** (`0.1 CPU`, `512 MB RAM`), **Ohio, US East**, subject to spin-down, detailed CPU/RAM dashboard metrics unavailable without plan upgrade.
- **Default Flag Invariant:** `ADVANCED_SEARCH_V2_ENABLED` remains `'false'` by default, and clients without `X-JesFi-Search-Contract: 2c3` safely stay on legacy search even if the flag is enabled.

---

## 2. Database Identity Verification, Temp Read-Only User & Safe Audit Execution

### A. Why Both Cluster Host + DB Name + Collection Must Be Verified
- `backend/src/server.js` loads local `backend/.env` (when present) and calls `mongoose.connect(process.env.MONGODB_URI, mongoOptions)` with **no explicit `dbName` property**. Mongoose targets the DB in the `MONGODB_URI` path segment—or defaults to **`test`** when omitted.
- **DB name alone is insufficient** because staging/local clusters can also name their DB `test`. Therefore, `audit-catalog-search-readiness.js` enforces:
  1. Dedicated env var **`JESFI_AUDIT_MONGODB_URI`** via `--use-audit-env` (refuses `--use-env-uri`, never loads `backend/.env`, never falls back to `MONGODB_URI`).
  2. Explicit **`--confirm-cluster=<clusterPrefixOrHost>`**, **`--confirm-db=<dbName>`**, and **`--confirm-collection=products`**.
  3. Isolated `mongoose.createConnection(..., { autoIndex: false, autoCreate: false, bufferCommands: false })` with schema-free read-only guards (`find`, `findOne`, `countDocuments`, `estimatedDocumentCount`, `distinct`, and `aggregate` rejecting `$out`/`$merge`), zero `server.js` or `src/models/*.js` imports, and forced connection/cursor cleanup in `finally`.

### B. Owner Checklist: Compare Render Production vs. Local Audit Target (Zero Secrets Printed)
1. **In Render Dashboard (`JesFi-backend` → Environment):** Inspect `MONGODB_URI` privately (reveal locally or copy into a blank local comparison note—do **not** paste into chat/logs) and extract ONLY:
   - Cluster hostname prefix/host before `.mongodb.net` (must match **`Cluster0`** host),
   - Optional path segment after `.mongodb.net/` (blank or `test` confirms DB `test`).
2. **In Atlas (`JesFi` → `Project 0` → `Cluster0` → Browse Collections):** Confirm `test.products` shows `417` documents.
3. **Create Temporary Read-Only Audit User in Atlas (`Database Access` → `Add New Database User`):**
   - Authentication Method: **Password** (e.g., username `jesfi_audit_ro`, strong random generated password—do not reuse app credentials).
   - Database User Privileges → Built-in Role / Specific Privileges: Grant **strictly `read` role scoped ONLY to database `test`** (do NOT grant `readWrite`, `atlasAdmin`, or access to `admin`/`local`).
   - Temporary Access: Enable **Temporary User** (e.g. 6 hours / 1 day) or manually **Delete/Revoke** the user immediately after completing Phase 3.1/3.2 verification.
4. **Why `secondaryPreferred` Is NOT a Security Control:**
   - `readPreference: 'secondaryPreferred'` only steers read routing toward secondaries when healthy; if a replica topology routes to primary or client code runs writes/DDL, `secondaryPreferred` provides zero write protection. True write prevention comes from **(a) the Atlas `read@test` DB user**, **(b) client-side `autoIndex: false` + `autoCreate: false` + Proxy write/aggregate guards**.
   - Furthermore, secondaries can trail `primary` replication briefly. For **authoritative Phase 3.2 migration planning / Shopping Slip backfill audits**, run with **`primary` reads + `?readConcernLevel=majority`**, understanding M0 does not provide cross-collection snapshot isolation across `products`, `shoppingslips`, and `orders` during live customer checkouts unless writes pause or per-doc CAS re-validates writes.

### C. Safe Transient PowerShell Supply & Execution Commands *(Do NOT execute without owner approval)*
```powershell
# Prompt masked password & construct transient session-only JESFI_AUDIT_MONGODB_URI (never written to disk/env file/PSReadLine history):
$sec = Read-Host "Enter temp audit user password" -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
$encPw = [Uri]::EscapeDataString($plain)
$plain = $null
$env:JESFI_AUDIT_MONGODB_URI = "mongodb+srv://jesfi_audit_ro:${encPw}@<CLUSTER_HOST>/test?retryWrites=true&w=majority"
$encPw = $null

# Step 1: Verify Cluster + DB + Collection Identity ONLY:
node backend/scripts/audit-catalog-search-readiness.js --allow-read-only-connect --use-audit-env --confirm-cluster=cluster0 --confirm-db=test --confirm-collection=products --verify-identity-only

# Step 2 (after Step 1 succeeds): Run Bounded Read-Only Catalog Audit:
node backend/scripts/audit-catalog-search-readiness.js --allow-read-only-connect --use-audit-env --confirm-cluster=cluster0 --confirm-db=test --confirm-collection=products

# Cleanup transient session variable immediately after audit:
Remove-Item Env:JESFI_AUDIT_MONGODB_URI -ErrorAction SilentlyContinue
```

---

## 3. Infrastructure-Aware Resource Assessment (Section 5)

| Dimension | Current Search Config | Proposed Conservative Render-Free Profile (Future Phase 3) | Basis |
|---|---|---|---|
| `MAX_CONCURRENT_EXPENSIVE_SEARCHES` | `6` | **`2`** | Conservative for `0.1 CPU` / `512 MB RAM` |
| `MAX_EXPENSIVE_QUEUE_LENGTH` | `12` | **`4`** | Prevents queue wait accumulation under `0.1 CPU` |
| `MAX_CONCURRENT_SUGGESTIONS` / Queue | `12` / `16` | **`4` / `6`** | Caps typing-burst overlap against `/api/orders` |
| Full Search Deadline / Suggestions Deadline | `4500 ms` / `2000 ms` | **`4500 ms` / `2000 ms`** *(keep headroom for Ohio↔Mumbai RTT)* | Estimated cross-region round trips |

*(Production defaults in `searchConfig.js` are **NOT changed** in Phase 3.1.)*

### Physics & Bottleneck Breakdown *(Estimated vs. Offline Measured)*
- **Offline Measured (`test-advanced-retrieval.js`, `test-search-resource-and-telemetry.js`, local Node):**
  - Query understanding: `~0.30 ms/query` (`3,000` iterations).
  - In-memory enrichment classification: `~0.50 ms/doc`.
  - Full V2 search on `163–411` local SKUs: mean `10.7–12.5 ms`, p95 `~24–27 ms`.
  - `3,000` SKUs @ `c=50` (with current `6/12` cap): `18` completed (`200`), `32` cleanly fast-rejected (`503`), p95 `~1.36 s`, `eventLoopP95Ms=0`, heap delta bounded.
- **Theoretical Estimates for Deployed Production (Render Ohio Free ↔ Atlas Mumbai M0):**
  - **Cross-region RTT (Ohio ↔ Mumbai):** Typically **`~180–240 ms` per sequential round trip** (NOT yet measured live). Every search request currently executes: (1) `Town.find`, (2) `Shop.find`, (3) Stage 1 `Product` cursor (1+ `getMore` batches at `batchSize=200`, ~2–3 trips for `417` SKUs), (4) optional bounded fuzzy fallback if 0 primary hits, (5) Stage 2 `Product.find($in)`, (6) Stage 2 `Shop`/`Town` O(1) parent revalidation → roughly **`~6–8` sequential RTTs (`~1.1–1.9 s` network wait alone)** before CPU work. Raising `CANDIDATE_BATCH_SIZE` cleanly (e.g. `250` on a `417`-SKU catalog) collapses Stage 1 cursor into `1–2` round trips.
  - **CPU throttling (`0.1` vCPU):** Under `6` concurrent searches performing regex + `resolveCandidateMetadata` recomputation across un-enriched SKUs, CPU bursts can saturate the single `0.1` vCPU slice and delay **same-process `/api/orders`, Razorpay verification, and webhook handlers** on the Node event loop. Backfilling `searchMeta` eliminates runtime rule recomputation almost entirely (`~0.1 ms` cached metadata read instead of `~0.5 ms` full classifier per doc).
  - **Render Free spin-down cold start:** First request after idle incurs Node process boot + TCP/TLS handshake to `ap-south-1` MongoDB (`5s` `serverSelectionTimeoutMS`). Keep deadlines realistic (`>= 4500ms`) so normal cold-cache queries do not trip false `503` budget errors while queue overflow (`> 4` waiters) fails fast cleanly.

---

## 4. Alternative Lightweight Monitoring Strategy (Section 6)
Because Render Free hides detailed CPU/RAM graphs, collect telemetry safely in-process using Node built-ins + existing `searchTelemetryService.js` (ZERO external SaaS, ZERO public routes, ONLY `super_admin`-protected `GET /api/products/search-telemetry`):
- Extend `searchTelemetryService.getSnapshot()` in a future phase with bounded scalar snapshots of:
  - `process.memoryUsage()` (`rss`, `heapUsed`, `heapTotal`, `external` MB — `O(1)` call on snapshot read),
  - Incremental `process.cpuUsage()` window delta (user/system ms between last sample & now),
  - `perf_hooks.monitorEventLoopDelay({ resolution: 20 })` `.percentile(95)` / `.max`,
  - Separate fixed buckets for **database I/O time vs. JS CPU time**, **`waitedMs` queue wait histogram**, and **per-route budget/admission rejection rates**.
- **Low-noise operational logging:** Emit structured single-line log events ONLY on exceptional thresholds (`durationMs > 2000ms` or `status === 503`), containing ONLY surface, status code, elapsed ms, candidate count, and heap MB—never query text or PII.

---

## 5. Proposed Dedicated Atlas Search Index (`jesfi_products_search_v1`) & Provider Design (Section 7)

### Index Target & Quota Fit
- Database/collection: `test.products`, index name: **`jesfi_products_search_v1`**.
- Uses **1** of the **2** remaining free Search index slots on M0 (`sample_mflix.movies.default` remains untouched).
- **Not created during Phase 3.1.** Use **explicit static mapping (`"dynamic": false`)** on verified `Product.js` fields to stay well within M0 free RAM/disk quotas:

```json
{
  "mappings": {
    "dynamic": false,
    "fields": {
      "name": {
        "type": "string",
        "analyzer": "lucene.standard",
        "multi": {
          "autocomplete": {
            "type": "autocomplete",
            "tokenization": "edgeGram",
            "minGram": 2,
            "maxGram": 15,
            "foldDiacritics": true
          }
        }
      },
      "description": { "type": "string", "analyzer": "lucene.standard" },
      "unit": { "type": "string", "analyzer": "lucene.keyword" },
      "category": { "type": "string", "analyzer": "lucene.standard" },
      "catalogSource": { "type": "token" },
      "isAvailable": { "type": "boolean" },
      "stock": { "type": "number" },
      "shop": { "type": "objectId" },
      "town": { "type": "objectId" },
      "retailPrice": { "type": "number" },
      "price": { "type": "number" },
      "searchMeta": {
        "type": "document",
        "fields": {
          "primaryTaxonomyId": { "type": "token" },
          "taxonomyIds": { "type": "token" },
          "brand": {
            "type": "string",
            "analyzer": "lucene.standard",
            "multi": { "kw": { "type": "token" } }
          },
          "productType": { "type": "string", "analyzer": "lucene.standard" },
          "aliases": { "type": "string", "analyzer": "lucene.standard" },
          "tags": { "type": "string", "analyzer": "lucene.standard" }
        }
      }
    }
  }
}
```
*(Deferred: `$vectorSearch` embeddings—would consume another limited slot & memory without current justification for a 417-SKU catalog.)*

### `CandidateProvider` Integration Architecture
Introduce a clean `CandidateProvider` port (`{ findCandidates({ frame, plan, baseFilter, budgets, deadline, signal }) }`) behind `advancedSearchService.js`:
1. **`MongoCursorCandidateProvider` (existing):** Bounded cursor scan over `retrievalPlanner` `$or` filters + `FUZZY_MAX_SCAN_DOCS` fallback.
2. **`AtlasSearchCandidateProvider` (future Phase 3+):** Runs bounded `$search` (`index: 'jesfi_products_search_v1'`) with compound `filter` (`isAvailable: true`, `stock > 0`, `shop in activeShopIds`, `town in activeTownIds`, `catalogSource != shopping_slip_internal`) + `should` (`name` autocomplete/fuzzy, `searchMeta.taxonomyIds`, `searchMeta.brand`, `searchMeta.aliases`, `description`) returning bounded compact `{ _id, searchScore }` (`limit <= 300`).
3. **Preserved Authoritative Gate & Fallback:**
   - Every Stage 1 hit (even from `$search`) passes through `resolveCandidateMetadata()` (ignoring stale `searchMeta`), `evaluateCandidateEligibilityAndConstraints()` (exact price, joint `variantConstraintEvaluator`, attributes/negation), `relevanceRanker.js`, **Stage 2 authoritative hydration**, live `Shop`/`Town` parent revalidation, and `shouldUseAdvancedSearchForRequest(req)` (`X-JesFi-Search-Contract: 2c3` capability safety).
   - **Atlas Search Eventual Consistency & Supplementary Coverage Plan (`mongot` ↔ `mongod`):**
     Authoritative Stage 2 hydration filters stale/bad IDs returned by `$search`, **but cannot recover eligible products missing from `$search`** due to `mongot` replication lag or `limit` truncation. Handle all 7 failure modes explicitly in Phase 3+:
     1. **Newly created products not yet indexed:** Keep a bounded recent-mutation supplement query (`MongoCursorCandidateProvider` scanning `updatedAt >= now - INDEX_LAG_WINDOW_MS`, e.g., last 5 minutes, capped tightly) OR merge Stage 1 hits with bounded fallback for newly modified SKUs before final constraint + ranking.
     2. **Recently renamed products:** Old names returned by stale `mongot` fail query-match / constraint verification in Stage 2; new names missed by `mongot` are covered by the bounded `updatedAt` supplement or fallback.
     3. **Updated `searchMeta`:** Stage 2 uses live `mongod` document values; `resolveCandidateMetadata()` verifies `inputFingerprint` against live fields and recomputes deterministically if `mongod` metadata is stale/lagged.
     4. **Deleted products:** Stale IDs returned by `$search` simply yield zero rows in Stage 2 `Product.find({ _id: { $in } })` and are dropped silently.
     5. **Changed `stock` and `isAvailable`:** Even if `$search` `compound.filter` is temporarily stale by seconds, Stage 2 authoritative `mongod` query enforces live `isAvailable: true`, `stock > 0`, active `Shop`, active `Town`, and exact variant stock before returning any item.
     6. **Index unavailable, rebuilding, or timed out:** Catch `$search` error / missing index error and immediately execute bounded `MongoCursorCandidateProvider` within remaining `REQUEST_DEADLINE_MS` so customer search degrades gracefully with zero outage.
     7. **Partial candidate coverage:** If `$search` caps top hits (`limit <= 300`) and omits eligible variant/price matches on a broad category query, trigger bounded supplementary `MongoCursorCandidateProvider` when returned eligible results are below page floor (`< pageSize`) and query intent is high-confidence.

---

## 6. Validated Windows Backup & Isolated Restore Procedure (Section 8)
Because Atlas automated snapshots are inactive on **M0 Free** and `Cluster0` currently uses `149.84 MB / 512 MB`, manual backups via **MongoDB Database Tools** (`mongodump` / `mongorestore` / `bsondump`) are mandatory before any migration write.

### A. Windows Installation & Verification *(Not yet installed on this workstation)*
1. Check installation: `mongodump --version; mongorestore --version; bsondump --version`
2. Install official **MongoDB Database Tools** on Windows:
   - Official MSI/ZIP from MongoDB Download Center (`mongodb-database-tools-windows-x86_64-*.msi`), OR Windows package manager (`winget install MongoDB.DatabaseTools`), adding `C:\Program Files\MongoDB\Tools\100\bin` to user `PATH`.
   - Re-verify in a new PowerShell window with `mongodump --version`.

### B. Validated `mongodump` & M0 Flag Rules
- **`--readConcern` is NOT a valid `mongodump` CLI flag** — specify read concern in the URI query string (`?readConcernLevel=majority`).
- **`--oplog` and `--db=admin` fail on Atlas M0 Free** because shared M0 tiers restrict cluster oplog / admin DB access.
- Construct URI securely in transient session memory using `[Security.SecureString]` (never hardcoded in scripts, git, or command history—see Section 2.C), targeting `read@test`:
```powershell
# Secure dump destination outside repository tree with owner-only Windows ACLs:
New-Item -ItemType Directory -Force -Path "D:\JesFi-Backups\atlas-test-YYYYMMDD-HHmm" | Out-Null
mongodump --uri="$env:JESFI_AUDIT_MONGODB_URI" --db=test --gzip --out="D:\JesFi-Backups\atlas-test-YYYYMMDD-HHmm"
# With majority read concern encoded cleanly in URI: ...mongodb.net/test?readConcernLevel=majority&w=majority
```

### C. Backup Consistency Limitation on Live M0 Writes
- Without `--oplog` / M0 continuous snapshots, `mongodump` yields **per-document durable reads (`readConcernLevel=majority`), NOT cross-collection point-in-time snapshot consistency** across `products`, `orders`, and `shoppingslips`. Schedule backups during low-traffic off-peak windows.

### D. Archive Verification & Isolated Local Restore Rehearsal
- **NEVER restore a duplicate `~150 MB` database into `Cluster0` M0 (`512 MB` cap) without capacity headroom verification and explicit owner approval.** Prefer an **isolated local MongoDB Community Server instance (`localhost:27017`)** for restore rehearsals:
```powershell
# 1. Verify BSON integrity & document counts offline:
bsondump --quiet "D:\JesFi-Backups\atlas-test-YYYYMMDD-HHmm\test\products.bson.gz" | Measure-Object -Line

# 2. Dry-run namespace remap first (zero writes):
mongorestore --dryRun --verbose --gzip --nsFrom="test.*" --nsTo="jesfi_restore_rehearsal.*" "D:\JesFi-Backups\atlas-test-YYYYMMDD-HHmm"

# 3. Execute restore ONLY against isolated local MongoDB (127.0.0.1:27017), NEVER production URI:
mongorestore --uri="mongodb://127.0.0.1:27017" --gzip --nsFrom="test.*" --nsTo="jesfi_restore_rehearsal.*" "D:\JesFi-Backups\atlas-test-YYYYMMDD-HHmm"
```
- **Complement with Phase 2C.2 Durable Rollback Journals:** Full `mongodump`/`mongorestore` recovers from catastrophic loss; granular rollback of `searchMeta` / `catalogSource` uses `EnrichmentMigrationJournal` and `audit-shopping-slip-products.js` rollback so live post-migration stock/orders are preserved.

---

## 7. Required Approvals & Recommended Phase 3.2 Sequence
1. Owner creates temporary Atlas `read@test` DB user (`Database Access`) and verifies `JESFI_AUDIT_MONGODB_URI` targets `Cluster0.test.products` cleanly via Step 1 (`--verify-identity-only`).
2. Owner installs MongoDB Database Tools (`mongodump` / `mongorestore` / `bsondump`), executes an off-peak M0 backup (`D:\JesFi-Backups\...`), and verifies via `bsondump` + isolated local `mongorestore --dryRun` rehearsal.
3. Owner approves Step 2 live read-only execution (`audit-catalog-search-readiness.js --allow-read-only-connect --use-audit-env --confirm-cluster=cluster0 --confirm-db=test --confirm-collection=products`) and reviews real counts, malformed SKUs, `Shopping Slip` heuristic candidates (`reviewRequiredCandidates`), and brand/taxonomy gaps.
4. **Phase 3.2 (Only after Steps 1–3 review):** Apply conservative Render resource bounds (`2` concurrent / `4` queued) + lightweight telemetry enhancements if needed, execute manually reviewed Shopping Slip backfill (`--reviewed-ids`), run `dry-run` → `pilot` → full resumable `searchMeta` backfill, verify M0 index capacity, and ship updated customer APK before flipping `ADVANCED_SEARCH_V2_ENABLED`.
