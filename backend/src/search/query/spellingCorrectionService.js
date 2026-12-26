'use strict';

/**
 * Conservative Dictionary-Bounded Typo & Spelling Correction Candidate Generator (Phase 2B.3)
 *
 * Pure and deterministic:
 * - Zero DB access, bounded dictionary size, strict thresholds by token length.
 * - Never corrupts valid common English nouns ("parts" -> NEVER "pants", "infant" -> NEVER "fan").
 * - Never corrects numbers, prices, units, negation keywords, or non-ASCII regional terms.
 */

const { BRAND_ENTRIES } = require('../enrichment/brandDictionary');
const { CLASSIFICATION_RULES } = require('../enrichment/classificationRules');
const { normalizeSearchText } = require('../enrichment/normalizer');
const { QUERY_BOUNDS } = require('./queryNormalizer');

// Protected ordinary words & non-target vocabulary so valid tokens never suffer false typo rewrites
const PROTECTED_VALID_VOCAB = new Set([
  'milk', 'fresh', 'dairy', 'cream', 'powder', 'water', 'oil', 'hair', 'edible',
  'mustard', 'coconut', 'green', 'black', 'tree', 'face', 'wash', 'body', 'lotion',
  'infant', 'baby', 'dry', 'oily', 'skin', 'care', 'something', 'eat', 'breakfast',
  'household', 'cleaning', 'things', 'products', 'items', 'parts', 'spare', 'helicopter',
  'rotor', 'bundle', 'artisan', 'village', 'special', 'sugar', 'free', 'low', 'mild',
  'added', 'fragrance', 'without', 'under', 'below', 'above', 'over', 'between', 'from',
  'with', 'without', 'pack', 'rusk', 'tea', 'coffee', 'fan', 'rice', 'atta', 'dal',
  'salt', 'curd', 'dahi', 'paneer', 'butter', 'cheese', 'bread', 'chips', 'eggs', 'soap',
  'pack', 'diabetic', 'patients', 'patient', 'pure', 'chocolates', 'chocolate', 'biscuits',
  'biscuit', 'noodles', 'oats', 'shampoo', 'moisturizer', 'sunscreen', 'conditioner',
  'detergent', 'dishwash', 'toothpaste', 'toothbrush', 'deodorant', 'diapers', 'sanitizer',
  'tomato', 'potato', 'onion', 'gakhir', 'doodh', 'bilahi', 'pankha', 'mithatel', 'tamatar',
  'cadbury', 'amul', 'nivea', 'dove', 'tata', 'parle', 'britannia', 'maggi', 'usha',
  'dettol', 'colgate', 'pampers', 'mamaearth', 'himalaya', 'minimalist', 'aashirvaad',
  'food', 'fast', 'meal', 'meals', 'biryani', 'pulao', 'momo', 'momos', 'chowmein',
  'noodle', 'pasta', 'burger', 'burgers', 'pizza', 'sandwich', 'sandwiches', 'roll', 'rolls',
  'shawarma', 'thali', 'curry', 'roti', 'paratha', 'lassi', 'mojito', 'shake', 'shakes',
  'fries', 'omelette', 'soup', 'thukpa', 'phone', 'phones', 'mobile', 'mobiles',
  'smartphone', 'smartphones', 'headphone', 'headphones', 'earbuds', 'earphones',
  'bulb', 'bulbs', 'holder', 'switch', 'switches', 'socket', 'sockets', 'plug', 'plugs',
  'wire', 'wires', 'cable', 'cables', 'tape', 'breaker', 'breakers', 'exhaust',
  'extension', 'board', 'boards', 'watt', 'watts', 'bluetooth',
  'vivo', 'oppo', 'realme', 'samsung', 'galaxy', 'redmi', 'poco', 'motorola', 'infinix',
  'apple', 'iphone', 'orient', 'anchor', 'fybros', 'halonix', 'tisva',
  'sunsilk', 'nirma', 'savlon', 'vicks', 'durex', 'manforce', 'glucon', 'electrolyte',
  'condom', 'condoms', 'inhaler', 'syrup', 'digestive', 'vitamin', 'vitamins',
  'supplement', 'supplements', 'chicken', 'mutton', 'fish', 'prawn', 'prawns', 'meat',
  'pork', 'apples', 'dates', 'pumpkin', 'squash', 'lemon', 'haldi', 'olive', 'room',
  'freshener', 'burner', 'regulator', 'dishes', 'dish',
  'daily', 'carrot', 'carrots', 'onion', 'onions', 'garlic', 'ginger', 'cabbage', 'duck',
  'poori', 'puri', 'manchurian', 'chilli', 'chilly', 'combo', 'masoor', 'moong', 'mong',
  'toor', 'urad', 'rings', 'handi', 'regular'
]);

