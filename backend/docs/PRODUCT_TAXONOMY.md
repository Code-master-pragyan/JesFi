# JesFi Independent Product Discovery Taxonomy & Metadata Architecture

**Version:** `2026-12.1` (Phase 2B.1)
**Source of truth:**
- [`productTaxonomy.js`](../src/search/taxonomy/productTaxonomy.js)
- [`searchAliases.js`](../src/search/taxonomy/searchAliases.js)
- [`taxonomyService.js`](../src/search/taxonomy/taxonomyService.js)

---

## 1. Design Principles

1. **Independence from operational categories:**
   `Product.category` and `Shop.category` remain untouched (`Grocery`, `Beauty & Fashion`, `Pharmacy`, `Electronics`, `Food`, etc.). A skincare cleanser sold inside a `Grocery` or `Pharmacy` shop can carry `searchMeta.taxonomyIds = ['beauty.skin_care.facial_cleansers']` without altering store or shelf categorization.
2. **Immutable machine IDs:**
   IDs use stable dot-separated lowercase tokens (`domain.subcategory.leaf`), e.g. `beauty.skin_care.moisturizers`. Display labels can be updated freely without migrating stored product references.
3. **Depth and node types:**
   Maximum depth is **3** (`root` → `category` → `leaf`). Leaf IDs represent concrete product types; category/root IDs represent browse/discovery branches.
4. **Strict relationship separation:**
   - **Parent–Child:** `grocery.dairy` contains `milk`, `curd_yogurt`, `paneer`, `butter`, `cheese`. Querying the parent can include descendants in future phases; querying `"milk"` must **never** treat paneer/cheese as milk synonyms.
   - **True Synonyms:** Same product concept across spelling or verified regional equivalents (`moisturizer`/`moisturiser`, `milk`/`doodh`/`gakhir`/`গাখীৰ`/`दूध`).
   - **Related / Occasion Concepts:** Tea and biscuits, or `"breakfast"` / `"tea_time_snacks"`, live in `RELATED_AND_OCCASION_EXTENSION_POINTS` and are never added to synonym expansion.
   - **Brands & Attributes:** Brand (`Nivea`) and attributes (`5kg`, `SPF 50`, `sugar-free`) are stored separately from taxonomy IDs so `"Nivea"` never collapses face wash, body lotion, and cream into one category.
   - **Ambiguity safety:** Multi-meaning terms such as `"oil"` or `"cream"` return `ambiguous: true` with `ambiguityCandidates` and empty `taxonomyIds` so no single arbitrary node is forced.

---

## 2. Additive `Product.searchMeta` Schema (Phase 2B.1)

Optional subdocument attached to [Product.js](../src/models/Product.js) (`default: undefined`, `{ _id: false, id: false }` so legacy records gain zero extra fields or empty arrays unless explicitly enriched):

| Field | Bounds / Validation | Purpose |
| :--- | :--- | :--- |
| `taxonomyIds` | Array `<= 8`, regex-validated IDs | Supports multi-category discovery without duplicating SKU docs |
| `primaryTaxonomyId` | Optional string, regex-validated ID | Canonical leaf/category classification |
| `brand` | Trimmed string `<= 80` chars | Normalized brand separate from category |
| `productType` | Trimmed string `<= 80` chars | Concise canonical product noun phrase |
| `aliases` / `tags` | Arrays `<= 20`, items `<= 80` / `<= 60` chars | Additive searchable synonyms/tags |
| `attributes` | Array `<= 12` `{ key, value }` pairs | Verified attributes (e.g., `spf: 50`, `pack: 5kg`) |
| `taxonomyVersion` / `enrichmentVersion` | Strings `<= 24` chars | Enables deterministic re-enrichment & targeted rollback |
| `source` | Enum `deterministic_enrichment \| merchant_provided \| manual_review \| ai_assisted` | Separates search classification provenance cleanly from `catalogSource` |
| `confidence` | Number in `[0, 1]` | Ordinal heuristic confidence score (not a calibrated probability) |
| `isManuallyVerified` | Boolean | Protects merchant/manual classifications from automated overwrite |
| `updatedAt` | Date | Timestamp of last search metadata write |

---

## 3. Procedure for Extending Taxonomy & Aliases

1. Add the new node in [`productTaxonomy.js`](../src/search/taxonomy/productTaxonomy.js) using an unused dot-separated lowercase ID under a verified `parentId`. Never rename or recycle an existing ID that could already be persisted in `searchMeta`.
2. Verify whether new regional terms are linguistic equivalents or ambiguous: place ambiguous terms in `AMBIGUOUS_ALIASES`, unconfirmed regional spellings in `UNVERIFIED_REVIEW_ALIASES` (`requiresReview: true`), and phrase-specific compounds (e.g., `tea tree face wash`, `coconut hair oil`, `milk chocolate`) explicitly in `CATEGORY_ALIASES` or `excludedPhraseContexts`.
3. Run `node backend/test-taxonomy-foundation.js` to confirm zero validation errors (cycles, duplicates, missing parents, or undeclared multi-target aliases).

---

## 4. Phase 2B.2 Deterministic Enrichment Design Handoff

Phase 2B.2 will classify catalog items offline/incrementally **without** modifying prices, stock, operational `category`, or `catalogSource`:

1. **Dry-Run First:** Scans `Product` via bounded `{ _id: 1 }` cursor batches (`batchSize: 200`), evaluates rule pipelines (`brand dictionary` → `phrase-guarded product-type rules` → `description/existing-category corroboration`), and outputs classification counts (`matched`, `ambiguous`, `unknown -> unclassified.unknown`) with zero writes by default.
2. **Idempotency & Versioning:** Only updates documents when `(enrichmentVersion !== targetVersion || taxonomyVersion !== targetTaxonomyVersion)` and skips records where `searchMeta.isManuallyVerified === true` or `searchMeta.source === 'manual_review'`.
3. **Preservation & Safe Rollback:** Merchant-provided/manually reviewed metadata is never overwritten silently. Rollback operates solely by `$unset: { searchMeta: '' }` scoped to a target `enrichmentVersion` (never touching operational fields or verified manual records).
4. **Future Write-Path Sync:** Merchant `POST`/`PATCH` of `name`/`description` can later enqueue/compute deterministic synchronous `searchMeta` refresh for non-manual fields while keeping `searchMeta` write-protected from unverified request payloads.
