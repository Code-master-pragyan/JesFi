'use strict';

/**
 * Deterministic Quantity, Pack Size & Joint Variant Binding Parser (Phase 2B.3)
 *
 * Parses weight (g/kg), volume (ml/L), multipacks (2 x 500ml), and explicit pack counts,
 * while preventing bare numeric hints ("2 milk") or cross-dimension mixing (weight vs volume).
 */

function normalizeWeightToGrams(value, unit) {
  const low = unit.toLowerCase();
  if (low === 'kg' || low === 'kilogram' || low === 'kilograms') {
    return { canonicalUnit: 'kg', canonicalGrams: Math.round(value * 1000) };
  }
  return { canonicalUnit: 'g', canonicalGrams: Math.round(value) };
}

function normalizeVolumeToMl(value, unit) {
  const low = unit.toLowerCase();
  if (low === 'l' || low === 'litre' || low === 'litres' || low === 'liter' || low === 'liters') {
    return { canonicalUnit: 'l', canonicalMl: Math.round(value * 1000) };
  }
  return { canonicalUnit: 'ml', canonicalMl: Math.round(value) };
}

function parseQuantityConstraints(constraintSafeText, alreadyConsumedSpans = []) {
  const out = {
    hasQuantityIntent: false,
    valid: true,
    quantityConstraint: null,
    ambiguousCountHint: null,
    conflictReason: null,
    consumedSpans: [],
    warnings: []
  };

  if (!constraintSafeText || typeof constraintSafeText !== 'string') return out;

  const isOverlapping = (s, e) =>
    [...alreadyConsumedSpans, ...out.consumedSpans].some((p) => !(e <= p.start || s >= p.end));

  const parsedCandidates = [];

  // 1. Multipacks: "2 x 500ml", "6 x 100g"
  const multiRx = /\b(\d{1,3})\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(ml|millilitre|millilitres|l|litre|litres|liter|liters|g|gm|gram|grams|kg|kilogram|kilograms|pcs|pieces|piece)\b/gi;
  for (const m of constraintSafeText.matchAll(multiRx)) {
    const s = m.index;
    const e = s + m[0].length;
    if (isOverlapping(s, e)) continue;
    const count = Number(m[1]);
    const val = Number(m[2]);
    const unitRaw = m[3].toLowerCase();
    if (!Number.isFinite(count) || count <= 0 || !Number.isFinite(val) || val <= 0 || val > 100000) {
      out.valid = false;
      out.conflictReason = `Invalid multipack bounds in '${m[0]}'.`;
      out.warnings.push('invalid_quantity_bounds');
      return out;
    }

    out.consumedSpans.push({ start: s, end: e });
    if (unitRaw === 'ml' || unitRaw.startsWith('l') || unitRaw.startsWith('milli')) {
      const unitNorm = normalizeVolumeToMl(val, unitRaw);
      parsedCandidates.push({
        dimension: 'volume',
        isMultipack: true,
        multipackCount: count,
        value: val,
        unit: unitNorm.canonicalUnit,
        canonicalMl: unitNorm.canonicalMl * count,
        unitCanonicalMl: unitNorm.canonicalMl,
        canonicalGrams: null,
        totalCount: count,
        matchMode: 'equivalent_or_exact',
        rawExpression: m[0].trim()
      });
    } else if (unitRaw === 'kg' || unitRaw.startsWith('g') || unitRaw.startsWith('kilo')) {
      const wtNorm = normalizeWeightToGrams(val, unitRaw);
      parsedCandidates.push({
        dimension: 'weight',
        isMultipack: true,
        multipackCount: count,
        value: val,
        unit: wtNorm.canonicalUnit,
        canonicalGrams: wtNorm.canonicalGrams * count,
        unitCanonicalGrams: wtNorm.canonicalGrams,
        canonicalMl: null,
        totalCount: count,
        matchMode: 'equivalent_or_exact',
        rawExpression: m[0].trim()
      });
    } else {
      parsedCandidates.push({
        dimension: 'count',
        isMultipack: true,
        multipackCount: count,
        value: val,
        unit: 'pcs',
        canonicalMl: null,
        canonicalGrams: null,
        totalCount: count * val,
        matchMode: 'exact_count',
        rawExpression: m[0].trim()
      });
    }
  }

  // 2. Single Volumes & Weights
  const singleSizeRx = /(?:^|[\s(,])(\d+(?:\.\d+)?)\s*(ml|millilitre|millilitres|l|litre|litres|liter|liters|kg|kilogram|kilograms|gm|grams|gram|g)(?=$|[\s).,/+])/gi;
  for (const m of constraintSafeText.matchAll(singleSizeRx)) {
    const s = m.index + (m[0].length - m[0].trimStart().length);
    const e = m.index + m[0].length;
    if (isOverlapping(s, e)) continue;
    const prefix = constraintSafeText.slice(Math.max(0, s - 8), s);
    if (/(?:₹|rs\.?|inr)\s*$/i.test(prefix)) continue;

    const val = Number(m[1]);
    const unitRaw = m[2].toLowerCase();
    if (!Number.isFinite(val) || val <= 0 || val > 100000) {
      out.hasQuantityIntent = true;
      out.valid = false;
      out.conflictReason = `Quantity value out of bounds: '${m[0].trim()}'.`;
      out.warnings.push('invalid_quantity_bounds');
      return out;
    }

    out.consumedSpans.push({ start: s, end: e });
    if (unitRaw === 'ml' || unitRaw.startsWith('l') || unitRaw.startsWith('milli')) {
      const vn = normalizeVolumeToMl(val, unitRaw);
      parsedCandidates.push({
        dimension: 'volume',
        isMultipack: false,
        multipackCount: null,
        value: val,
        unit: vn.canonicalUnit,
        canonicalMl: vn.canonicalMl,
        canonicalGrams: null,
        totalCount: null,
        matchMode: 'equivalent_or_exact',
        rawExpression: m[0].trim()
      });
    } else {
      const wn = normalizeWeightToGrams(val, unitRaw);
      parsedCandidates.push({
        dimension: 'weight',
        isMultipack: false,
        multipackCount: null,
        value: val,
        unit: wn.canonicalUnit,
        canonicalGrams: wn.canonicalGrams,
        canonicalMl: null,
        totalCount: null,
        matchMode: 'equivalent_or_exact',
        rawExpression: m[0].trim()
      });
    }
  }

  // 3. Explicit Count ("pack of 6", "6 pcs", "25 bags")
  const packOfRx = /\bpack\s+of\s+(\d{1,4})\b/gi;
  for (const m of constraintSafeText.matchAll(packOfRx)) {
    const s = m.index;
    const e = s + m[0].length;
    if (isOverlapping(s, e)) continue;
    const val = Number(m[1]);
    if (val > 0 && val <= 10000) {
      out.consumedSpans.push({ start: s, end: e });
      parsedCandidates.push({
        dimension: 'count',
        isMultipack: false,
        multipackCount: null,
        value: val,
        unit: 'pack',
        canonicalMl: null,
        canonicalGrams: null,
        totalCount: val,
        matchMode: 'exact_count',
        rawExpression: m[0].trim()
      });
    }
  }

  const countUnitRx = /(?:^|[\s(,])(\d{1,4})\s*(pieces|piece|pcs|bags|pads|diapers|tablets|tabs|sachets|sheets)(?=$|[\s).,/+])/gi;
  for (const m of constraintSafeText.matchAll(countUnitRx)) {
    const s = m.index + (m[0].length - m[0].trimStart().length);
    const e = m.index + m[0].length;
    if (isOverlapping(s, e)) continue;
    const val = Number(m[1]);
    if (val > 0 && val <= 10000) {
      out.consumedSpans.push({ start: s, end: e });
      parsedCandidates.push({
        dimension: 'count',
        isMultipack: false,
        multipackCount: null,
        value: val,
        unit: m[2].toLowerCase(),
        canonicalMl: null,
        canonicalGrams: null,
        totalCount: val,
        matchMode: 'exact_count',
        rawExpression: m[0].trim()
      });
    }
  }

  // 4. Conflicting quantities across incompatible dimensions or sizes
  if (parsedCandidates.length > 1) {
    out.hasQuantityIntent = true;
    out.valid = false;
    out.conflictReason = `Multiple or conflicting quantity constraints detected: ${parsedCandidates.map((c) => c.rawExpression).join(' vs ')}`;
    out.warnings.push('conflicting_quantity_constraints');
    return out;
  }

  if (parsedCandidates.length === 1) {
    out.hasQuantityIntent = true;
    out.quantityConstraint = parsedCandidates[0];
  } else {
    // Detect bare leading integer without unit (e.g. "2 milk") — NEVER infer "2L"!
    const bareCountMatch = constraintSafeText.match(/^\s*(\d{1,3})\s+([\p{L}]{3,})/u);
    if (bareCountMatch && !isOverlapping(0, bareCountMatch[1].length)) {
      out.ambiguousCountHint = {
        value: Number(bareCountMatch[1]),
        followingToken: bareCountMatch[2],
        note: 'Bare number without unit does not specify volume or weight; preserved as count hint only'
      };
      out.warnings.push('bare_number_not_inferred_as_volume_or_weight');
    }
  }

  return out;
}

module.exports = {
  parseQuantityConstraints
};
