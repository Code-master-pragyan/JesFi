'use strict';

/**
 * Unicode-Aware Safe Customer Query Normalizer & Boundary Guard (Phase 2B.3)
 *
 * Preserves currency markers (₹), decimals (99.50, 1.5L), hyphens (SPF-50, sugar-free, 100-200),
 * comparison operators (<, <=, >, >=), multiplication markers (2 x 500ml), and Indic combining marks
 * prior to structured constraint extraction—never truncating hard constraints silently.
 */

const QUERY_BOUNDS = Object.freeze({
  MAX_QUERY_LENGTH: 120,
  MAX_QUERY_TOKENS: 16,
  MAX_PHRASE_WORDS: 5,
  MAX_CORRECTION_CANDIDATES: 5,
  MAX_NUMERIC_VALUE: 10000000
});

const CONVERSATIONAL_FILLER_PHRASES = Object.freeze([
  'show me',
  'i want to buy',
  'i want',
  'looking for',
  'find me',
  'please give me',
  'give me',
  'need some',
  'need something',
  'something',
  'products',
  'product',
  'items',
  'item',
  'options'
]);

const QUERY_STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'in', 'on', 'at', 'is', 'are', 'me', 'my',
  'please', 'want', 'looking', 'show', 'find', 'buy', 'get', 'some',
  'something', 'things', 'thing', 'items', 'item', 'products', 'product'
]);

/**
 * Normalizes a raw customer search input safely without losing constraint delimiters.
 */
function normalizeCustomerQuery(rawQuery, options = {}) {
  const maxLen = Number(options.maxLength) || QUERY_BOUNDS.MAX_QUERY_LENGTH;
  const maxTokens = Number(options.maxTokens) || QUERY_BOUNDS.MAX_QUERY_TOKENS;
  const warnings = [];

  if (typeof rawQuery !== 'string') {
    return {
      ok: false,
      originalQuery: rawQuery,
      rawTrimmed: '',
      constraintSafeText: '',
      normalizedQuery: '',
      tokens: [],
      hasNonAsciiScript: false,
      warnings: ['non_string_query_rejected'],
      errorReason: 'Query must be a plain string.'
    };
  }

  const rawTrimmed = rawQuery.trim();
  if (!rawTrimmed) {
    return {
      ok: false,
      originalQuery: rawQuery,
      rawTrimmed: '',
      constraintSafeText: '',
      normalizedQuery: '',
      tokens: [],
      hasNonAsciiScript: false,
      warnings: ['empty_query'],
      errorReason: 'Query is empty.'
    };
  }

  // Enforce length & token caps explicitly rather than silently dropping trailing constraints
  if (rawTrimmed.length > maxLen) {
    return {
      ok: false,
      originalQuery: rawQuery,
      rawTrimmed,
      constraintSafeText: '',
      normalizedQuery: '',
      tokens: [],
      hasNonAsciiScript: /[^\u0000-\u007F]/.test(rawTrimmed),
      warnings: ['query_length_exceeded'],
      errorReason: `Query exceeds maximum safe length of ${maxLen} characters.`
    };
  }

  // Block suspicious Mongo operator / JS code-like injection strings cleanly if malformed,
  // or keep literal words harmless without ever eval/parsing as objects.
  const nfkc = rawTrimmed.normalize('NFKC');
  const rawTokens = nfkc.split(/\s+/).filter(Boolean);
  if (rawTokens.length > maxTokens) {
    return {
      ok: false,
      originalQuery: rawQuery,
      rawTrimmed,
      constraintSafeText: '',
      normalizedQuery: '',
      tokens: [],
      hasNonAsciiScript: /[^\u0000-\u007F]/.test(nfkc),
      warnings: ['query_token_limit_exceeded'],
      errorReason: `Query exceeds maximum token limit of ${maxTokens} words.`
    };
  }

  // Check if any searchable letter/digit exists in any Unicode script
  if (!/[\p{L}\p{N}]/u.test(nfkc)) {
    return {
      ok: false,
      originalQuery: rawQuery,
      rawTrimmed,
      constraintSafeText: '',
      normalizedQuery: '',
      tokens: [],
      hasNonAsciiScript: /[^\u0000-\u007F]/.test(nfkc),
      warnings: ['pure_punctuation_or_symbols'],
      errorReason: 'Query contains no searchable letters or digits.'
    };
  }

  // Reject disallowed ASCII control characters cleanly (including null-byte injection)
  if (/[\u0000-\u001F\u007F]/.test(rawTrimmed)) {
    return {
      ok: false,
      originalQuery: rawQuery,
      rawTrimmed: '',
      constraintSafeText: '',
      normalizedQuery: '',
      tokens: [],
      hasNonAsciiScript: /[^\u0000-\u007F]/.test(rawTrimmed),
      warnings: ['control_characters_rejected'],
      errorReason: 'Query contains disallowed control characters.'
    };
  }

  // Reject suspicious Mongo operator / JS code-like injection strings cleanly
  if (/(?:^|[\s{,])\$(?:where|regex|ne|gt|gte|lt|lte|in|nin|or|and|not|nor|expr|function|jsonSchema)\b|\{\s*['"]?\$|\(\)\s*=>/i.test(nfkc)) {
    return {
      ok: false,
      originalQuery: rawQuery,
      rawTrimmed,
      constraintSafeText: '',
      normalizedQuery: '',
      tokens: [],
      hasNonAsciiScript: /[^\u0000-\u007F]/.test(nfkc),
      warnings: ['nosql_operator_injection_rejected'],
      errorReason: 'Query contains disallowed operator syntax.'
    };
  }

  // Constraint-safe lowercase string keeping ₹, $, €, £, decimals, -, <, >, =, ×, Unicode letters/marks
  const constraintSafeText = nfkc
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/[^\p{L}\p{M}\p{N}₹$€£.<>=×*\-+/\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Normalized phrase text (keeps Unicode letters, combining marks, numbers, spaces)
  const normalizedQuery = nfkc
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const tokens = normalizedQuery ? normalizedQuery.split(' ').filter(Boolean) : [];
  const hasNonAsciiScript = /[^\u0000-\u007F]/.test(nfkc);

  return {
    ok: true,
    originalQuery: rawQuery,
    rawTrimmed,
    constraintSafeText,
    normalizedQuery,
    tokens,
    hasNonAsciiScript,
    warnings,
    errorReason: null
  };
}

/**
 * Strips matched spans from working query text cleanly so consumed constraints
 * (price, quantity, attributes) do not pollute lexical search terms.
 */
function stripSpansFromText(text, spans = []) {
  if (!text || !Array.isArray(spans) || spans.length === 0) return text;
  const sorted = [...spans]
    .filter((s) => s && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .sort((a, b) => a.start - b.start);
  let out = '';
  let cursor = 0;
  for (const s of sorted) {
    if (s.start < cursor) continue;
    out += text.slice(cursor, s.start);
    out += ' ';
    cursor = s.end;
  }
  out += text.slice(cursor);
  return out
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = {
  QUERY_BOUNDS,
  CONVERSATIONAL_FILLER_PHRASES,
  QUERY_STOPWORDS,
  normalizeCustomerQuery,
  stripSpansFromText
};