const CORRECTION_VOCAB = (() => {
  const map = new Map();

  for (const b of BRAND_ENTRIES) {
    const clean = normalizeSearchText(b.canonicalBrand);
    if (clean && !clean.includes(' ') && clean.length >= 4 && !map.has(clean)) {
      map.set(clean, { suggestedToken: clean, display: b.canonicalBrand, targetType: 'brand' });
    }
    for (const al of b.aliases) {
      const aNorm = normalizeSearchText(al);
      if (aNorm && !aNorm.includes(' ') && aNorm.length >= 4 && !map.has(aNorm)) {
        map.set(aNorm, { suggestedToken: aNorm, display: b.canonicalBrand, targetType: 'brand' });
      }
    }
  }

  for (const r of CLASSIFICATION_RULES) {
    for (const p of r.positivePhrases) {
      const pNorm = normalizeSearchText(p);
      if (pNorm && !pNorm.includes(' ') && pNorm.length >= 4 && !map.has(pNorm)) {
        map.set(pNorm, { suggestedToken: pNorm, display: pNorm, targetType: 'product_type' });
      }
    }
  }

  // Ensure key canonical singulars exist
  for (const tok of [
    'biscuit', 'biscuits', 'shampoo', 'moisturizer', 'sunscreen', 'tomato', 'potato',
    'detergent', 'toothpaste', 'conditioner', 'sanitizer', 'deodorant',
    'bulb', 'wire', 'socket', 'plug', 'switch', 'mobile', 'smartphone', 'phone',
    'biryani', 'chowmein', 'momos', 'paneer', 'chicken'
  ]) {
    if (!map.has(tok)) map.set(tok, { suggestedToken: tok, display: tok, targetType: 'product_type' });
  }

  return Array.from(map.values());
})();

function damerauLevenshtein(a, b) {
  if (a === b) return 0;
  const al = a.length;
  const bl = b.length;
  if (al === 0) return bl;
  if (bl === 0) return al;
  if (Math.abs(al - bl) > 2) return 3;

  const dp = Array.from({ length: al + 1 }, () => new Array(bl + 1).fill(0));
  for (let i = 0; i <= al; i++) dp[i][0] = i;
  for (let j = 0; j <= bl; j++) dp[0][j] = j;

  for (let i = 1; i <= al; i++) {
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + cost);
      }
    }
  }
  return dp[al][bl];
}

function generateCorrectionCandidates(tokens = [], maxCandidates = QUERY_BOUNDS.MAX_CORRECTION_CANDIDATES) {
  const candidates = [];
  if (!Array.isArray(tokens) || tokens.length === 0) return candidates;

  for (const rawTok of tokens) {
    if (candidates.length >= maxCandidates) break;
    const tok = String(rawTok || '').toLowerCase();
    // Skip short tokens (<4), non-ASCII scripts, numbers, or protected ordinary English/brand words
    if (tok.length < 4 || /[^\x00-\x7F]/.test(tok) || /\d/.test(tok) || PROTECTED_VALID_VOCAB.has(tok)) {
      continue;
    }

    const maxDist = tok.length >= 7 ? 2 : 1;
    let best = null;

    for (const entry of CORRECTION_VOCAB) {
      const target = entry.suggestedToken;
      if (Math.abs(target.length - tok.length) > maxDist) continue;
      // Strict first-character agreement for short 4-5 char tokens to block unrelated swaps
      if (tok.length <= 5 && tok[0] !== target[0]) continue;
      const dist = damerauLevenshtein(tok, target);
      if (dist > 0 && dist <= maxDist) {
        if (!best || dist < best.distance || (dist === best.distance && target.length < best.suggestedToken.length)) {
          best = {
            originalToken: tok,
            suggestedToken: entry.display,
            normalizedSuggestion: target,
            targetType: entry.targetType,
            distance: dist,
            confidence: dist === 1 ? 0.85 : 0.72,
            source: 'curated_dictionary_damerau_levenshtein'
          };
        }
      }
    }

    if (best) {
      candidates.push(best);
    }
  }

  return candidates;
}

module.exports = {
  generateCorrectionCandidates,
  damerauLevenshtein
};
