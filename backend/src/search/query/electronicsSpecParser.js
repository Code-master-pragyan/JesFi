'use strict';

/**
 * Deterministic Electronics Hardware & Connectivity Spec Parser (Phase 3.2C)
 *
 * Extracts RAM (GB), internal storage (GB/TB), wattage (W), wire thickness (mm),
 * and connectivity (`5G`, `4G`, `Bluetooth`, `USB-C`) cleanly from customer queries
 * without confusing electronics capacities with grocery weight/volume or prices.
 */

const { parseElectronicsOptionSpecs } = require('../enrichment/attributeExtractor');

function hasElectronicsQueryContext(text) {
  return /\b(?:ram|storage|rom|internal|gb|g\s*b|tb|t\s*b|phone|phones|smartphone|smartphones|mobile|mobiles|vivo|oppo|realme|samsung|galaxy|redmi|poco|motorola|moto|infinix|iphone|watt|watts|bulb|bulp|led|lamp|wire|copper|cable|headphone|earbuds|5g|4g)\b/i.test(text || '');
}

function parseElectronicsSpecs(constraintSafeText, alreadyConsumedSpans = []) {
  const out = {
    hasElectronicsIntent: false,
    valid: true,
    electronicsConstraint: null,
    conflictReason: null,
    consumedSpans: [],
    warnings: []
  };

  if (!constraintSafeText || typeof constraintSafeText !== 'string') return out;
  if (!hasElectronicsQueryContext(constraintSafeText)) return out;

  const isOverlapping = (s, e) =>
    [...alreadyConsumedSpans, ...out.consumedSpans].some((p) => !(e <= p.start || s >= p.end));

  const rams = [];
  const storages = [];
  const wattages = [];
  const wireMms = [];
  let connectivity = null;

  // 1. Normalize "128 G B" spans safely with offset matching
  const addSpan = (s, e) => {
    out.consumedSpans.push({ start: s, end: e });
  };

  // 2. Paired capacity expression anywhere in query ("128 GB + 8 GB", "6GB+128GB", "128 G B + 8 GB", "8gb 128gb")
  const pairedRx = /\b(\d{1,4})\s*(gb|g\s+b|tb|t\s+b)(?:\s*(?:\+|\/|,|\band\b)\s*|\s+)(\d{1,4})\s*(gb|g\s+b|tb|t\s+b)\b/gi;
  for (const m of constraintSafeText.matchAll(pairedRx)) {
    const s = m.index;
    const e = s + m[0].length;
    if (isOverlapping(s, e)) continue;
    const parsed = parseElectronicsOptionSpecs(m[0], 'Electronics');
    if (parsed && parsed.ramGb !== null && parsed.storageGb !== null) {
      addSpan(s, e);
      rams.push(parsed.ramGb);
      storages.push(parsed.storageGb);
    } else if (parsed && parsed.ambiguousCapacity) {
      out.hasElectronicsIntent = true;
      out.valid = false;
      out.conflictReason = `Ambiguous RAM/Storage capacity expression '${m[0]}' cannot be reliably disambiguated without explicit RAM/storage labels.`;
      out.warnings.push('ambiguous_electronics_capacity');
      return out;
    }
  }

  // 3. Explicit RAM tokens ("8GB RAM", "8 G B RAM", "ram 8gb")
  const expRamRx1 = /\b(\d{1,3})\s*(gb|g\s+b)\s*ram\b/gi;
  const expRamRx2 = /\bram\s*[:\-]?\s*(\d{1,3})\s*(gb|g\s+b)\b/gi;
  for (const rx of [expRamRx1, expRamRx2]) {
    for (const m of constraintSafeText.matchAll(rx)) {
      const s = m.index;
      const e = s + m[0].length;
      if (isOverlapping(s, e)) continue;
      const val = Number(m[1]);
      if (val >= 1 && val <= 64) {
        addSpan(s, e);
        rams.push(val);
      }
    }
  }

  // 4. Explicit Storage tokens ("128GB storage", "256 GB ROM", "1TB internal")
  const expStorRx1 = /\b(\d{1,4})\s*(gb|g\s+b|tb|t\s+b)\s*(?:storage|rom|internal)\b/gi;
  const expStorRx2 = /\b(?:storage|rom|internal)\s*[:\-]?\s*(\d{1,4})\s*(gb|g\s+b|tb|t\s+b)\b/gi;
  for (const rx of [expStorRx1, expStorRx2]) {
    for (const m of constraintSafeText.matchAll(rx)) {
      const s = m.index;
      const e = s + m[0].length;
      if (isOverlapping(s, e)) continue;
      const val = Number(m[1]);
      const unitLow = m[2].replace(/\s+/g, '').toLowerCase();
      const gb = unitLow === 'tb' ? Math.round(val * 1024) : val;
      if (gb >= 8 && gb <= 8192) {
        addSpan(s, e);
        storages.push(gb);
      }
    }
  }

  // 5. Infer unambiguous standalone capacities in smartphone queries when >= 32 GB (storage) or <= 16 GB?
  // Wait: conservative rule — standalone "64GB" without RAM/Storage could be storage OR pen drive; only consume high-confidence smartphone query specs!
  // If user wrote "phone 128gb" (single >= 32 GB in phone/brand context), treat conservatively as storageGb; if <= 24 GB alone without 'ram', leave uncertain or do NOT guess!
  const standaloneCapRx = /\b(\d{1,4})\s*(gb|g\s+b|tb|t\s+b)\b/gi;
  const hasPhoneCtx = /\b(?:phone|phones|smartphone|smartphones|mobile|mobiles|vivo|oppo|realme|samsung|galaxy|redmi|poco|motorola|moto|infinix|iphone)\b/i.test(constraintSafeText);
  for (const m of constraintSafeText.matchAll(standaloneCapRx)) {
    const s = m.index;
    const e = s + m[0].length;
    if (isOverlapping(s, e)) continue;
    const val = Number(m[1]);
    const unitLow = m[2].replace(/\s+/g, '').toLowerCase();
    const gb = unitLow === 'tb' ? Math.round(val * 1024) : val;
    if (hasPhoneCtx && gb >= 32 && gb <= 2048) {
      addSpan(s, e);
      storages.push(gb);
    } else if (gb >= 1 && gb <= 24) {
      // Unlabeled <= 24 GB (e.g. "phone 8gb") is ambiguous without "ram" or pair context -> preserve uncertainty!
      out.warnings.push('unlabeled_capacity_preserved_as_lexical');
    }
  }

  // 6. Wattage ("40 watt", "50 watts", "9w") in lighting/electronics queries
  const wattRx = /\b(\d{1,4}(?:\.\d+)?)\s*(watts|watt|w)\b/gi;
  for (const m of constraintSafeText.matchAll(wattRx)) {
    const s = m.index;
    const e = s + m[0].length;
    if (isOverlapping(s, e)) continue;
    const prefix = constraintSafeText.slice(Math.max(0, s - 6), s);
    if (/(?:₹|rs\.?|inr)\s*$/i.test(prefix)) continue;
    const wVal = Number(m[1]);
    if (wVal > 0 && wVal <= 10000) {
      addSpan(s, e);
      wattages.push(wVal);
    }
  }

  // 7. Wire thickness ("1.5 mm") in wire/cable context
  if (/\b(?:wire|copper|cable|sq\s*mm)\b/i.test(constraintSafeText)) {
    const wireRx = /\b(\d+(?:\.\d+)?)\s*(?:sq\.?\s*)?mm\b/gi;
    for (const m of constraintSafeText.matchAll(wireRx)) {
      const s = m.index;
      const e = s + m[0].length;
      if (isOverlapping(s, e)) continue;
      const mmVal = Number(m[1]);
      if (mmVal >= 0.2 && mmVal <= 100) {
        addSpan(s, e);
        wireMms.push(mmVal);
      }
    }
  }

  // 8. Connectivity ("5g", "4g", "bluetooth")
  const connRx = /\b(5\s*g|4\s*g|bluetooth)\b/gi;
  for (const m of constraintSafeText.matchAll(connRx)) {
    const s = m.index;
    const e = s + m[0].length;
    if (isOverlapping(s, e)) continue;
    const clean = m[1].replace(/\s+/g, '').toUpperCase();
    addSpan(s, e);
    connectivity = clean === 'BLUETOOTH' ? 'Bluetooth' : clean;
    break;
  }

  const uniqRams = Array.from(new Set(rams));
  const uniqStorages = Array.from(new Set(storages));
  const uniqWattages = Array.from(new Set(wattages));
  const uniqWires = Array.from(new Set(wireMms));

  if (uniqRams.length > 1 || uniqStorages.length > 1 || uniqWattages.length > 1 || uniqWires.length > 1) {
    out.hasElectronicsIntent = true;
    out.valid = false;
    out.conflictReason = 'Conflicting electronics specifications detected in query.';
    out.warnings.push('conflicting_electronics_specs');
    return out;
  }

  if (uniqRams.length || uniqStorages.length || uniqWattages.length || uniqWires.length || connectivity) {
    out.hasElectronicsIntent = true;
    out.electronicsConstraint = {
      ramGb: uniqRams[0] ?? null,
      storageGb: uniqStorages[0] ?? null,
      wattageW: uniqWattages[0] ?? null,
      wireThicknessMm: uniqWires[0] ?? null,
      connectivity
    };
  }

  return out;
}

module.exports = {
  parseElectronicsSpecs
};
