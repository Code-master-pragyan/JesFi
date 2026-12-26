# JesFi Product Search Metadata Lifecycle & Synchronization Architecture (Phase 2C.1)

**Status:** Implemented for write-path synchronization (`ADVANCED_SEARCH_V2_ENABLED` remains `false` by default; no live production database writes or historical backfills executed).
**Primary Service:** `backend/src/search/enrichment/productMetadataLifecycleService.js`
**Integrated Routes:** `POST /api/products`, `PATCH /api/products/:id` (`backend/src/routes/products.js`)

---

## 1. Metadata Lifecycle State Model

Lifecycle state is derived dynamically from existing persisted `Product` fields (`catalogSource`, `searchMeta`, `name`, `description`, `category`, `unit`, `brand`, `variants`, `colorVariants`, `isStale`, `taxonomyVersion`, `enrichmentVersion`, `inputFingerprint`, `source`, `isManuallyVerified`). No redundant persisted status column is introduced.

| State | Meaning | Public Advanced Search Trustworthiness | Next Permitted Transitions |
| :--- | :--- | :--- | :--- |
| `MISSING` | `catalogSource !== 'shopping_slip_internal'` and `searchMeta` is absent. | Not classified; relies on live lexical/query channels only. | `-> CURRENT`, `-> UNCLASSIFIED`, `-> AMBIGUOUS`, `-> PROTECTED`, `-> INTERNAL_SKIPPED` |
| `CURRENT` | Valid automatic `searchMeta` matching current `TAXONOMY_VERSION`, `ENRICHMENT_VERSION`, and canonical `inputFingerprint`, with `isStale !== true` and non-`unclassified.unknown` primary node. | Trusted classification & attribute evidence. | `-> STALE` (input/version change or Step-1 invalidation), `-> CURRENT` (re-synced), `-> PROTECTED`, `-> INVALID`, `-> INTERNAL_SKIPPED` |
| `UNCLASSIFIED` | Valid deterministic record where catalog signals do not support a known taxonomy node (`primaryTaxonomyId === 'unclassified.unknown'`). | Valid non-classification; never forces false category guesses. | `-> STALE`, `-> CURRENT` (if descriptive edit clarifies item), `-> PROTECTED` |
| `AMBIGUOUS` | Conflicting high-strength evidence prevented deterministic classification; service abstains rather than guessing. | Never promotes guessed taxonomy; prior `searchMeta` marked `isStale: true` if present. | `-> CURRENT`, `-> UNCLASSIFIED`, `-> PROTECTED` |
| `STALE` | `searchMeta.isStale === true`, OR `inputFingerprint` mismatches current classification fields, OR version mismatches current engine. | **Untrusted** as authoritative taxonomy evidence (excluded by V2 freshness checks). | `-> CURRENT`, `-> UNCLASSIFIED`, `-> AMBIGUOUS` (marks `isStale: true`), `-> PROTECTED` |
| `INVALID` | Malformed `searchMeta`, unknown taxonomy IDs, `primaryTaxonomyId` missing from `taxonomyIds`, or coexisting `unclassified.unknown` with leaf nodes. | **Untrusted**; fails `validateExistingSearchMetaForIdempotency`. | `-> CURRENT` (automatic repair on relevant write/2C.2), `-> PROTECTED` (after manual review) |
| `PROTECTED` | `isManuallyVerified === true` OR `source` in `['manual_review', 'merchant_provided', 'ai_assisted']` (or any non-automatic source). | Authoritative while fresh; untrusted if marked `isStale: true` after catalog edits. | `-> STALE` (classification edit sets `isStale: true` while **preserving** all curated fields) |
| `INTERNAL_SKIPPED` | `catalogSource === 'shopping_slip_internal'` (Shopping Slip internal placeholders). | Excluded from all public discovery (`buildPublicCatalogVisibilityFilter`). | Terminal for catalog search (`INTERNAL_SKIPPED`) |

### Dimensions Kept Strictly Orthogonal

1. **Classification Outcome:** `CLASSIFIED`, `MULTI_CATEGORY`, `UNCLASSIFIED`, `AMBIGUOUS`, `SKIPPED_INTERNAL`.
2. **Metadata Validity:** Structural & taxonomy-membership validity via `validateExistingSearchMetaForIdempotency`.
3. **Metadata Freshness:** Derived via `isSearchMetadataStale` (`isStale === true` OR fingerprint/version drift).
4. **Metadata Ownership / Provenance:** `deterministic_enrichment` vs protected (`manual_review`, `merchant_provided`, `ai_assisted`, unknown sources).
5. **Manual Verification:** `searchMeta.isManuallyVerified === true`.

