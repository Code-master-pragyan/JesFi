# JesFi Matched-Variant Search API, Customer Search Experience & Backward Compatibility (Phase 2C.3)

**Status:** Implemented across backend search serialization and customer mobile UI (`ADVANCED_SEARCH_V2_ENABLED` remains `false` by default; no live production activation or mobile app build).

---

## 1. Backward-Compatible `searchMatchMeta` Contract

Emitted optionally on qualified products **only** by `executeAdvancedProductSearch()` when `ADVANCED_SEARCH_V2_ENABLED === 'true'` and **re-verified in Stage 2 against the freshly hydrated document** via `evaluateVariantConstraints` + `buildSearchMatchMeta`:

```ts
export interface SearchMatchMeta {
  matchedSelectionType: 'base' | 'variant' | 'color' | 'color_variant';
  matchedVariantIndex?: number | null;
  matchedVariantId?: string | null;
  matchedVariantLabel?: string | null;
  matchedColorVariantIndex?: number | null;
  matchedColorVariantId?: string | null;
  matchedColorName?: string | null;
  matchedPrice: number;
  matchedOriginalPrice?: number | null;
  matchedUnit?: string;
  matchedQuantity?: { value: number; unit: 'ml' | 'g' | 'count' } | null;
  constraintMatched?: boolean;
}
```

- Never persisted on MongoDB `Product` documents.
- Never replaces `product.price`, `product.variants`, or `product.colorVariants`.
- Never fabricates variant/color IDs or exposes `wholesalePrice`, `costPrice`, `productMargin`, internal `searchMeta`, confidence, or fingerprints.

---

## 2. Stage 2 Final Hydration Revalidation

Between Stage 1 candidate scan and Stage 2 page hydration:
- `advancedSearchService.js` re-runs `evaluateVariantConstraints(enriched, frame)` on each hydrated product.
- **Reordered variants:** Resolves the fresh current index, label, and optional `_id`.
- **Deleted / OOS / Price-increased variant violating constraints:** Selects another qualifying variant if one exists, or omits the product cleanly from `data` without N+1 retry queries (`pagination.total` reflects Stage 1 candidate count).

---

## 3. Customer Mobile Integration

- **`src/utils/matchedSearchSelection.ts`:** Validates `searchMatchMeta` strictly against live product variant pools, resolves card display & cart action payloads, initializes `ProductDetailScreen` safely, detects mid-navigation unavailability without silently adding wrong quantities, and defines canonical `productId::colorName::variantLabel` keys.
- **`src/services/productDiscoveryService.ts` & `api.js`:** Exposes `error.status` and `error.code`, isolates caches across query, price/quantity query string, town, shop, sort, page, and home (`q0` vs `q1`), and never caches errors or cancellations.
- **`CompactProductCard.tsx`, `SearchScreen.tsx`, `ProductDetailScreen.tsx`, `App.js`:** Unified `buildCartQuantitiesMap(cart)` across Home/Categories/Search/Storefront; distinct HTTP `503 SEARCH_RESOURCE_BUDGET_EXCEEDED` vs network error vs pagination retry vs editable zero-results states; preserves manual selections on background refresh.
