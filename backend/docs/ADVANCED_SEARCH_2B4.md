# JesFi Advanced Search V2 (Phase 2B.4) — Architecture, Price Display & Atlas Readiness

## 1. Reversible Feature Flag (`ADVANCED_SEARCH_V2_ENABLED`)
- Evaluated strictly in [`backend/src/search/retrieval/searchConfig.js`](../src/search/retrieval/searchConfig.js) via `process.env.ADVANCED_SEARCH_V2_ENABLED === 'true'`.
- Missing, empty, `'false'`, `'1'`, `'yes'`, or malformed values resolve to **`false`**.
- Customer query params and HTTP headers can NEVER enable or bypass the flag.
- **Render Propagation / Rollback:** Setting or reverting `ADVANCED_SEARCH_V2_ENABLED` requires a Render process restart / configuration apply. Reverting to `'false'` restores legacy v1 behavior with zero code edits.
- **Failure Policy:**
  - `SearchBudgetExceededError` -> HTTP `503` (`SEARCH_RESOURCE_BUDGET_EXCEEDED`), refusing incomplete/approximate `total`.
  - Runtime exception on **hard-constrained** query -> HTTP `500` (never falls back to unconstrained legacy search).
  - Runtime exception on **unconstrained** query -> safe fallback to legacy v1 search.

---

## 2. Customer Price-Display Compatibility Risk (Section 12)
Observed directly in mobile client components:
- [`mobile-app/src/features/home/components/CompactProductCard.tsx`](../../mobile-app/src/features/home/components/CompactProductCard.tsx#L231-L286) displays base `product.unit` and base `product.price` (`₹{product.price}`) on cards.
- [`mobile-app/src/features/product/ProductDetailScreen.tsx`](../../mobile-app/src/features/product/ProductDetailScreen.tsx#L155-L182) defaults to `selectedColorIdx = 0` and `selectedVariantIdx = 0`.
- `sanitizeProduct()` preserves canonical `price`, `retailPrice`, `unit`, `variants`, and `colorVariants` untouched.
- **Rollout Prerequisite:** If a product qualifies via a secondary variant (e.g., `"milk 1L under 80"` matches variant `"1L"` at ₹74 while card shows base `500ml` at ₹35 or vice versa), keeping `ADVANCED_SEARCH_V2_ENABLED=false` protects card-price expectation until an additive API field (`matchedOption` display hint) + coordinated customer-app update is shipped in a future approved phase.

---

## 3. Existing MongoDB Atlas Search Readiness (Section 25 — ZERO Indexes Created Yet)
Reuses the **existing** MongoDB Atlas cluster (`MONGODB_URI`). Do NOT create a separate cluster, Redis, or Elasticsearch.

### Future Atlas Search (`$search`) Index Mapping (Candidate Generation Port)
Swapping `retrievalPlanner.js` candidate cursor scan for an Atlas `$search` aggregation stage preserves `queryUnderstandingService`, `metadataResolver`, `variantConstraintEvaluator`, `eligibilityAndConstraintEvaluator`, `relevanceRanker`, and `sanitizeProduct` unchanged.

Required future fields for Atlas Search index definition (subject to Atlas M0/Shared index count verification):
- `name`, `description`, `unit`, `brand` (`string` / `autocomplete`)
- `searchMeta.primaryTaxonomyId`, `searchMeta.taxonomyIds`, `searchMeta.brand`, `searchMeta.productLine`, `searchMeta.productType`, `searchMeta.aliases`, `searchMeta.attributes.key`, `searchMeta.attributes.value`, `searchMeta.isStale` (`token` / `string` / `boolean`)
- `catalogSource` (`token` — pre-filter excluding `shopping_slip_internal`)
- `town` (`objectId`), `shop` (`objectId`), `isAvailable` (`boolean`), `stock` (`number`)

---

## 4. Recommended Phase 2C Synchronization & Enrichment Plan (Proposal Only — Do NOT Execute)
1. Complete manual provenance review & durable audit/backfill for `DEFECT-01-LEGACY`.
2. Deploy durable persistent rollback WAL collection before enabling offline chunked enrichment batch jobs.
3. Attach Mongoose `pre('save')` / catalog-sync invalidation hooks on merchant product edits (`name`, `description`, `unit`, `brand`, `variants`, `colorVariants`) marking `searchMeta.isStale = true` immediately until re-enrichment completes.
4. Coordinate additive `matchedOption` UI display before toggling `ADVANCED_SEARCH_V2_ENABLED=true`.
