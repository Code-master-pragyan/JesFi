'use strict';

/**
 * Joint Purchasable Variant & Integer-Paise Hard Constraint Evaluator (Phase 2B.4)
 *
 * Strictly aligned with `backend/src/routes/orders.js` pricing & stock semantics:
 * - Price precedence: matchedVariant.price -> matchedColor.price -> (retailPrice ?? price).
 * - Never reads wholesalePrice, costPrice, or margins.
 * - Never generates Cartesian combinations across unrelated variants and colorVariants.
 * - Uses integer paise (`Math.round(price * 100)`) to avoid floating-point drift.
 * - When BOTH priceConstraint and quantityConstraint exist, at least ONE single in-stock
 *   purchasable option MUST satisfy BOTH constraints simultaneously.
 */

const { parseElectronicsOptionSpecs } = require('../enrichment/attributeExtractor');

function toPaise(rupees) {
  return Math.round(Number(rupees) * 100);
}

function resolveOptionElectronicsSpecs(rawLabel, product) {
  const cat = product?.category || '';
  const baseText = `${product?.name || ''} ${product?.unit || ''}`;
  const baseSpecs = parseElectronicsOptionSpecs(baseText, cat);

  if (rawLabel) {
    const labelSpecs = parseElectronicsOptionSpecs(String(rawLabel), cat);
    if (!labelSpecs && !baseSpecs) return null;
    if (labelSpecs && labelSpecs.ambiguousCapacity) {
      return labelSpecs;
    }
    const merged = {
      ramGb: labelSpecs ? labelSpecs.ramGb : null,
      storageGb: labelSpecs ? labelSpecs.storageGb : null,
      wattageW: (labelSpecs && labelSpecs.wattageW !== null) ? labelSpecs.wattageW : (baseSpecs ? baseSpecs.wattageW : null),
      wireThicknessMm: (labelSpecs && labelSpecs.wireThicknessMm !== null) ? labelSpecs.wireThicknessMm : (baseSpecs ? baseSpecs.wireThicknessMm : null),
      connectivity: (labelSpecs && labelSpecs.connectivity !== null) ? labelSpecs.connectivity : (baseSpecs ? baseSpecs.connectivity : null),
      ambiguousCapacity: false
    };
    const hasAny = merged.ramGb !== null || merged.storageGb !== null || merged.wattageW !== null || merged.wireThicknessMm !== null || merged.connectivity !== null;
    return hasAny ? merged : null;
  }

  return baseSpecs;
}

/**
 * Extracts canonical volume (ml), weight (g), or count from an option label/unit/name.
 * Returns null if label is missing or non-quantitative ("Jumbo Pack", "Regular").
 */
function parseOptionQuantity(text) {
  if (!text || typeof text !== 'string') return null;
  const clean = text.trim().toLowerCase();

  // Multipack pattern first: "2 x 500ml", "4x70g"
  const multi = clean.match(/\b(\d{1,3})\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(ml|millilitre|millilitres|l|litre|litres|liter|liters|kg|kilogram|kilograms|gm|grams|gram|g|pcs|pieces|piece)\b/i);
  if (multi) {
    const count = Number(multi[1]);
    const val = Number(multi[2]);
    const u = multi[3].toLowerCase();
    if (count > 0 && val > 0) {
      if (u === 'kg' || u.startsWith('kilo')) {
        return { dimension: 'weight', canonicalGrams: Math.round(count * val * 1000), multipackCount: count, unitGrams: Math.round(val * 1000) };
      }
      if (u === 'g' || u === 'gm' || u.startsWith('gram')) {
        return { dimension: 'weight', canonicalGrams: Math.round(count * val), multipackCount: count, unitGrams: Math.round(val) };
      }
      if (u === 'l' || u.startsWith('lit')) {
        return { dimension: 'volume', canonicalMl: Math.round(count * val * 1000), multipackCount: count, unitMl: Math.round(val * 1000) };
      }
      if (u === 'ml' || u.startsWith('milli')) {
        return { dimension: 'volume', canonicalMl: Math.round(count * val), multipackCount: count, unitMl: Math.round(val) };
      }
      return { dimension: 'count', totalCount: count * val, multipackCount: count };
    }
  }

  // Single weight/volume pattern
  const single = clean.match(/\b(\d+(?:\.\d+)?)\s*(kg|kilogram|kilograms|gm|grams|gram|g|ml|millilitre|millilitres|l|litre|litres|liter|liters)\b/i);
  if (single) {
    const val = Number(single[1]);
    const u = single[2].toLowerCase();
    if (val > 0) {
      if (u === 'kg' || u.startsWith('kilo')) return { dimension: 'weight', canonicalGrams: Math.round(val * 1000) };
      if (u === 'g' || u === 'gm' || u.startsWith('gram')) return { dimension: 'weight', canonicalGrams: Math.round(val) };
      if (u === 'l' || u.startsWith('lit')) return { dimension: 'volume', canonicalMl: Math.round(val * 1000) };
      if (u === 'ml' || u.startsWith('milli')) return { dimension: 'volume', canonicalMl: Math.round(val) };
    }
  }

  // Count patterns: "pack of 6", "6 pcs"
  const packOf = clean.match(/\bpack\s+of\s+(\d{1,4})\b/i);
  if (packOf) {
    const n = Number(packOf[1]);
    if (n > 0) return { dimension: 'count', totalCount: n };
  }
  const pcs = clean.match(/\b(\d{1,4})\s*(?:pcs|pieces|piece|bags|pads|diapers|tablets|tabs|sachets|sheets|pack|packs)\b/i);
  if (pcs) {
    const n = Number(pcs[1]);
    if (n > 0) return { dimension: 'count', totalCount: n };
  }

  return null;
}