---

## 2. Classification-Relevant Inputs vs. Operational Ignored Fields

Synchronization computes fingerprints strictly over canonical classification inputs via `buildEnrichmentFingerprint`:

- **Classification-Relevant (triggers fingerprint check / sync):**
  - `name`
  - `description`
  - `category`
  - `unit`
  - `brand` (if present)
  - `variants[].label` (label identity only; ignoring variant `price` / `stock`)
  - `colorVariants[].colorName` (color identity only; ignoring color `price` / `stock`)
  - Active `TAXONOMY_VERSION` and `ENRICHMENT_VERSION`

- **Operational Fields Excluded From Classification Triggers (0 enrichment calls):**
  - `stock`, `variants[].stock`, `colorVariants[].stock`
  - `retailPrice`, `wholesalePrice`, `price`, `costPrice`, `variants[].price`, `colorVariants[].price`
  - `soldCount`, `rating`, `ratingCount`
  - `image`, `images`, `colorVariants[].images`
  - `isAvailable`, `openBoxDelivery`, `isReturnable`, `updatedAt`

Mixed edits (e.g., updating both `variants[0].label` and `variants[0].price`) compare pre-edit and post-edit fingerprints and trigger sync exclusively when the fingerprint changes (or existing metadata is missing/invalid/stale).

---

## 3. Two-Step Race & Crash Safety on Product Writes

### `POST /api/products` (0 Extra DB Round Trips)
1. Validate shop ownership, pricing, variants, images, and strip protected payload fields (`searchMeta`, `catalogSource`, nested/dotted keys, `$set`/`$unset`/`$rename` operators).
2. Force `catalogSource: 'merchant_catalog'`.
3. Execute `prepareProductCreationMetadata(productData)` synchronously in-process (~0.1–0.5 ms).
4. Any unexpected enrichment exception is logged without PII/secrets/wholesale fields and absorbed cleanly so valid product creation never fails.

### `PATCH /api/products/:id` (Atomic Stale Invalidation + CAS Sync)
1. Validate merchant ownership, pricing, variants, and strip protected fields.
2. Run `prepareProductUpdateLifecycle({ existingProduct, updatePayload })`:
   - If only operational fields (stock/price/image/availability) changed -> **`NO_OP_UNRELATED_EDIT`**, `requiresPostSync = false`, zero enrichment CPU/DB overhead.
   - If fingerprint unchanged and metadata valid & fresh -> **`NO_OP_FINGERPRINT_UNCHANGED`**.
   - If existing metadata is `PROTECTED` (`isManuallyVerified: true` or curated `source`): **never overwrite**; atomically merge `'searchMeta.isStale': true` and `staleReason` into `operationalPatch` and skip Step 2.
   - If automatic metadata already existed: **Step 1 atomically merges `'searchMeta.isStale': true`** into `operationalPatch` executed inside `Product.findByIdAndUpdate`. If Step 2 fails, crashes, or is overtaken by another request, stale prior taxonomy can never masquerade as fresh!
3. After `findByIdAndUpdate` succeeds (`requiresPostSync === true`), execute `executePostUpdateMetadataSync`:
   - Generates new `searchMeta` from the persisted `updated` snapshot.
   - Executes `Product.updateOne(casFilter, { $set: { searchMeta: cleanMeta } })` conditioned on:
     - `_id === updated._id`
     - `catalogSource !== 'shopping_slip_internal'`
     - Exact equality of `name`, `category`, `description`, `unit`, `brand`, `variants.length`, `variants.i.label`, `colorVariants.length`, `colorVariants.i.colorName`
     - `searchMeta.isManuallyVerified !== true` and `searchMeta.source` not in protected sources
   - **Never conditions CAS on `stock`, `price`, `retailPrice`, `soldCount`, `rating`, or `isAvailable`**, so concurrent order stock deductions or merchant price updates proceed cleanly without losing either operational writes or metadata synchronization!

---

## 4. Product Write-Path Audit Summary

