'use strict';

/**
 * Conservative Product-Level Attribute Extractor (Phase 2B.2)
 *
 * Extracts ONLY explicitly stated, verifiable attributes:
 * - Pack weight / volume / count / multipacks (without confusing prices or SPF)
 * - SPF value
 * - Explicit sugar-free, unsweetened, and fragrance-free claims ONLY
 *   (NEVER infers sugar-free from "low sugar" or fragrance-free from "mild fragrance")
 *
 * Product-level vs Variant-level distinction:
 * - If `product.variants` declares multiple differing pack quantities (e.g. "500ml" & "1L"),
 *   we do NOT emit a misleading single product-level pack_volume/pack_weight attribute.
 */

const { normalizeProductInput, containsPhraseWithBoundary } = require('./normalizer');

function formatVolume(numVal, rawUnit) {
  const unitLow = rawUnit.toLowerCase();
  if (unitLow === 'ml') return `${numVal}ml`;
  return `${numVal}L`;
}

function formatWeight(numVal, rawUnit) {
  const unitLow = rawUnit.toLowerCase();
  if (unitLow === 'kg') return `${numVal}kg`;
  return `${numVal}g`;
}

function hasCurrencyBeforeMatch(rawText, matchIndex) {
  const prefix = rawText.slice(Math.max(0, matchIndex - 12), matchIndex).toLowerCase();
  return /(?:\b(?:rs\.?|inr|under|below|above|over)|₹)\s*$/.test(prefix);
}

function hasMobileNetworkContext(normText) {
  return /\b(?:vivo|oppo|realme|samsung|galaxy|redmi|poco|motorola|moto|infinix|iphone|smartphone|mobile|5g|4g)\b/i.test(normText || '');
}

/**
 * Parses electronics & electrical hardware specifications from a label, product name, or unit.
 * - Handles `128 GB + 8 GB`, `256GB + 8GB`, `6GB+128GB`, `128 G B + 8 GB`.
 * - Never assumes numeric order blindly: without explicit RAM/Storage words, infers
 *   storage vs RAM ONLY when one value >= 32 GB (or TB) and the other <= 24 GB; preserves
 *   uncertainty (`ramGb: null, storageGb: null`) when ambiguous (e.g. "12 GB + 6 GB").
 * - Handles wattage (`40 Watt`, `9W`), wire thickness (`1.5 mm`), and connectivity (`5G`, `4G`).
 */