/**
 * Enumerates genuinely purchasable checkout options according to `orders.js`.
 */
function buildPurchasableOptions(product) {
  const options = [];
  if (!product || product.isAvailable === false || !Number.isFinite(Number(product.stock)) || Number(product.stock) <= 0) {
    return options;
  }

  const baseStock = Number(product.stock);
  const basePrice = product.retailPrice !== undefined && product.retailPrice !== null
    ? Number(product.retailPrice)
    : Number(product.price);
  const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
  const hasColors = Array.isArray(product.colorVariants) && product.colorVariants.length > 0;

  if (hasColors) {
    const resolvedDefaultColor = (product.defaultColorName && String(product.defaultColorName).trim()) || '';
    // 1. Default color option(s)
    if (hasVariants) {
      for (let vIdx = 0; vIdx < product.variants.length; vIdx += 1) {
        const v = product.variants[vIdx];
        if (!v || !v.label) continue;
        const p = Number(v.price);
        const s = v.stock !== undefined && v.stock !== null ? Number(v.stock) : baseStock;
        options.push({
          optionType: 'default_color_variant',
          variantIndex: vIdx,
          variantId: v._id ? String(v._id) : null,
          colorVariantIndex: -1,
          colorVariantId: null,
          colorName: resolvedDefaultColor || 'Standard',
          hasExplicitDefaultColor: Boolean(resolvedDefaultColor),
          variantLabel: String(v.label).trim(),
          rawVariantLabel: String(v.label).trim(),
          price: p,
          originalPrice: v.originalPrice !== undefined && v.originalPrice !== null ? Number(v.originalPrice) : (product.originalPrice ?? null),
          pricePaise: toPaise(p),
          stock: s,
          parsedQty: parseOptionQuantity(String(v.label)),
          parsedElecSpecs: resolveOptionElectronicsSpecs(String(v.label), product)
        });
      }
    } else if (Number.isFinite(basePrice)) {
      options.push({
        optionType: 'default_color_base',
        variantIndex: null,
        variantId: null,
        colorVariantIndex: -1,
        colorVariantId: null,
        colorName: resolvedDefaultColor || 'Standard',
        hasExplicitDefaultColor: Boolean(resolvedDefaultColor),
        variantLabel: product.unit || '1 unit',
        rawVariantLabel: null,
        price: basePrice,
        originalPrice: product.originalPrice ?? null,
        pricePaise: toPaise(basePrice),
        stock: baseStock,
        parsedQty: parseOptionQuantity(product.unit || '') || parseOptionQuantity(product.name || ''),
        parsedElecSpecs: resolveOptionElectronicsSpecs(null, product)
      });
    }

    // 2. Explicit colorVariants and their own nested variants (NO Cartesian cross with base variants)
    for (let cvIdx = 0; cvIdx < product.colorVariants.length; cvIdx += 1) {
      const cv = product.colorVariants[cvIdx];
      if (!cv || !cv.colorName) continue;
      const cvStock = cv.stock !== undefined && cv.stock !== null ? Number(cv.stock) : baseStock;
      const cvPrice = Number(cv.price);
      if (Array.isArray(cv.variants) && cv.variants.length > 0) {
        for (let vIdx = 0; vIdx < cv.variants.length; vIdx += 1) {
          const v = cv.variants[vIdx];
          if (!v || !v.label) continue;
          const p = v.price !== undefined && v.price !== null ? Number(v.price) : cvPrice;
          const s = v.stock !== undefined && v.stock !== null ? Number(v.stock) : cvStock;
          options.push({
            optionType: 'color_sub_variant',
            variantIndex: vIdx,
            variantId: v._id ? String(v._id) : null,
            colorVariantIndex: cvIdx,
            colorVariantId: cv._id ? String(cv._id) : null,
            colorName: String(cv.colorName).trim(),
            variantLabel: `${String(cv.colorName).trim()} / ${String(v.label).trim()}`,
            rawVariantLabel: String(v.label).trim(),
            price: p,
            originalPrice: v.originalPrice !== undefined && v.originalPrice !== null ? Number(v.originalPrice) : (cv.originalPrice ?? null),
            pricePaise: toPaise(p),
            stock: s,
            parsedQty: parseOptionQuantity(String(v.label)),
            parsedElecSpecs: resolveOptionElectronicsSpecs(String(v.label), product)
          });
        }
      } else if (Number.isFinite(cvPrice)) {
        options.push({
          optionType: 'color_variant',
          variantIndex: null,
          variantId: null,
          colorVariantIndex: cvIdx,
          colorVariantId: cv._id ? String(cv._id) : null,
          colorName: String(cv.colorName).trim(),
          variantLabel: `${String(cv.colorName).trim()} (${product.unit || '1 unit'})`,
          rawVariantLabel: null,
          price: cvPrice,
          originalPrice: cv.originalPrice !== undefined && cv.originalPrice !== null ? Number(cv.originalPrice) : (product.originalPrice ?? null),
          pricePaise: toPaise(cvPrice),
          stock: cvStock,
          parsedQty: parseOptionQuantity(product.unit || '') || parseOptionQuantity(product.name || ''),
          parsedElecSpecs: resolveOptionElectronicsSpecs(null, product)
        });
      }
    }
    return options;
  }

  if (hasVariants) {
    for (let vIdx = 0; vIdx < product.variants.length; vIdx += 1) {
      const v = product.variants[vIdx];
      if (!v || !v.label) continue;
      const p = Number(v.price);
      const s = v.stock !== undefined && v.stock !== null ? Number(v.stock) : baseStock;
      options.push({
        optionType: 'size_variant',
        variantIndex: vIdx,
        variantId: v._id ? String(v._id) : null,
        colorVariantIndex: null,
        colorVariantId: null,
        colorName: product.defaultColorName ? String(product.defaultColorName).trim() : '',
        variantLabel: String(v.label).trim(),
        rawVariantLabel: String(v.label).trim(),
        price: p,
        originalPrice: v.originalPrice !== undefined && v.originalPrice !== null ? Number(v.originalPrice) : (product.originalPrice ?? null),
        pricePaise: toPaise(p),
        stock: s,
        parsedQty: parseOptionQuantity(String(v.label)),
        parsedElecSpecs: resolveOptionElectronicsSpecs(String(v.label), product)
      });
    }
    return options;
  }

  if (Number.isFinite(basePrice)) {
    const unitQty = parseOptionQuantity(product.unit || '');
    const nameQty = unitQty ? null : parseOptionQuantity(product.name || '');
    options.push({
      optionType: 'base_sku',
      variantIndex: null,
      variantId: null,
      colorVariantIndex: null,
      colorVariantId: null,
      colorName: '',
      variantLabel: product.unit ? `base:${product.unit}` : 'base',
      rawVariantLabel: null,
      price: basePrice,
      originalPrice: product.originalPrice ?? null,
      pricePaise: toPaise(basePrice),
      stock: baseStock,
      parsedQty: unitQty || nameQty,
      parsedElecSpecs: resolveOptionElectronicsSpecs(null, product)
    });
  }

  return options;
}

