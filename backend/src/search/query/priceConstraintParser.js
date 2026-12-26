'use strict';

/**
 * Deterministic INR Price Constraint Parser (Phase 2B.3)
 *
 * Extracts strict price bounds and ranges without confusing SPF numbers,
 * pack weights/volumes (500ml, 5kg), multipacks (2 x 500ml), or negative/non-INR inputs.
 */

const { QUERY_BOUNDS } = require('./queryNormalizer');

function toPaise(rupees) {
  return Math.round(Number(rupees) * 100);
}

function hasDisqualifyingUnitAfter(text, endIdx) {
  const tail = text.slice(endIdx);
  return /^\s*(?:ml|millilitre|millilitres|l|litre|litres|liter|liters|g|gm|gram|grams|kg|kilogram|kilograms|pcs|pieces|piece|bags|pads|mm|cm|w|watt|watts|spf)\b/i.test(tail);
}

function hasDisqualifyingPrefixBefore(text, startIdx) {
  const head = text.slice(Math.max(0, startIdx - 16), startIdx);
  return /(?:\bspf[\s-]*|\bpack\s+of\s*|\d+\s*[x×*]\s*|#\s*|\bminute\s*-?\s*)$/i.test(head);
}

function parsePriceConstraints(constraintSafeText) {
  const result = {
    hasPriceIntent: false,
    valid: true,
    priceConstraint: null,
    priceOnlyQuery: false,
    conflictReason: null,
    consumedSpans: [],
    warnings: [],
    matchedExpressions: []
  };

  if (!constraintSafeText || typeof constraintSafeText !== 'string') return result;

  // 1. Detect unsupported foreign currencies cleanly (prefix or suffix like "$10", "20 USD")
  const foreignMatch = constraintSafeText.match(/(?:[$€£]|usd|eur|gbp)\s*-?\d+|\b-?\d+(?:\.\d+)?\s*(?:usd|eur|gbp)\b/i);
  if (foreignMatch) {
    result.hasPriceIntent = true;
    result.valid = false;
    result.conflictReason = `Unsupported non-INR currency in '${foreignMatch[0]}'. Only INR prices are supported.`;
    result.warnings.push('unsupported_currency');
    return result;
  }

  // 2. Detect malformed decimals near numeric expressions (e.g., "99..50", "..50", or "50.123.4")
  const malformedDecimal = constraintSafeText.match(/(?:\.\.\d+|\b\d+\.\.\d*\b|\b\d+(?:\.\d+){2,}\b)/);
  if (malformedDecimal) {
    result.hasPriceIntent = true;
    result.valid = false;
    result.conflictReason = `Malformed numeric format '${malformedDecimal[0]}'.`;
    result.warnings.push('malformed_numeric_price');
    return result;
  }

  // 3. Detect explicit negative price attempts (e.g., "under -50", "below -10")
  const negPrice = constraintSafeText.match(/\b(?:under|below|less than|up to|upto|at most|above|over|more than|between|at least|rs\.?|inr)\s+(?:₹|rs\.?|inr)?\s*-\d+(?:\.\d+)?/i) ||
    constraintSafeText.match(/₹\s*-\d+(?:\.\d+)?/);
  if (negPrice) {
    result.hasPriceIntent = true;
    result.valid = false;
    result.conflictReason = `Negative price values are invalid ('${negPrice[0].trim()}').`;
    result.warnings.push('negative_price_invalid');
    return result;
  }

  let min = null;
  let max = null;
  let minInclusive = true;
  let maxInclusive = true;
  const spans = [];

  const overlapsExisting = (s, e) => spans.some((p) => !(e <= p.start || s >= p.end));

  const validateBoundValue = (rawNumStr) => {
    const val = Number(rawNumStr);
    if (!Number.isFinite(val) || val <= 0 || val > QUERY_BOUNDS.MAX_NUMERIC_VALUE) {
      return { ok: false, val: null };
    }
    // Enforce max 2 decimal places for INR paise exactness
    if (rawNumStr.includes('.') && rawNumStr.split('.')[1].length > 2) {
      return { ok: false, val: null, subPaise: true };
    }
    return { ok: true, val };
  };

  // Helper to apply bounds & detect contradictions
  const applyRange = (lo, hi, loInc, hiInc, spanStart, spanEnd, rawText) => {
    result.hasPriceIntent = true;
    spans.push({ start: spanStart, end: spanEnd });
    result.matchedExpressions.push(rawText);

    if (lo !== null && hi !== null && lo > hi) {
      result.valid = false;
      result.conflictReason = `Reversed price range: minimum (${lo}) exceeds maximum (${hi}).`;
      result.warnings.push('reversed_price_range');
      return;
    }

    if (lo !== null) {
      if (min === null || lo > min) {
        min = lo;
        minInclusive = loInc;
      } else if (lo === min) {
        minInclusive = minInclusive && loInc;
      }
    }
    if (hi !== null) {
      if (max === null || hi < max) {
        max = hi;
        maxInclusive = hiInc;
      } else if (hi === max) {
        maxInclusive = maxInclusive && hiInc;
      }
    }
  };

  // Pattern A: Range expressions
  const rangeRegexes = [
    /\bbetween\s+(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:and|to|-)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)(?:\s*(?:rs\.?|rupees|inr))?/gi,
    /(?:₹|rs\.?|inr)\s*(\d+(?:\.\d+)?)\s*-\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)(?:\s*(?:rs\.?|rupees|inr))?/gi,
    /\b(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s*(?:rs\.?|rupees|inr)\b/gi
  ];

  for (const rx of rangeRegexes) {
    for (const m of constraintSafeText.matchAll(rx)) {
      const s = m.index;
      const e = s + m[0].length;
      if (overlapsExisting(s, e)) continue;
      if (hasDisqualifyingUnitAfter(constraintSafeText, e) || hasDisqualifyingPrefixBefore(constraintSafeText, s)) continue;

      const v1 = validateBoundValue(m[1]);
      const v2 = validateBoundValue(m[2]);
      if (!v1.ok || !v2.ok) {
        result.hasPriceIntent = true;
        result.valid = false;
        result.conflictReason = `Invalid numeric price range bound in '${m[0].trim()}'.`;
        result.warnings.push('invalid_price_number');
        return result;
      }
      applyRange(v1.val, v2.val, true, true, s, e, m[0].trim());
    }
  }

  // Pattern B: Upper-bound expressions
  const upperSpecs = [
    { rx: /\b(?:under|below|less\s+than)\s+(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)(?:\s*(?:rs\.?|rupees|inr))?/gi, inclusive: false },
    { rx: /<\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)(?:\s*(?:rs\.?|rupees|inr))?/gi, inclusive: false },
    { rx: /\b(?:up\s+to|upto|at\s+most|max|maximum|within)\s+(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)(?:\s*(?:rs\.?|rupees|inr))?/gi, inclusive: true },
    { rx: /<=\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)(?:\s*(?:rs\.?|rupees|inr))?/gi, inclusive: true }
  ];

  for (const spec of upperSpecs) {
    for (const m of constraintSafeText.matchAll(spec.rx)) {
      const s = m.index;
      const e = s + m[0].length;
      if (overlapsExisting(s, e)) continue;
      if (hasDisqualifyingUnitAfter(constraintSafeText, e) || hasDisqualifyingPrefixBefore(constraintSafeText, s)) continue;
      const v = validateBoundValue(m[1]);
      if (!v.ok) {
        result.hasPriceIntent = true;
        result.valid = false;
        result.conflictReason = `Invalid upper price bound '${m[1]}'.`;
        result.warnings.push('invalid_price_number');
        return result;
      }
      applyRange(null, v.val, true, spec.inclusive, s, e, m[0].trim());
    }
  }

  // Pattern C: Lower-bound expressions
  const lowerSpecs = [
    { rx: /\b(?:above|over|more\s+than|greater\s+than)\s+(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)(?:\s*(?:rs\.?|rupees|inr))?/gi, inclusive: false },
    { rx: />\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)(?:\s*(?:rs\.?|rupees|inr))?/gi, inclusive: false },
    { rx: /\b(?:at\s+least|min|minimum|starting\s+from|from)\s+(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)(?:\s*(?:rs\.?|rupees|inr))?/gi, inclusive: true },
    { rx: />=\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)(?:\s*(?:rs\.?|rupees|inr))?/gi, inclusive: true }
  ];

  for (const spec of lowerSpecs) {
    for (const m of constraintSafeText.matchAll(spec.rx)) {
      const s = m.index;
      const e = s + m[0].length;
      if (overlapsExisting(s, e)) continue;
      if (hasDisqualifyingUnitAfter(constraintSafeText, e) || hasDisqualifyingPrefixBefore(constraintSafeText, s)) continue;
      const v = validateBoundValue(m[1]);
      if (!v.ok) {
        result.hasPriceIntent = true;
        result.valid = false;
        result.conflictReason = `Invalid lower price bound '${m[1]}'.`;
        result.warnings.push('invalid_price_number');
        return result;
      }
      applyRange(v.val, null, spec.inclusive, true, s, e, m[0].trim());
    }
  }

  if (result.hasPriceIntent && result.valid && min !== null && max !== null) {
    if (min > max || (min === max && (!minInclusive || !maxInclusive))) {
      result.valid = false;
      result.conflictReason = `Contradictory price bounds: min (${min}, inc=${minInclusive}) vs max (${max}, inc=${maxInclusive}).`;
      result.warnings.push('contradictory_price_constraints');
    }
  }

  if (result.hasPriceIntent && result.valid) {
    result.priceConstraint = {
      currency: 'INR',
      min,
      max,
      minPaise: min !== null ? toPaise(min) : null,
      maxPaise: max !== null ? toPaise(max) : null,
      minInclusive: min !== null ? minInclusive : null,
      maxInclusive: max !== null ? maxInclusive : null
    };
  }

  result.consumedSpans = spans;
  return result;
}

module.exports = {
  parsePriceConstraints,
  toPaise
};