function parseElectronicsOptionSpecs(rawText, categoryHint = '') {
  if (!rawText || typeof rawText !== 'string') return null;
  const catLow = String(categoryHint || '').toLowerCase();
  const isElecCat = catLow.includes('electronic') || catLow.includes('appliance') || catLow.includes('electrical');

  // Normalize spaced unit typography like "128 G B" -> "128 GB", "1 T B" -> "1 TB"
  const clean = rawText
    .normalize('NFKC')
    .replace(/(\d+(?:\.\d+)?)\s*g\s+b\b/gi, '$1 GB')
    .replace(/(\d+(?:\.\d+)?)\s*t\s+b\b/gi, '$1 TB')
    .trim();

  let ramGb = null;
  let storageGb = null;
  let wattageW = null;
  let wireThicknessMm = null;
  let connectivity = null;
  let ambiguousCapacity = false;

  // 1. Explicit RAM & Storage labels (any order)
  const explicitRamMatch = clean.match(/\b(\d{1,3})\s*(gb|g\s*b)\s*ram\b/i) || clean.match(/\bram\s*[:\-]?\s*(\d{1,3})\s*gb\b/i);
  if (explicitRamMatch) {
    const val = Number(explicitRamMatch[1]);
    if (val >= 1 && val <= 64) ramGb = val;
  }

  const explicitStorageMatch =
    clean.match(/\b(\d{1,4})\s*(gb|tb)\s*(?:storage|rom|internal)\b/i) ||
    clean.match(/\b(?:storage|rom|internal)\s*[:\-]?\s*(\d{1,4})\s*(gb|tb)\b/i);
  if (explicitStorageMatch) {
    const val = Number(explicitStorageMatch[1]);
    const unit = explicitStorageMatch[2].toLowerCase();
    const gb = unit === 'tb' ? Math.round(val * 1024) : val;
    if (gb >= 8 && gb <= 8192) storageGb = gb;
  }

  // 2. Paired byte capacities separated by +, /, ,, 'and', or whitespace without explicit RAM/ROM words
  if (ramGb === null && storageGb === null) {
    const pairRx = /\b(\d{1,4})\s*(gb|tb)(?:\s*(?:\+|\/|,|and)\s*|\s+)(\d{1,4})\s*(gb|tb)\b/i;
    const pairMatch = clean.match(pairRx);
    if (pairMatch) {
      const aGb = pairMatch[2].toLowerCase() === 'tb' ? Number(pairMatch[1]) * 1024 : Number(pairMatch[1]);
      const bGb = pairMatch[4].toLowerCase() === 'tb' ? Number(pairMatch[3]) * 1024 : Number(pairMatch[3]);
      const hi = Math.max(aGb, bGb);
      const lo = Math.min(aGb, bGb);
      if (hi >= 32 && hi <= 8192 && lo >= 1 && lo <= 24) {
        storageGb = hi;
        ramGb = lo;
      } else {
        // Ambiguous capacity values (e.g. "12 GB + 6 GB" or identical numbers) — preserve uncertainty!
        ambiguousCapacity = true;
      }
    }
  }

  // 3. Wattage (only in non-grocery / electronics context or explicit watt/watts word)
  const wattRx = isElecCat || /\b(?:watt|watts|bulb|bulp|lamp|led|fan|iron|kettle|heater|cooler)\b/i.test(clean)
    ? /\b(\d{1,4}(?:\.\d+)?)\s*(watts|watt|w)\b/i
    : /\b(\d{1,4}(?:\.\d+)?)\s*(watts|watt)\b/i;
  const wattMatch = clean.match(wattRx);
  if (wattMatch) {
    const wVal = Number(wattMatch[1]);
    if (Number.isFinite(wVal) && wVal > 0 && wVal <= 10000) wattageW = wVal;
  }

  // 4. Wire thickness ("1.5 mm", "2.5 sq mm")
  if (isElecCat || /\b(?:wire|cable|sq\s*mm|copper)\b/i.test(clean)) {
    const wireMatch = clean.match(/\b(\d+(?:\.\d+)?)\s*(?:sq\.?\s*)?mm\b/i);
    if (wireMatch) {
      const mmVal = Number(wireMatch[1]);
      if (Number.isFinite(mmVal) && mmVal >= 0.2 && mmVal <= 100) wireThicknessMm = mmVal;
    }
  }

  // 5. Connectivity (5G / 4G / Bluetooth / Type-C / USB-C)
  if (/\b5\s*g\b/i.test(clean) && (isElecCat || hasMobileNetworkContext(clean))) {
    connectivity = '5G';
  } else if (/\b4\s*g\b/i.test(clean) && (isElecCat || hasMobileNetworkContext(clean))) {
    connectivity = '4G';
  } else if (/\bbluetooth\b/i.test(clean)) {
    connectivity = 'Bluetooth';
  } else if (/\b(?:type[\s-]*c|usb[\s-]*c)\b/i.test(clean)) {
    connectivity = 'USB-C';
  }

  const hasAny = ramGb !== null || storageGb !== null || wattageW !== null || wireThicknessMm !== null || connectivity !== null || ambiguousCapacity;
  if (!hasAny) return null;

  return {
    ramGb,
    storageGb,
    wattageW,
    wireThicknessMm,
    connectivity,
    ambiguousCapacity
  };
}

function detectDistinctVariantQuantities(variants = []) {
  if (!Array.isArray(variants) || variants.length <= 1) return false;
  const qtyTokens = new Set();
  for (const v of variants) {
    const label = String(v?.label || '').trim().toLowerCase();
    const m = label.match(/\b(\d+(?:\.\d+)?)\s*(ml|l|litre|liter|g|gm|gram|grams|kg|pcs|pieces)\b/i);
    if (m) {
      const unitLow = m[2].toLowerCase().startsWith('l') ? 'l' : m[2].toLowerCase().startsWith('g') ? 'g' : m[2].toLowerCase();
      qtyTokens.add(`${Number(m[1])}${unitLow}`);
    }
  }
  return qtyTokens.size > 1;
}