function optionMatchesPrice(option, priceConstraint) {
  if (!priceConstraint) return true;
  if (!Number.isFinite(option.price) || option.pricePaise < 0) return false;

  const minP = priceConstraint.minPaise !== null && priceConstraint.minPaise !== undefined
    ? priceConstraint.minPaise
    : (priceConstraint.min !== null ? toPaise(priceConstraint.min) : null);
  const maxP = priceConstraint.maxPaise !== null && priceConstraint.maxPaise !== undefined
    ? priceConstraint.maxPaise
    : (priceConstraint.max !== null ? toPaise(priceConstraint.max) : null);

  if (minP !== null) {
    if (priceConstraint.minInclusive ? option.pricePaise < minP : option.pricePaise <= minP) return false;
  }
  if (maxP !== null) {
    if (priceConstraint.maxInclusive ? option.pricePaise > maxP : option.pricePaise >= maxP) return false;
  }
  return true;
}

function optionMatchesQuantity(option, qc) {
  if (!qc) return true;
  const parsed = option.parsedQty;
  if (!parsed || parsed.dimension !== qc.dimension) return false;

  if (qc.isMultipack) {
    // Allow exact multipack total match or identical multipack structure
    if (qc.dimension === 'volume' && parsed.canonicalMl !== undefined) {
      return Math.abs(parsed.canonicalMl - qc.canonicalMl) <= 1;
    }
    if (qc.dimension === 'weight' && parsed.canonicalGrams !== undefined) {
      return Math.abs(parsed.canonicalGrams - qc.canonicalGrams) <= 1;
    }
    if (qc.dimension === 'count' && parsed.totalCount !== undefined) {
      return parsed.totalCount === qc.totalCount;
    }
    return false;
  }

  if (qc.dimension === 'volume') {
    return parsed.canonicalMl !== undefined && Math.abs(parsed.canonicalMl - qc.canonicalMl) <= 1;
  }
  if (qc.dimension === 'weight') {
    return parsed.canonicalGrams !== undefined && Math.abs(parsed.canonicalGrams - qc.canonicalGrams) <= 1;
  }
  if (qc.dimension === 'count') {
    return parsed.totalCount !== undefined && parsed.totalCount === qc.totalCount;
  }
  return false;
}

