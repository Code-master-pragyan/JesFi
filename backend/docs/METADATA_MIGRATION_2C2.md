# JesFi Durable Enrichment Migration, Write-Ahead Recovery & Conditional Rollback (Phase 2C.2)

**Status:** Offline-verified durable migration & rollback infrastructure. **Actual live database execution remains disabled in Phase 2C.2** (`ADVANCED_SEARCH_V2_ENABLED` remains `false` by default; zero Atlas connections, zero collections/indexes auto-created).

---

## 1. Phase 2C.1 Verification Gate & Real Mongoose Casting Findings

Verified offline directly against real Mongoose `Product.schema` (without connecting to MongoDB):
1. **Stale Fields on `searchMetaSchema` (`Product.js`):** `searchMeta.isStale` (`Boolean`, `default: undefined`) and `searchMeta.staleReason` (`String`, `trim: true`, `maxlength: 160`) exist in `Product.js` (`strict: true`). Real `Product.updateOne(..., { 'searchMeta.isStale': true, 'searchMeta.staleReason': ... })` casting retains both fields intact.
2. **Real Mongoose `updateOne` Cross-Field Validation Finding:** Executing `Product.updateOne({ _id }, { $set: { searchMeta: { taxonomyIds: ['grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.butter', ... } } }, { runValidators: true }).validate()` **succeeds without throwing**, because inside update validators Mongoose binds `this` to the `Query` rather than the nested subdocument (`this.taxonomyIds` / `this.taxonomyVersion` are `undefined`). Therefore, server-side `validateGeneratedSearchMetaForPersistence` + `Product.schema.path('searchMeta').cast(...).validateSync()` in `productMetadataLifecycleService.js` and `enrichmentMigrationService.js` enforce cross-field taxonomy invariants, allowed key whitelists, and confidence/provenance bounds *prior* to persistence.
3. **CAS & Ambiguous Revision Completeness:** `buildSnapshotCasFilter` in `productMetadataLifecycleService.js` now guards `searchMeta.updatedAt` and `searchMeta.inputFingerprint` alongside all classification inputs (`variants.length`, `variants.i.label`, `colorVariants.length`, `colorVariants.i.colorName`) when marking an ambiguous or downgraded item stale; `PLAN_ACTIONS.REVIEW_REQUIRED` returns `REVIEW_REQUIRED_STALE` explicitly.
4. **Fingerprint & Truncation:** `buildEnrichmentFingerprint` hashes normalized classification-relevant inputs (`name`, `description`, `category`, `unit`, `brand`, sorted `variantLabels`, sorted `colorNames`, `truncatedFields`, versions), matching the exact slice consumed by `classifyProduct`. Operational fields (`stock`, `retailPrice`, `wholesalePrice`, `price`, `costPrice`, `soldCount`, `rating`, `images`, `isAvailable`) remain completely excluded.

---

## 2. Durable Run & Journal Models (`enrichmentMigrationModels.js`)

- **`autoCreate: false, autoIndex: false`** on both `enrichmentJobRunSchema` and `enrichmentJournalEntrySchema`. Neither model is imported at normal Express startup, preventing accidental collection or index creation.
- **Zero Sensitive Operational Fields:** Schema `strict: 'throw'` rejects `wholesalePrice`, `costPrice`, `retailPrice`, customer IDs, payment fields, or raw URIs.
- **Recommended Production Indexes (Future Phase 3 Manual Creation Only):**
  - `enrichment_job_runs`: `{ runId: 1 }` (`unique: true`), `{ status: 1, updatedAt: -1 }`.
  - `enrichment_journal_entries`: `{ runId: 1, productId: 1 }` (`unique: true`), `{ operationId: 1 }` (`unique: true`), `{ runId: 1, status: 1, _id: 1 }`.
  - **Zero TTL Indexes:** Recovery journals must never self-expire automatically.

---

## 3. Write-Ahead Journal Protocol & Crash Recovery Matrix

Every enrichment write follows strict Write-Ahead ordering:
`Create EnrichmentJobRun (PLANNED -> RUNNING)` -> `Persist EnrichmentJournalEntry (PREPARED_WRITE)` -> `CAS Product.updateOne` -> `Update Journal (APPLIED | CONFLICT_SKIPPED | FAILED)` -> `Advance lastCommittedProductId Checkpoint (end of batch)`.

