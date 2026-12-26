'use strict';

/**
 * Deterministic Unicode-Aware Product Input Normalizer (Phase 2B.2)
 *
 * Preserves Hindi (Devanagari), Assamese/Bengali scripts, combining marks,
 * hyphenated product expressions, and numeric unit patterns while bounding
 * input lengths to guard against pathological descriptions.
 */

const INPUT_BOUNDS = Object.freeze({
  MAX_NAME_CHARS: 240,
  MAX_DESCRIPTION_CHARS: 600,
  MAX_CATEGORY_CHARS: 100,
  MAX_UNIT_CHARS: 60,
  MAX_BRAND_CHARS: 80,
  MAX_VARIANT_ITEMS: 24,
  MAX_VARIANT_LABEL_CHARS: 60
});

function truncateBounded(rawStr, maxLen) {
  const s = typeof rawStr === 'string' ? rawStr.trim() : '';
  if (s.length <= maxLen) return { text: s, truncated: false };
  return { text: s.slice(0, maxLen), truncated: true };
}

/**
 * Normalizes product text using Unicode NFKC + lowercase folding while preserving
 * all Unicode letters (\p{L}), combining marks (\p{M}), numbers (\p{N}), and spaces.
 * Hyphens/slashes/pluses are converted to spaces so "face-wash", "SPF-50", and
 * "100ml" match predictably on word boundaries.
 */
function normalizeSearchText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Tests phrase match on strict token/word boundaries without unrestricted substring leaks
 * (e.g., "fan" does NOT match "infant"; "tea" matches as standalone word, not inside "steam").
 */
function containsPhraseWithBoundary(normalizedHaystack, normalizedPhrase) {
  if (!normalizedHaystack || !normalizedPhrase) return false;
  if (normalizedHaystack === normalizedPhrase) return true;
  const paddedHay = ` ${normalizedHaystack} `;
  return paddedHay.includes(` ${normalizedPhrase} `);
}

function normalizeProductInput(product = {}) {
  const src = product && typeof product === 'object' ? product : {};
  const truncatedFields = [];

  const nameSlice = truncateBounded(src.name, INPUT_BOUNDS.MAX_NAME_CHARS);
  if (nameSlice.truncated) truncatedFields.push('name');

  const descSlice = truncateBounded(src.description, INPUT_BOUNDS.MAX_DESCRIPTION_CHARS);
  if (descSlice.truncated) truncatedFields.push('description');

  const catSlice = truncateBounded(src.category, INPUT_BOUNDS.MAX_CATEGORY_CHARS);
  if (catSlice.truncated) truncatedFields.push('category');

  const unitSlice = truncateBounded(src.unit, INPUT_BOUNDS.MAX_UNIT_CHARS);
  if (unitSlice.truncated) truncatedFields.push('unit');

  const explicitBrandSlice = truncateBounded(src.brand, INPUT_BOUNDS.MAX_BRAND_CHARS);
  if (explicitBrandSlice.truncated) truncatedFields.push('brand');

  const variantLabels = Array.isArray(src.variants)
    ? src.variants
        .slice(0, INPUT_BOUNDS.MAX_VARIANT_ITEMS)
        .map((v) => normalizeSearchText(truncateBounded(v?.label, INPUT_BOUNDS.MAX_VARIANT_LABEL_CHARS).text))
        .filter(Boolean)
    : [];

  const colorNames = Array.isArray(src.colorVariants)
    ? src.colorVariants
        .slice(0, INPUT_BOUNDS.MAX_VARIANT_ITEMS)
        .map((cv) => normalizeSearchText(truncateBounded(cv?.colorName, INPUT_BOUNDS.MAX_VARIANT_LABEL_CHARS).text))
        .filter(Boolean)
    : [];

  return {
    rawName: nameSlice.text,
    rawDescription: descSlice.text,
    rawCategory: catSlice.text,
    rawUnit: unitSlice.text,
    rawExplicitBrand: explicitBrandSlice.text,
    normName: normalizeSearchText(nameSlice.text),
    normDescription: normalizeSearchText(descSlice.text),
    normCategory: normalizeSearchText(catSlice.text),
    normUnit: normalizeSearchText(unitSlice.text),
    normExplicitBrand: normalizeSearchText(explicitBrandSlice.text),
    variantLabels,
    colorNames,
    truncatedFields
  };
}

module.exports = {
  INPUT_BOUNDS,
  normalizeSearchText,
  containsPhraseWithBoundary,
  normalizeProductInput,
  escapeRegExp
};