| Path | File & Location | Roles | Classification Sync Behavior |
| :--- | :--- | :--- | :--- |
| `POST /api/products` | `backend/src/routes/products.js` | `super_admin`, `shop_manager` | **Synced in-process** pre-`Product.create` (0 extra DB trips) |
| `PATCH /api/products/:id` | `backend/src/routes/products.js` | `super_admin`, `shop_manager` | **Conditional Two-Step Sync** (skips stock/price/image edits) |
| `DELETE /api/products/:id` | `backend/src/routes/products.js` | `super_admin`, `shop_manager` | Untouched (concurrent CAS cleanly matches 0 docs) |
| `POST /api/slips/:id/accept`, `/confirm` | `backend/src/routes/slips.js` | `customer`, `super_admin`, `shop_manager` | **Excluded** (`shopping_slip_internal` -> `INTERNAL_SKIPPED`) |
| Order stock deduction / restore (`UPI`, `COD`, cancel, expiry) | `orders.js`, `shopkeeper.js`, `checkoutExpiryService.js` | Automated / `customer` / managers | Untouched (`$inc: { stock }`) |
| Order completion stats & rating | `orders.js` (`soldCount`, `rating`) | Delivery / `customer` | Untouched (`bulkWrite` / `$set` rating) |
| Dev/Maintenance scripts | `seed.js`, `enrich-product-search-metadata.js`, `audit-shopping-slip-products.js` | Local / Maintenance | Untouched (no live backfill enabled) |

---

## 5. Failure & Observability Policy

- Operational catalog availability strictly outranks metadata freshness: enrichment exceptions on `POST` or `PATCH` are caught, boundedly logged, and **never fail valid product writes** (`searchMeta.isStale: true` protects read correctness on `PATCH`).
- Lifecycle structured logs never include `req.body`, customer/merchant PII, credentials, database URIs, or wholesale/cost pricing.

---

## 6. Section 19 — Phase 2C.2 Durable Maintenance Runner Handoff

Live historical backfill **must remain disabled** until Phase 2C.2 implements a database-backed durable job & rollback journal (`ProductEnrichmentJournal` collection — **not created in 2C.1**):

1. **Journal Collection Schema (Proposed for 2C.2):**
   - `EnrichmentJobRun`: `{ runId, mode: 'backfill'|'repair'|'rollback', targetEnvHash, taxonomyVersion, enrichmentVersion, status: 'running'|'paused'|'completed'|'aborted'|'rolled_back', lastCursorId, processedCount, updatedCount, skippedCount, conflictCount, errorCount, startedAt, updatedAt, completedAt }`
   - `EnrichmentJournalEntry`: `{ runId, productId, priorSearchMeta (deep snapshot or null), appliedSearchMeta, priorFingerprint, action: 'CREATE'|'UPDATE'|'SKIP', status: 'applied'|'rolled_back', createdAt }`
2. **Safety Controls Required Before Running Production Backfill:**
   - **Durable Crash Recovery:** Write `EnrichmentJournalEntry` *before* or *atomically paired with* each bounded CAS `Product.updateOne` batch; resume from `lastCursorId` strictly ordered by `_id`.
   - **Conditional Rollback (`mode: 'rollback'`):** Revert only docs where current `searchMeta.inputFingerprint` and `enrichedAt` still match `appliedSearchMeta` (never clobbering post-backfill manual verifications or newer merchant edits).
   - **Explicit Database Confirmation:** Require explicit non-dry-run flags (`--confirm-write --confirm-target=<dbName>`) matching active Mongoose connection DB name.
   - **Bounded Batches & Protected Provenance Guard:** Hard batch cap (e.g., `<= 100` docs/batch), rate pacing, `shopping_slip_internal` exclusion, manual review queue export for `AMBIGUOUS` and `STALE + PROTECTED` products, and journal TTL retention (`90 days` post-completion).

---

## 7. Phase 2C.4 Recall Remediation Roadmap (Read-Only Analysis)

Evaluation of the untouched 58-query benchmark (`Legacy Recall@20: 0.9019` vs `Advanced V2 Recall@20: 0.8301`) identified three distinct categories of gaps for future tuning — **zero benchmark labels or active ranking rules were modified in 2C.1**:
1. **Intentional Hard Exclusions (Preserve):** Brand mismatches (`Q07 Maggi` vs `YiPPee`, `Q09 Usha fan` vs other brands), ingredient exclusions (`Q55 milk` vs `Body Milk Lotion`), clinical abstention (`Q21 Pharmacy` vs `Dolo 650`).
2. **True Phase 2C.4 Taxonomy/Alias/Query Fixes:** Plural produce rules (`Vegetables` -> `Carrots`), 6-char typo distance (`biskut` -> `biscuits`), broader household/beverage branch recall (`Personal Care` Top-20 cap, `Maaza`/`Frooti` under soft drinks/juices), and compound Hinglish queries (`aloo pyaz`).
3. **Policy Alignment Review:** `Q51 "milk without added sugar"` strict affirmative-claim handling vs legacy permissive plain milk expectation.
