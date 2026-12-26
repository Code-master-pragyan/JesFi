# JesFi Query Understanding & Phase 2B.4 Architecture Reference (`2026-12.1`)

## 1. Status & Boundaries (Phase 2B.3)

- **Modules Implemented (`backend/src/search/query/`):**
  - `queryNormalizer.js` — NFKC normalization, bounded input (`<= 120` chars, `<= 16` tokens), operator/control-char/pure-punctuation rejection, INR & comparator/hyphen preservation, multilingual Devanagari (`\u0900-\u097F`) & Bengali-Assamese (`\u0980-\u09FF`) script retention.
  - `priceConstraintParser.js` — Upper, lower, and closed/open range INR bounds stored as both decimal rupees (`min`/`max`) and integer paise (`minPaise`/`maxPaise`), strict foreign currency / negative / contradictory / reversed-range / overflow rejection, and immunity against `SPF 50`, `500ml`, `5kg`, `Pack of 6`, and `2 x 500ml`.
  - `quantityConstraintParser.js` — Canonical unit conversion (`g`/`kg` -> `canonicalGrams`, `ml`/`L` -> `canonicalMl`, count multipacks like `2 x 500ml`), mixed-dimension conflict detection, and abstention from guessing standalone numbers (`"2 milk"` -> `ambiguousCountHint: true`, no forced `"2L"`).
  - `attributeConstraintParser.js` — Attribute extraction (`spf`, `sugar_free`, `unsweetened`, `fragrance_free`) and negation handling (`without <term>`, `not <term>`, `no <term>` -> `excludedTerms` / `excludedAttributes`) with medical-claim abstention (`"for diabetic patients"`, `"low sugar"`).
  - `spellingCorrectionService.js` — Bounded Damerau-Levenshtein correction candidate generator over curated brand/product-type terms with `PROTECTED_VALID_VOCAB` preventing false rewrites on `"parts"`, `"infant"`, `"helicopter"`, numbers, units, and regional scripts.
  - `entityIntentResolver.js` — Longest-phrase matching distinguishing curated product lines, explicit brands, leaf product types, parent taxonomy branches (`descendants`), verified Assamese/Hindi/Hinglish aliases, curated occasions/needs, ambiguous terms (`oil`, `coconut oil`, `cream`), medical abstention, and out-of-domain guards.
  - `queryFrameValidator.js` & `queryUnderstandingService.js` — Exports `understandQuery(rawQuery, options)` producing validated `QUERY_VERSION = '2026-12.1'` JSON frames.
- **Activation Gate:** Live endpoints `GET /api/products` and `GET /api/products/suggestions` remain completely untouched in Phase 2B.3.

---

## 2. Canonical Structured IR Semantics

- **Null vs Empty Array Contract:**
  - Scalar/structured optional constraints (`priceConstraint`, `quantityConstraint`, `variantBinding`) MUST be `null` when absent.
  - Collection fields (`recognizedEntities`, `taxonomyTargets`, `expandedTaxonomyTargets`, `excludedTaxonomyTargets`, `brandTargets`, `productLineTargets`, `productTypeTargets`, `lexicalTerms`, `unresolvedTerms`, `requiredAttributes`, `excludedAttributes`, `excludedTerms`, `occasionTargets`, `needTargets`, `correctionCandidates`, `ambiguityCandidates`, `warnings`) MUST be arrays (`[]` when empty).
- **Variant Binding (`variantBinding` — Section 13):**
  - Based on `backend/src/routes/orders.js` (lines 511-536) and `backend/src/models/Product.js`:
    - Retail checkout unit price precedence is `matchedVariant.price` -> `matchedColor.price` -> `(p.retailPrice !== undefined ? p.retailPrice : p.price)`.
    - Product-level `p.isAvailable` and `p.stock`, plus matching variant subdocument `stock`, govern purchasability.
  - Therefore, whenever `priceConstraint` and `quantityConstraint` co-occur (e.g. `"milk 1L under 80"`), `variantBinding.enforceJointWithPrice = true` mandates that future Phase 2B.4 candidate evaluators verify BOTH the requested quantity/size and the price bound against the **same purchasable in-stock variant (or color variant or base SKU)** — never matching size from variant A (`1L` at ₹90) and price from variant B (`500ml` at ₹35).

---

## 3. Section 3D — Durable Rollback Journal Requirement (Phase 2B.2 Carryover)