| Crash Point | Persistent State Left Behind | Reconciliation on `RESUME` | Guaranteed Semantics |
| :--- | :--- | :--- | :--- |
| **Crash A** (Before journal persisted) | Product untouched; no journal entry. | `lastCommittedProductId` did not advance past this batch; cursor re-scans product cleanly. | At-most-once mutation per CAS revision; zero orphaned journals. |
| **Crash B** (`PREPARED_WRITE` persisted, before `Product.updateOne`) | Journal entry in `PREPARED_WRITE`; Product retains old metadata/fingerprint. | Reconciler fetches live Product, detects mutation did **not** apply (`inputFingerprint` & `updatedAt` still match pre-state), runs single CAS write, promotes journal to `APPLIED` (or `CONFLICT_SKIPPED` if edited concurrently). | Safe idempotent completion without blind overwrite. |
| **Crash C** (After `Product.updateOne` succeeded, before journal updated to `APPLIED`) | Journal entry in `PREPARED_WRITE`; Product holds `proposedSearchMeta` with exact `expectedUpdatedAt` & `inputFingerprint`. | Reconciler inspects live Product, matches exact `expectedUpdatedAt` + `inputFingerprint` + `primaryTaxonomyId`, promotes journal `PREPARED_WRITE -> APPLIED` with **0 duplicate writes**. | Exact outcome verification via deterministic `operationId` & `expectedUpdatedAt`. |
| **Crash D** (After journal `APPLIED`, before batch checkpoint `lastCommittedProductId` advances) | Journal entry in `APPLIED`; `lastCommittedProductId` points to previous batch. | `reconciledIds` includes existing `APPLIED` entries; cursor re-scans prior batch items, skips re-mutating `APPLIED` docs, and advances checkpoint cleanly. | Idempotent re-scan; no duplicate CAS writes. |
| **Crash E** (During `ROLLBACK` after `PREPARED_ROLLBACK`) | Rollback entry in `PREPARED_ROLLBACK`; Product either still holds `proposedSearchMeta` or already restored `previousSearchMeta`. | If already restored (`hadPreviousMeta` & `previousUpdatedAt` match, or `!searchMeta` when `!hadPreviousMeta`), promotes `ROLLED_BACK` without re-writing; otherwise executes conditional rollback CAS. | Non-destructive, partial-safe, idempotent rollback. |

*Note on Consistency Semantics:* Single-document MongoDB CAS updates + Write-Ahead journaling provide **idempotent at-least-once reconciliation with optimistic concurrency control** — we intentionally do **not** claim multi-collection ACID transactions unless multi-document sessions on a verified replica set are explicitly introduced and justified later.

---

## 4. Target Safety, Lease Protection, Retention & Manual Review

- **Execution Modes (`DRY_RUN` default):** `DRY_RUN` & `VERIFY` perform 0 writes. `APPLY`, `RESUME`, and `ROLLBACK` execute **only** via explicit offline adapter (`adapter.__isOfflineTestAdapter === true`) in Phase 2C.2; any live/production DB target or URI without an authorized offline test adapter throws `LIVE_WRITE_DISABLED` / `PRODUCTION_TARGET_BLOCKED`.
- **Single-Executor Lease:** `findActiveRunConflict` prevents concurrent `RUNNING` / `ROLLING_BACK` runs while another lease is unexpired (`leaseExpiresAt`), preventing simultaneous migration & rollback races cleanly without Redis/distributed locks.
- **High-Water Mark (`highWaterMarkProductId`):** Captured at run start (`_id <= highWaterMarkProductId`) so products newly created during migration (which already receive synchronous `searchMeta` from Phase 2C.1 `POST /api/products`) are not scanned mid-stream.
- **Journal Retention & Recovery Policy (Section 18):** Retain `EnrichmentJobRun` and `EnrichmentJournalEntry` records for a minimum of **90 days** (or 2 minor taxonomy releases) post-completion before offline JSON archival; never auto-delete incomplete, partial, failed, or conflicted journals; require verified database snapshot/backup before any future live Phase 3 backfill (Atlas backup tier must be verified in Phase 3 read-only audit — zero assumptions about cluster tier).

---

## 5. Section 23 — Phase 3 Read-Only Atlas Verification Checklist

Do **NOT** execute in Phase 2C.2. Before enabling live Phase 3 backfill or Atlas Search:
1. Verify existing MongoDB Atlas cluster tier (M0 / Flex / Dedicated) and replica set topology.
2. Verify live MongoDB server version & Atlas Search (`$search`) / Vector Search availability.
3. Inspect live collection stats & existing indexes on `products`, `shops`, `towns`, `orders`, `shoppingslips`.
4. Count live `Product` documents (total, `merchant_catalog`, `shopping_slip_internal`, unmarked legacy, `isManuallyVerified`).
5. Measure live dry-run `searchMeta` coverage, ambiguous review count, and historical slip `REVIEW_REQUIRED` count.
6. Confirm available Atlas storage headroom against estimated journal storage (`~0.7–1.2 KB` serialized entry + WiredTiger/index overhead) + Atlas backup snapshot retention.
7. Confirm maintenance script execution environment (memory/CPU headroom outside critical Render HTTP workers) before any live run.

---

## 6. Section 29 — Recommended Phase 2C.3 Matched-Variant API & Customer UI Architecture

For Phase 2C.3 (`GET /api/products` & customer mobile discovery UX):
- Compute optional, backward-compatible matched-variant hints **strictly on qualified results inside `sanitizeProduct`** (e.g., additive nullable `searchMatchMeta: { matchedVariantIndex, matchedVariantLabel, matchedPrice }` when a query specifies quantity/unit/price constraints like `"milk 1L under 80"`).
- Existing mobile clients reading `price`, `variants`, and `colorVariants` continue functioning identically without breaking changes; updated mobile UI can pre-highlight/pre-select `matchedVariantIndex` and display truthful shop availability (`shop.isAcceptingOrders`) and honest empty-state / spelled-suggestion feedback cleanly.
