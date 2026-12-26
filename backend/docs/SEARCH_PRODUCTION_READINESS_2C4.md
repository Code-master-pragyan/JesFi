# JesFi Advanced Search — Production Readiness, Observability & Phase 3.1 Verification Guide (Phase 2C.4)

## 1. Current Default & Production Safety Invariant
- `ADVANCED_SEARCH_V2_ENABLED` **remains `'false'` (disabled by default)**.
- Production traffic on Render continues to run the backward-compatible legacy search path until every prerequisite below is verified and explicitly switched in Render environment config.
- Zero MongoDB Atlas index mutations, zero real catalog backfills, zero mobile/payment/order/cart business-rule disruptions are introduced by this codebase release.

---

## 2. Privacy-Safe Search Quality Analytics Design (Section 16)

To evaluate and tune live customer search quality **without storing raw search text or PII**, follow this minimal privacy-first telemetry architecture:

### Core Funnel Metrics (Aggregated Only)
1. **Search-to-Result Click-Through Rate (`CTR`):** `productDetailOpensFromSearch / completedNonEmptySearches` (segmented by coarse `intentType` bucket such as `category_discovery`, `brand_search`, `constrained_product_search`, `lexical_fallback`).
2. **Search-to-Cart Add Rate (`ATC`):** `searchResultCartAdds / completedNonEmptySearches`.
3. **Search-to-Order Conversion:** `ordersContainingSearchAttributedLineItem / searchSessionsWithResults` (attributed via transient UI session flag on client, NOT stored against raw query text).
4. **Query Refinement & Zero-Result Rate:**
   - `emptyResultCount / totalRequests` from `searchTelemetryService.js`.
   - Client-side consecutive-search refinement counter (increments coarse bucket `refinementsWithin15s`, zero text captured).
5. **Search Abandonment:** Sessions exiting `SearchScreen` without tapping any product card or Shop (`abandonedSearchSessions / completedSearchSessions`).

### Privacy & Retention Boundaries
- **Strictly Prohibited Fields:** Never log, persist, or export `req.query.search`, `req.query.q`, customer user IDs, phone numbers, email addresses, IP addresses, raw GPS `lat`/`lng` coordinates, or internal `wholesalePrice`/`costPrice`/`productMargin`.
- **In-Memory Runtime Telemetry:** `backend/src/search/retrieval/searchTelemetryService.js` maintains fixed-size atomic counters and fixed histogram buckets (`[10, 25, 50, 100, 250, 500, 1000, 2500, 5000, >5000] ms`), exposed only via `GET /api/products/search-telemetry` restricted to `auth + allow('super_admin')`.
- **Retention & Opt-Out:** Aggregate counters reset cleanly per process lifecycle; any future persistent daily rollups MUST aggregate at **day × coarse_intent × surface** granularity only with >= 30-day automatic TTL and customer analytics opt-out toggle respected cleanly on client.

---