- Live product enrichment batch writes (`planProductEnrichment` / `executeEnrichmentPlan`) MUST remain **disabled** until a **durable crash-safe rollback journal** is verified:
  1. Every pre-write document snapshot (`_id`, previous `searchMeta`, `updatedAt`) MUST be flushed durably to a persistent collection or append-only WAL file (`fsync`) **before** any `updateOne` CAS operation touches MongoDB.
  2. In-memory rollback arrays are strictly insufficient for Render worker restarts or mid-batch SIGTERM crashes.
  3. Replay/rollback jobs must execute idempotently using conditional filters matching the batch `jobId` + post-write `inputFingerprint`.

---

## 4. Section 19 — Autocomplete & Suggestions Readiness (`GET /api/products/suggestions`)

When integrated in a future stage, prefix/partial queries behave distinctly from full-query submission:
- Partial prefix queries (`"skin"`, `"moist"`, `"niv"`, `"face wa"`):
  - Match curated taxonomy labels, verified aliases, and curated brand names via prefix index lookup (not aggressive full-word edit-distance rewrites on incomplete tokens `< 4` chars).
  - Suggestions MUST continue to respect active `townId`, active `shopId`, `isAvailable: true`, `stock > 0`, and `catalogSource !== 'shopping_slip_internal'` eligibility.
  - Never fabricate SKU/stock claims or clinical therapeutic phrases inside autocomplete text.

---

## 5. Section 20 — Existing MongoDB Atlas Search Readiness

- **Reuse Existing Cluster Only:** JesFi already runs on MongoDB Atlas (and Express on Render). Do **NOT** create a separate database, cluster, Redis, or Elasticsearch deployment.
- **No Indexes Created Yet:** Zero Atlas Search / vector indexes are created in Phase 2B.3.
- **Manual Owner Verification Checklist Required Before Phase 2B.4 Atlas Search Setup:**
  1. Confirm cluster tier (`M0 Free`, `M2/M5 Shared`, or `M10+ Dedicated`) and region in MongoDB Atlas Dashboard (Atlas Search index count limits depend on tier: `M0` supports limited indexes).
  2. Confirm MongoDB server version (`>= 6.0` / `7.0+`).
  3. Verify existing compound operational indexes on `products` collection do not exhaust `M0` index quota.
  4. Plan future single consolidated Atlas Search index on `products`:
     - `catalogSource` (`token` / filter)
     - `shop` (`objectId`), `isAvailable` (`boolean`), `stock` (`number`)
     - `name`, `description`, `unit`, `brand` (`string` / `autocomplete`)
     - `searchMeta.taxonomyIds`, `searchMeta.primaryTaxonomyId`, `searchMeta.brand`, `searchMeta.productLine`, `searchMeta.aliases`, `searchMeta.attributes`, `searchMeta.isStale`

---

## 6. Section 26 — Future Phase 2B.4 Integration & Architecture Handoff

1. **Multi-Channel Candidate Retrieval:**
   - **Channel A (Structured Taxonomy & Brand Filter):** Uses `expandedTaxonomyTargets` (`descendants` / `exact` / `occasion_expansion`), `brandTargets`, `productLineTargets`, `excludedTaxonomyTargets` against non-stale `searchMeta` (`searchMeta.isStale !== true`).
   - **Channel B (Lexical / Fuzzy Channel):** Bounded streaming/projection retrieval over `name`, `description`, `unit`, and `correctionCandidates` when confidence `< threshold` or `lexicalTerms` exist.
   - **Channel C (Ambiguity / Suggestion Surface):** When `intentType === 'ambiguous_search'`, retrieve multi-branch candidates or surface disambiguation chips from `ambiguityCandidates`.
2. **Authoritative Eligibility Gate:** Always preserve existing `townId`, `shopId`, `shop.isActive`, `town.isActive`, `isAvailable: true`, `stock > 0`, and `catalogSource !== 'shopping_slip_internal'`.
3. **Joint Variant Filter (`variantBinding`):** Apply `priceConstraint` and `quantityConstraint` jointly per purchasable variant / color variant / base SKU, keeping closed-shop handling intact (`isAcceptingOrders` status preserved).
4. **Rollout & Fallback Flag:** Gate activation behind an environment feature flag (`INTELLIGENT_SEARCH_V2_ENABLED=false` by default) with instant rollback to legacy `productSearchService.js` (`v1`) and zero breaking changes to mobile API response schemas.