/**
 * Evaluates hard price, quantity, electronics spec, stock, and joint-variant constraints.
 */
function optionMatchesElectronics(opt, ec) {
  if (!ec) return true;
  const specs = opt.parsedElecSpecs;
  if (!specs || specs.ambiguousCapacity) return false;
  if (ec.ramGb !== null && specs.ramGb !== ec.ramGb) return false;
  if (ec.storageGb !== null && specs.storageGb !== ec.storageGb) return false;
  if (ec.wattageW !== null && (specs.wattageW === null || Math.abs(specs.wattageW - ec.wattageW) > 0.01)) return false;
  if (ec.wireThicknessMm !== null && (specs.wireThicknessMm === null || Math.abs(specs.wireThicknessMm - ec.wireThicknessMm) > 0.01)) return false;
  if (ec.connectivity !== null && specs.connectivity !== ec.connectivity) return false;
  return true;
}

function evaluateVariantConstraints(product, frame) {
  const pc = frame?.priceConstraint || null;
  const qc = frame?.quantityConstraint || null;
  const ec = frame?.electronicsConstraint || null;

  const options = buildPurchasableOptions(product);
  const inStockOptions = options.filter((o) => Number.isFinite(o.stock) && o.stock > 0 && Number.isFinite(o.price));

  if (inStockOptions.length === 0) {
    return {
      passed: false,
      matchingOptions: [],
      bestOption: null,
      effectiveMinPrice: Number(product?.retailPrice ?? product?.price ?? 0),
      reason: 'no_in_stock_purchasable_option'
    };
  }

  if (!pc && !qc && !ec) {
    const cheapest = [...inStockOptions].sort((a, b) => a.pricePaise - b.pricePaise)[0];
    return {
      passed: true,
      matchingOptions: inStockOptions,
      bestOption: cheapest,
      effectiveMinPrice: cheapest.price,
      reason: 'unconstrained_in_stock'
    };
  }

  const matching = inStockOptions.filter(
    (opt) => optionMatchesPrice(opt, pc) && optionMatchesQuantity(opt, qc) && optionMatchesElectronics(opt, ec)
  );

  if (matching.length === 0) {
    let reason = 'no_in_stock_variant_satisfies_price';
    if (pc && (qc || ec)) reason = 'no_single_in_stock_variant_satisfies_both_constraints';
    else if (ec) reason = 'no_in_stock_variant_satisfies_electronics_specs';
    else if (qc) reason = 'no_in_stock_variant_satisfies_quantity';
    return {
      passed: false,
      matchingOptions: [],
      bestOption: null,
      effectiveMinPrice: Math.min(...inStockOptions.map((o) => o.price)),
      reason
    };
  }

  matching.sort((a, b) => a.pricePaise - b.pricePaise);
  return {
    passed: true,
    matchingOptions: matching,
    bestOption: matching[0],
    effectiveMinPrice: matching[0].price,
    reason: pc && (qc || ec) ? 'joint_variant_and_price_satisfied' : 'variant_constraint_satisfied'
  };
}