## 3. Concurrency & Admission Scope Note (Sections 10–12)
- `backend/src/search/retrieval/searchAdmissionController.js` bounds per-process CPU/cursor load (`search` pool: `MAX_CONCURRENT_EXPENSIVE_SEARCHES=6`, `MAX_EXPENSIVE_QUEUE_LENGTH=12`, `QUEUE_WAIT_TIMEOUT_MS=350`; separate `suggestions` pool: `12/16/250ms`) and returns HTTP `503` with `code: 'SEARCH_TEMPORARILY_BUSY'` and `Retry-After: 2`.
- All stages inside `executeAdvancedProductSearch()` and `executeAdvancedSuggestions()` share ONE `createRequestDeadline()` end-to-end budget (`4500ms` search / `2000ms` suggestions), throwing HTTP `503` with `code: 'SEARCH_RESOURCE_BUDGET_EXCEEDED'` if exceeded.
- **Architectural Boundary:** This protects a **single Node.js process** (such as Render's single web service instance). It is **not** a distributed global limiter across horizontally scaled dynos/pods.

---

## 4. Retained Pre-Activation Production Blockers (Phase 2C.2 & 2C.3 Audit)

Activation of `ADVANCED_SEARCH_V2_ENABLED=true` MUST wait until all retained blockers are closed:
1. **Unclassified Historical Shopping Slip Records (`catalogSource` backfill):**
   - Historical unmarked `Shopping Slip Order` placeholder `Product` documents (before Phase 2A.2A provenance tagging) remain publicly visible in catalog safety probes until the historical audit review + targeted CAS backfill executes cleanly under manual review (`REVIEW_REQUIRED` records NEVER auto-overwritten).
2. **Legacy APK Client Capability Safety (`X-JesFi-Search-Contract: 2c3`):**
   - Older installed Android Play Store builds lacking `X-JesFi-Search-Contract: 2c3` (or sending any unsupported version) read `product.price` and `variants[0]` without understanding `searchMatchMeta`.
   - `shouldUseAdvancedSearchForRequest(req)` enforces **strict safe-by-default routing**: even when `ADVANCED_SEARCH_V2_ENABLED=true`, requests without `X-JesFi-Search-Contract: 2c3` (or with unsupported values) automatically route to **legacy search** rather than emitting `searchMatchMeta`-less advanced variant matches.
3. **Catalog Search Metadata Backfill & Render Process Lifecycle:**
   - Resumable enrichment backfill via Phase 2C.2 journal service must run AFTER read-only Atlas verification and backup snapshot verification, preserving manual/merchant/AI protected metadata.
   - Note that toggling environment variables on Render restarts the backend Node process cleanly.

---

## 5. Phase 3.1 Manual & Read-Only MongoDB Atlas Verification Checklist (Section 22)

Perform these steps **in read-only mode** BEFORE writing any Atlas Search index or running any backfill:

### Step A — MongoDB Atlas Dashboard Visual Check
1. Open MongoDB Atlas -> Project -> **Cluster Overview**:
   - Record exact Cluster Tier (`M0 Shared`, `M2`, `M5`, or `M10+`), MongoDB Major Version (e.g. `7.0` / `8.0`), Cloud Provider & Region (compare latency to Render service region).
   - Verify whether **Atlas Search** (`$search`) and **Atlas Vector Search** (`$vectorSearch`) tabs/capabilities are available and how many search indexes the cluster tier permits (M0 allows strictly limited search indexes).
2. Check **Collections -> Indexes** on `products`, `shops`, `towns`, and existing index storage size vs M0/tier RAM/disk quota.
3. Check **Backup / Snapshot Policy** (verify on-demand or scheduled snapshot exists before any Phase 3 backfill).

### Step B — Safe Read-Only CLI / Compass Shell Checks
Run read-only counts/inspects only (`explain("executionStats")` or `getIndexes()`, ZERO writes, ZERO `createIndex`):
- Inspect existing indexes on `products`: `db.products.getIndexes()` (verify single-field/compound indexes on `shop`, `town`, `isAvailable`, `stock`, `catalogSource`).
- Count total catalog volume & provenance breakdown:
  - Total products, active eligible public products (`isAvailable: true, stock: { $gt: 0 }`), internal tagged vs untagged `catalogSource`, products with missing vs fresh `searchMeta`, products with `variants` / `colorVariants`.
- Check average product document byte size (`Object.bsonsize(doc)`) against `200`-doc batch memory footprint.

---

## 6. Reversible 8-Step Production Rollout & Rollback Plan (Section 23)

1. **Step 1 — Keep Defaults Safe & Ship Compatible Client First:** Keep `ADVANCED_SEARCH_V2_ENABLED=false`. Release updated customer app sending `X-JesFi-Search-Contract: 2c3` header on search & suggestion requests.
2. **Step 2 — Complete Phase 3.1 Read-Only Atlas Audit:** Verify cluster tier, RAM headroom, index limits, and capture pre-migration backup snapshot.
3. **Step 3 — Historical Shopping Slip Audit & Reviewed Backfill:** Run `audit-shopping-slip-products.js` in `--dry-run` first; manually review `REVIEW_REQUIRED` records; apply conditional idempotent writes only for confirmed IDs.
4. **Step 4 — Dry-Run -> Pilot -> Full Deterministic `searchMeta` Backfill:** Run Phase 2C.2 durable enrichment maintenance planner in dry-run, execute small pilot batch, inspect logs & protected metadata preservation, then run full resumable backfill.
5. **Step 5 — Staging / Non-Production Smoke Verification:** Flip `ADVANCED_SEARCH_V2_ENABLED=true` in staging; verify `10.A–10.H`, `6A–6E`, legacy fallback for clients without `2c3` header, `GET /api/products/search-telemetry` (super-admin only), cart variants, and `503` recovery.
6. **Step 6 — Staged Production Activation:** In Render production env, set `ADVANCED_SEARCH_V2_ENABLED=true` (older clients automatically continue running legacy search until updated).
7. **Step 7 — Live Post-Activation Monitoring Window (First 24h):** Monitor Render CPU/heap, MongoDB query latency & open cursors, and super-admin `/api/products/search-telemetry` counters (`budgetExceededCount`, `busyRejectedCount`, `staleMetaIgnoredTotal`, `parentEligibilityDroppedTotal`, `approxP95Ms`, `contract2c3` vs `legacyCompat`).
8. **Step 8 — Instant Zero-Code Rollback Procedure:** If latency, `503` rate, heap pressure, or search relevance degrades unexpectedly:
   - Immediately set `ADVANCED_SEARCH_V2_ENABLED=false` in Render environment variables and restart service (< 2 minutes recovery).
   - No database schema revert needed (`searchMeta` is purely additive & optional on `Product`; conditional non-destructive backfill journal remains intact for inspection/rollback if desired).