function extractProductAttributes(productOrNormalized) {
  const rawObj = productOrNormalized && !('normName' in productOrNormalized) ? productOrNormalized : {};
  const norm = productOrNormalized && 'normName' in productOrNormalized
    ? productOrNormalized
    : normalizeProductInput(productOrNormalized);

  const combinedRaw = [norm.rawName, norm.rawUnit, norm.rawDescription]
    .filter(Boolean)
    .join(' ')
    .normalize('NFKC');

  const nameAndUnitRaw = [norm.rawName, norm.rawUnit].filter(Boolean).join(' ').normalize('NFKC');
  const attributes = [];
  const seenKeys = new Set();
  const evidence = [];

  const addAttr = (key, value, sourceEvidence) => {
    if (seenKeys.has(key) || attributes.length >= 12) return;
    seenKeys.add(key);
    attributes.push({ key, value: String(value).slice(0, 80) });
    evidence.push({ key, value: String(value), match: sourceEvidence });
  };

  // Detect conflicting multi-variant quantities before persisting product-level pack size
  const variantQuantityConflict = detectDistinctVariantQuantities(rawObj.variants);

  if (!variantQuantityConflict) {
    // 1. Multipacks: "2 x 500ml", "6 x 100g", "4 x 250 ml" (preserve per-unit & total separately!)
    const multipackRx = /\b(\d{1,3})\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(ml|l|litre|liter|g|gm|gram|grams|kg|pcs|pieces)\b/i;
    const multiMatch = nameAndUnitRaw.match(multipackRx);
    if (multiMatch) {
      const count = Number(multiMatch[1]);
      const eachVal = Number(multiMatch[2]);
      const rawUnit = multiMatch[3].toLowerCase();
      addAttr('pack_multipack_count', String(count), multiMatch[0]);
      if (rawUnit === 'ml' || rawUnit.startsWith('l')) {
        const isLitre = rawUnit.startsWith('l');
        addAttr('pack_unit_volume', formatVolume(eachVal, rawUnit), multiMatch[0]);
        const totalMl = isLitre ? count * eachVal * 1000 : count * eachVal;
        addAttr('pack_total_volume', totalMl >= 1000 && totalMl % 1000 === 0 ? `${totalMl / 1000}L` : `${Math.round(totalMl * 100) / 100}ml`, multiMatch[0]);
      } else if (rawUnit === 'kg' || rawUnit.startsWith('g')) {
        const isKg = rawUnit === 'kg';
        addAttr('pack_unit_weight', formatWeight(eachVal, rawUnit), multiMatch[0]);
        const totalG = isKg ? count * eachVal * 1000 : count * eachVal;
        addAttr('pack_total_weight', totalG >= 1000 && totalG % 1000 === 0 ? `${totalG / 1000}kg` : `${Math.round(totalG * 100) / 100}g`, multiMatch[0]);
      }
    } else {
      // 2. Single pack volume (strictly requires ml / L unit; exclude currency & SPF)
      const volRx = /(?:^|[\s(,])(\d+(?:\.\d+)?)\s*(ml|l|litre|litres|liter|liters)(?=$|[\s).,/+])/gi;
      for (const m of nameAndUnitRaw.matchAll(volRx)) {
        if (hasCurrencyBeforeMatch(nameAndUnitRaw, m.index)) continue;
        const val = Number(m[1]);
        if (Number.isFinite(val) && val > 0 && val <= 10000) {
          addAttr('pack_volume', formatVolume(val, m[2]), m[0].trim());
          break;
        }
      }

      // 3. Single pack weight (strictly requires g / gm / gram / kg unit)
      const wtRx = /(?:^|[\s(,])(\d+(?:\.\d+)?)\s*(kg|gm|grams|gram|g)(?=$|[\s).,/+])/gi;
      const isElecOrMobile = norm.normCategory.includes('electronic') || hasMobileNetworkContext(`${norm.normName} ${norm.normUnit}`);
      for (const m of nameAndUnitRaw.matchAll(wtRx)) {
        if (hasCurrencyBeforeMatch(nameAndUnitRaw, m.index)) continue;
        const unitLow = m[2].toLowerCase();
        // Guard against 5G / 4G mobile specs or Electronics category matching "grams"
        if (unitLow === 'g' && isElecOrMobile) continue;
        const val = Number(m[1]);
        if (Number.isFinite(val) && val > 0 && val <= 50000) {
          addAttr('pack_weight', formatWeight(val, unitLow), m[0].trim());
          break;
        }
      }

      // 4. Explicit pack count: "Pack of 6", "34 pcs", "34s", "10 tablets"
      const packOfMatch = nameAndUnitRaw.match(/\bpack\s+of\s+(\d{1,4})\b/i);
      if (packOfMatch && Number(packOfMatch[1]) > 0) {
        addAttr('pack_count', String(Number(packOfMatch[1])), packOfMatch[0]);
      } else {
        const countUnitMatch = nameAndUnitRaw.match(/(?:^|[\s(,])(\d{1,4})\s*(pcs|pieces|tablets|tabs|capsules|caps|wipes|diapers|pads|sachets|sheets)(?=$|[\s).,/+])/i);
        if (countUnitMatch && !hasCurrencyBeforeMatch(nameAndUnitRaw, countUnitMatch.index)) {
          addAttr('pack_count', String(Number(countUnitMatch[1])), countUnitMatch[0].trim());
        }
      }
    }
  }

  // 5. Explicit SPF (strictly distinct from weight/volume)
  const spfMatch = combinedRaw.match(/\bspf[\s\-:]*(\d{1,3})\+?(?=$|[\s).,/+])/i);
  if (spfMatch && Number(spfMatch[1]) >= 5 && Number(spfMatch[1]) <= 100) {
    addAttr('spf', String(Number(spfMatch[1])), spfMatch[0]);
  }

  // 6. Strict dietary/formulation claims (NEVER inferred from "low sugar" or "mild fragrance")
  const normCombined = [norm.normName, norm.normDescription].filter(Boolean).join(' ');
  if (
    containsPhraseWithBoundary(normCombined, 'sugar free') ||
    containsPhraseWithBoundary(normCombined, 'zero sugar') ||
    containsPhraseWithBoundary(normCombined, 'no added sugar')
  ) {
    addAttr('sugar_free', 'true', 'explicit sugar-free phrase');
  }

  if (containsPhraseWithBoundary(normCombined, 'unsweetened')) {
    addAttr('unsweetened', 'true', 'unsweetened');
  }

  if (
    containsPhraseWithBoundary(normCombined, 'fragrance free') ||
    containsPhraseWithBoundary(normCombined, 'unscented') ||
    containsPhraseWithBoundary(normCombined, 'zero fragrance')
  ) {
    addAttr('fragrance_free', 'true', 'explicit fragrance-free/unscented phrase');
  }

  // 7. Electronics hardware & connectivity attributes (strictly guarded against grocery confusion)
  const elecTexts = [rawObj.name || '', rawObj.unit || '', rawObj.description || ''];
  const optionRams = new Set();
  const optionStorages = new Set();
  let connectivityVal = null;
  let wattageVal = null;
  let wireMmVal = null;

  const inspectElec = (txt) => {
    const parsed = parseElectronicsOptionSpecs(txt, rawObj.category || '');
    if (!parsed) return;
    if (parsed.ramGb !== null) optionRams.add(parsed.ramGb);
    if (parsed.storageGb !== null) optionStorages.add(parsed.storageGb);
    if (parsed.connectivity && !connectivityVal) connectivityVal = parsed.connectivity;
    if (parsed.wattageW !== null && wattageVal === null) wattageVal = parsed.wattageW;
    if (parsed.wireThicknessMm !== null && wireMmVal === null) wireMmVal = parsed.wireThicknessMm;
  };
  for (const t of elecTexts) inspectElec(t);
  if (Array.isArray(rawObj.variants)) {
    for (const v of rawObj.variants) {
      if (v && v.label) inspectElec(String(v.label));
    }
  }

  if (optionRams.size === 1) {
    const [r] = Array.from(optionRams);
    addAttr('ram_gb', `${r}GB`, `${r}GB RAM`);
  }
  if (optionStorages.size === 1) {
    const [s] = Array.from(optionStorages);
    addAttr('storage_gb', s >= 1024 ? `${s / 1024}TB` : `${s}GB`, `${s}GB storage`);
  }
  if (wattageVal !== null) addAttr('wattage_w', `${wattageVal}W`, `${wattageVal}W`);
  if (wireMmVal !== null) addAttr('wire_thickness_mm', `${wireMmVal}mm`, `${wireMmVal}mm`);
  if (connectivityVal) addAttr('connectivity', connectivityVal, connectivityVal);

  return {
    attributes,
    evidence,
    variantQuantityConflict
  };
}

module.exports = {
  extractProductAttributes,
  detectDistinctVariantQuantities,
  parseElectronicsOptionSpecs
};