function toPublicQuantitySummary(parsedQty) {
  if (!parsedQty || typeof parsedQty !== 'object') return null;
  if (parsedQty.dimension === 'volume' && Number.isFinite(parsedQty.canonicalMl)) {
    return { value: parsedQty.canonicalMl, unit: 'ml' };
  }
  if (parsedQty.dimension === 'weight' && Number.isFinite(parsedQty.canonicalGrams)) {
    return { value: parsedQty.canonicalGrams, unit: 'g' };
  }
  if (parsedQty.dimension === 'count' && Number.isFinite(parsedQty.totalCount)) {
    return { value: parsedQty.totalCount, unit: 'count' };
  }
  return null;
}

/**
 * Formats non-sensitive query-specific `searchMatchMeta` strictly from a freshly hydrated
 * Product document and its passing `evaluateVariantConstraints()` result.
 * Never fabricates IDs, never reads wholesale/internal fields, and never alters base fields.
 */
function buildSearchMatchMeta(hydratedProduct, frame, variantEval) {
  if (!variantEval || !variantEval.passed || !variantEval.bestOption || !hydratedProduct) {
    return null;
  }
  const opt = variantEval.bestOption;
  let matchedSelectionType = 'base';
  if (opt.optionType === 'size_variant') matchedSelectionType = 'variant';
  else if (opt.optionType === 'color_variant' || opt.optionType === 'default_color_base') matchedSelectionType = 'color';
  else if (opt.optionType === 'color_sub_variant' || opt.optionType === 'default_color_variant') matchedSelectionType = 'color_variant';

  const hasColor = Boolean(opt.colorName) && (
    opt.optionType === 'color_variant' ||
    opt.optionType === 'color_sub_variant' ||
    opt.optionType === 'default_color_variant' ||
    opt.optionType === 'default_color_base'
  );

  const meta = {
    matchedSelectionType,
    matchedVariantIndex: opt.variantIndex !== undefined ? opt.variantIndex : null,
    ...(opt.variantId ? { matchedVariantId: opt.variantId } : {}),
    matchedVariantLabel: opt.rawVariantLabel || null,
    matchedColorVariantIndex: opt.colorVariantIndex !== undefined ? opt.colorVariantIndex : null,
    ...(opt.colorVariantId ? { matchedColorVariantId: opt.colorVariantId } : {}),
    matchedColorName: hasColor ? opt.colorName : null,
    matchedPrice: Number(opt.price),
    ...(opt.originalPrice !== null && opt.originalPrice !== undefined && Number(opt.originalPrice) > Number(opt.price)
      ? { matchedOriginalPrice: Number(opt.originalPrice) }
      : {}),
    matchedUnit: opt.rawVariantLabel || hydratedProduct.unit || '1 unit',
    matchedQuantity: toPublicQuantitySummary(opt.parsedQty),
    constraintMatched: Boolean(frame?.priceConstraint || frame?.quantityConstraint || frame?.electronicsConstraint)
  };
  return meta;
}

module.exports = {
  buildPurchasableOptions,
  parseOptionQuantity,
  optionMatchesPrice,
  optionMatchesQuantity,
  optionMatchesElectronics,
  evaluateVariantConstraints,
  buildSearchMatchMeta
};
