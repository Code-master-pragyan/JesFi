/**
 * Matched Search Selection & Variant Compatibility Utilities (Phase 2C.3)
 *
 * - Safely validates optional `searchMatchMeta` from advanced search responses without trusting
 *   stale, malformed, negative-price, out-of-stock, or fabricated selections.
 * - Backward-compatible: responses lacking `searchMatchMeta` degrade to existing base product
 *   pricing, unit display, and cart identity.
 * - Reuses existing JesFi cart identity semantics (`productId + colorName + variantLabel`).
 */

export type SearchMatchSelectionType = 'base' | 'variant' | 'color' | 'color_variant';

export interface SearchMatchQuantity {
  value: number;
  unit: 'ml' | 'g' | 'count';
}

export interface SearchMatchMeta {
  matchedSelectionType: SearchMatchSelectionType;
  matchedVariantIndex?: number | null;
  matchedVariantId?: string | null;
  matchedVariantLabel?: string | null;
  matchedColorVariantIndex?: number | null;
  matchedColorVariantId?: string | null;
  matchedColorName?: string | null;
  matchedPrice: number;
  matchedOriginalPrice?: number | null;
  matchedUnit?: string;
  matchedQuantity?: SearchMatchQuantity | null;
  constraintMatched?: boolean;
}

export interface VariantOptionLike {
  _id?: string;
  id?: string;
  label: string;
  price: number;
  originalPrice?: number | null;
  stock?: number | null;
}

export interface ColorOptionLike {
  _id?: string;
  id?: string;
  colorName: string;
  images?: string[];
  price: number;
  originalPrice?: number | null;
  stock?: number | null;
  variants?: VariantOptionLike[];
}

export interface ProductLikeForMatch {
  id?: string;
  _id?: string;
  productId?: string;
  name?: string;
  unit?: string;
  price: number;
  originalPrice?: number | null;
  stock?: number;
  isAvailable?: boolean;
  image?: string;
  imageUrl?: string;
  images?: string[];
  defaultColorName?: string;
  variants?: VariantOptionLike[];
  colorVariants?: ColorOptionLike[];
  searchMatchMeta?: SearchMatchMeta | null;
}

export interface ResolvedCardPresentation {
  displayPrice: number;
  displayOriginalPrice: number | null;
  displayUnit: string;
  displayColorName: string | null;
  isMatchedSelection: boolean;
  showMatchBadge: boolean;
  cartVariantLabel: string;
  cartColorName: string;
  cartItemKey: string;
  effectiveStock: number | undefined;
  isOutOfStock: boolean;
  imageUri: string;
}

export interface ResolvedDetailInitialSelection {
  colorIndex: number;
  variantIndex: number;
  preselectedFromSearch: boolean;
  selectionUnavailableNotice: string | null;
  requiresManualSelection: boolean;
}

export const SEARCH_CAPABILITY_HEADER = 'X-JesFi-Search-Contract';
export const CURRENT_SEARCH_CONTRACT_VERSION = '2c3';

export const SEARCH_BUDGET_USER_MESSAGE =
  'This search is taking longer than expected. Try a more specific search or retry.';

export const SEARCH_BUSY_USER_MESSAGE =
  'Search is temporarily busy right now. Please wait a moment and retry.';

export function isSearchBudgetError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { code?: unknown; data?: { code?: unknown } };
  const code = candidate.code ?? candidate.data?.code;
  return code === 'SEARCH_RESOURCE_BUDGET_EXCEEDED';
}

export function isSearchTemporarilyBusyError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { code?: unknown; data?: { code?: unknown } };
  const code = candidate.code ?? candidate.data?.code;
  return code === 'SEARCH_TEMPORARILY_BUSY';
}

export function isResourceBudgetExceededError(err: unknown): boolean {
  return isSearchBudgetError(err) || isSearchTemporarilyBusyError(err);
}

export function buildCartQuantityKey(
  productId: string,
  colorName?: string | null,
  variantLabel?: string | null
): string {
  const c = (colorName || '').trim();
  const v = (variantLabel || '').trim();
  if (c || v) {
    return `${productId}::${c}::${v}`;
  }
  return productId;
}

export function lookupCartQuantity(
  cartQuantities: Record<string, number> | undefined,
  product: ProductLikeForMatch,
  presentation?: ResolvedCardPresentation
): number {
  if (!cartQuantities) return 0;
  const pid = String(product.id || product._id || product.productId || '');
  if (!pid) return 0;

  const hasTypedMapKeys =
    cartQuantities[`${pid}::BASE`] !== undefined ||
    cartQuantities[`${pid}::VARIANT_TOTAL`] !== undefined;

  if (presentation && (presentation.cartColorName || presentation.cartVariantLabel)) {
    const exactKey = buildCartQuantityKey(pid, presentation.cartColorName, presentation.cartVariantLabel);
    if (cartQuantities[exactKey] !== undefined) return cartQuantities[exactKey];
    if (!hasTypedMapKeys && !presentation.cartColorName && presentation.cartVariantLabel) {
      const legacyVarKey = `${pid}::${presentation.cartVariantLabel}`;
      if (cartQuantities[legacyVarKey] !== undefined) return cartQuantities[legacyVarKey];
    }
    return 0;
  }

  // Base-SKU card lookup: never leak variant-only quantities onto the base product presentation
  if (cartQuantities[`${pid}::BASE`] !== undefined) {
    return cartQuantities[`${pid}::BASE`];
  }
  if (hasTypedMapKeys) {
    return 0;
  }

  return cartQuantities[pid] || 0;
}

/**
 * Validates and normalizes `searchMatchMeta` strictly against the accompanying product
 * document so malformed, cross-product, or unavailable matches never leak into card/cart UI.
 */
export function parseValidSearchMatchMeta(
  raw: unknown,
  product: ProductLikeForMatch
): SearchMatchMeta | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;

  const selType = r.matchedSelectionType;
  if (selType !== 'base' && selType !== 'variant' && selType !== 'color' && selType !== 'color_variant') {
    return null;
  }

  const matchedPrice = Number(r.matchedPrice);
  if (!Number.isFinite(matchedPrice) || matchedPrice < 0) return null;

  const baseAvailable = product.isAvailable !== false && (product.stock === undefined || product.stock > 0);
  if (!baseAvailable) return null;

  const variants = Array.isArray(product.variants) ? product.variants : [];
  const colors = Array.isArray(product.colorVariants) ? product.colorVariants : [];
  const matchedLabel = typeof r.matchedVariantLabel === 'string' && r.matchedVariantLabel.trim()
    ? r.matchedVariantLabel.trim()
    : null;
  const matchedColorName = typeof r.matchedColorName === 'string' && r.matchedColorName.trim()
    ? r.matchedColorName.trim()
    : null;
  const matchedVariantId = typeof r.matchedVariantId === 'string' && r.matchedVariantId.trim()
    ? r.matchedVariantId.trim()
    : null;
  const matchedColorId = typeof r.matchedColorVariantId === 'string' && r.matchedColorVariantId.trim()
    ? r.matchedColorVariantId.trim()
    : null;

  const rawOrig = r.matchedOriginalPrice !== undefined && r.matchedOriginalPrice !== null
    ? Number(r.matchedOriginalPrice)
    : null;
  const matchedOriginalPrice = rawOrig !== null && Number.isFinite(rawOrig) && rawOrig > matchedPrice
    ? rawOrig
    : null;

  let matchedQuantity: SearchMatchQuantity | null = null;
  if (r.matchedQuantity && typeof r.matchedQuantity === 'object' && !Array.isArray(r.matchedQuantity)) {
    const q = r.matchedQuantity as Record<string, unknown>;
    const qVal = Number(q.value);
    const qUnit = q.unit;
    if (Number.isFinite(qVal) && qVal > 0 && (qUnit === 'ml' || qUnit === 'g' || qUnit === 'count')) {
      matchedQuantity = { value: qVal, unit: qUnit };
    }
  }

  // Validate option against actual product variants/colorVariants when selection targets non-base
  if (selType === 'variant') {
    if (!matchedLabel || matchedColorName !== null || matchedColorId !== null) return null;
    if (r.matchedColorVariantIndex !== undefined && r.matchedColorVariantIndex !== null) return null;
    const resolvedVar = resolveVariantInPool(variants, matchedVariantId, matchedLabel, r.matchedVariantIndex, matchedPrice);
    if (!resolvedVar) return null;
    const actualPrice = Number(resolvedVar.item.price);
    if (!Number.isFinite(actualPrice) || Math.abs(actualPrice - matchedPrice) > 0.01) return null;
    const vStock = resolvedVar.stock !== undefined && resolvedVar.stock !== null ? Number(resolvedVar.stock) : product.stock;
    if (vStock !== undefined && vStock <= 0) return null;
    return {
      matchedSelectionType: selType,
      matchedVariantIndex: resolvedVar.index,
      matchedVariantId: resolvedVar.item._id ? String(resolvedVar.item._id) : matchedVariantId,
      matchedVariantLabel: resolvedVar.item.label,
      matchedColorVariantIndex: null,
      matchedColorVariantId: null,
      matchedColorName: null,
      matchedPrice: actualPrice,
      matchedOriginalPrice: resolvedVar.item.originalPrice ?? matchedOriginalPrice,
      matchedUnit: resolvedVar.item.label,
      matchedQuantity,
      constraintMatched: Boolean(r.constraintMatched)
    };
  }

  if (selType === 'color') {
    if (matchedLabel !== null || matchedVariantId !== null) return null;
    const defaultLabel = (product.defaultColorName && product.defaultColorName.trim()) || 'Standard';
    if (matchedColorName && matchedColorName.toLowerCase() === defaultLabel.toLowerCase() && Number(r.matchedColorVariantIndex) === -1) {
      const actualPrice = Number(product.price);
      if (!Number.isFinite(actualPrice) || Math.abs(actualPrice - matchedPrice) > 0.01) return null;
      return {
        matchedSelectionType: selType,
        matchedVariantIndex: null,
        matchedColorVariantIndex: -1,
        matchedColorName: defaultLabel,
        matchedPrice: actualPrice,
        matchedOriginalPrice: product.originalPrice ?? matchedOriginalPrice,
        matchedUnit: typeof r.matchedUnit === 'string' && r.matchedUnit.trim() ? r.matchedUnit.trim() : (product.unit || '1 unit'),
        matchedQuantity,
        constraintMatched: Boolean(r.constraintMatched)
      };
    }
    const resolvedColor = resolveColorInPool(colors, matchedColorId, matchedColorName, r.matchedColorVariantIndex, matchedPrice);
    if (!resolvedColor) return null;
    const actualPrice = Number(resolvedColor.item.price);
    if (!Number.isFinite(actualPrice) || Math.abs(actualPrice - matchedPrice) > 0.01) return null;
    const cStock = resolvedColor.item.stock !== undefined && resolvedColor.item.stock !== null
      ? Number(resolvedColor.item.stock)
      : product.stock;
    if (cStock !== undefined && cStock <= 0) return null;
    return {
      matchedSelectionType: selType,
      matchedVariantIndex: null,
      matchedColorVariantIndex: resolvedColor.index,
      matchedColorVariantId: resolvedColor.item._id ? String(resolvedColor.item._id) : matchedColorId,
      matchedColorName: resolvedColor.item.colorName,
      matchedPrice: actualPrice,
      matchedOriginalPrice: resolvedColor.item.originalPrice ?? matchedOriginalPrice,
      matchedUnit: typeof r.matchedUnit === 'string' && r.matchedUnit.trim() ? r.matchedUnit.trim() : (product.unit || '1 unit'),
      matchedQuantity,
      constraintMatched: Boolean(r.constraintMatched)
    };
  }

  if (selType === 'color_variant') {
    if (!matchedLabel) return null;
    const defaultLabel = (product.defaultColorName && product.defaultColorName.trim()) || 'Standard';
    const isDefaultSlot = Number(r.matchedColorVariantIndex) === -1 ||
      (matchedColorName !== null && matchedColorName.toLowerCase() === defaultLabel.toLowerCase());

    if (isDefaultSlot && variants.length > 0) {
      const resolvedVar = resolveVariantInPool(variants, matchedVariantId, matchedLabel, r.matchedVariantIndex, matchedPrice);
      if (!resolvedVar) return null;
      const actualPrice = Number(resolvedVar.item.price);
      if (!Number.isFinite(actualPrice) || Math.abs(actualPrice - matchedPrice) > 0.01) return null;
      const vStock = resolvedVar.stock !== undefined && resolvedVar.stock !== null ? Number(resolvedVar.stock) : product.stock;
      if (vStock !== undefined && vStock <= 0) return null;
      return {
        matchedSelectionType: selType,
        matchedVariantIndex: resolvedVar.index,
        matchedVariantId: resolvedVar.item._id ? String(resolvedVar.item._id) : matchedVariantId,
        matchedVariantLabel: resolvedVar.item.label,
        matchedColorVariantIndex: -1,
        matchedColorName: defaultLabel,
        matchedPrice: actualPrice,
        matchedOriginalPrice: resolvedVar.item.originalPrice ?? matchedOriginalPrice,
        matchedUnit: resolvedVar.item.label,
        matchedQuantity,
        constraintMatched: Boolean(r.constraintMatched)
      };
    }

    const resolvedColor = resolveColorInPool(colors, matchedColorId, matchedColorName, r.matchedColorVariantIndex);
    if (!resolvedColor) return null;
    const cStock = resolvedColor.item.stock !== undefined && resolvedColor.item.stock !== null
      ? Number(resolvedColor.item.stock)
      : product.stock;
    if (cStock !== undefined && cStock <= 0) return null;
    const subPool = Array.isArray(resolvedColor.item.variants) ? resolvedColor.item.variants : [];
    const resolvedVar = resolveVariantInPool(subPool, matchedVariantId, matchedLabel, r.matchedVariantIndex, matchedPrice);
    if (!resolvedVar) return null;
    const actualPrice = Number(resolvedVar.item.price);
    if (!Number.isFinite(actualPrice) || Math.abs(actualPrice - matchedPrice) > 0.01) return null;
    const subStock = resolvedVar.stock !== undefined && resolvedVar.stock !== null
      ? Number(resolvedVar.stock)
      : cStock;
    if (subStock !== undefined && subStock <= 0) return null;
    return {
      matchedSelectionType: selType,
      matchedVariantIndex: resolvedVar.index,
      matchedVariantId: resolvedVar.item._id ? String(resolvedVar.item._id) : matchedVariantId,
      matchedVariantLabel: resolvedVar.item.label,
      matchedColorVariantIndex: resolvedColor.index,
      matchedColorVariantId: resolvedColor.item._id ? String(resolvedColor.item._id) : matchedColorId,
      matchedColorName: resolvedColor.item.colorName,
      matchedPrice: actualPrice,
      matchedOriginalPrice: resolvedVar.item.originalPrice ?? matchedOriginalPrice,
      matchedUnit: resolvedVar.item.label,
      matchedQuantity,
      constraintMatched: Boolean(r.constraintMatched)
    };
  }

  // 'base': reject contradictory variant/color qualifiers and stale base price
  if (matchedLabel !== null || matchedColorName !== null || matchedVariantId !== null || matchedColorId !== null) {
    return null;
  }
  const actualBasePrice = Number(product.price);
  if (!Number.isFinite(actualBasePrice) || Math.abs(actualBasePrice - matchedPrice) > 0.01) {
    return null;
  }
  return {
    matchedSelectionType: 'base',
    matchedVariantIndex: null,
    matchedVariantId: null,
    matchedVariantLabel: null,
    matchedColorVariantIndex: null,
    matchedColorVariantId: null,
    matchedColorName: null,
    matchedPrice: actualBasePrice,
    matchedOriginalPrice: product.originalPrice ?? matchedOriginalPrice,
    matchedUnit: product.unit || '1 unit',
    matchedQuantity,
    constraintMatched: Boolean(r.constraintMatched)
  };
}

function resolveVariantInPool(
  pool: VariantOptionLike[],
  targetId: string | null,
  targetLabel: string | null,
  rawIndex: unknown,
  expectedPrice: number | null = null
): { index: number; item: VariantOptionLike; stock: number | null } | null {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  const cleanLabel = targetLabel ? targetLabel.trim().toLowerCase() : '';
  if (targetId) {
    const idxById = pool.findIndex((v) => v && (String(v._id || '') === targetId || String(v.id || '') === targetId));
    if (idxById >= 0) {
      const hit = pool[idxById];
      if (cleanLabel && String(hit.label || '').trim().toLowerCase() !== cleanLabel) {
        return null;
      }
      return { index: idxById, item: hit, stock: hit.stock ?? null };
    }
    return null;
  }
  if (!cleanLabel) return null;

  const matchingIndices: number[] = [];
  for (let i = 0; i < pool.length; i += 1) {
    const v = pool[i];
    if (v && String(v.label || '').trim().toLowerCase() === cleanLabel) {
      matchingIndices.push(i);
    }
  }
  if (matchingIndices.length === 0) return null;

  // Duplicate variant labels without stable ID: never guess index 0 if ambiguous
  if (matchingIndices.length > 1) {
    if (typeof rawIndex === 'number' && Number.isInteger(rawIndex) && matchingIndices.includes(rawIndex)) {
      const atIdx = pool[rawIndex];
      const priceMatches = expectedPrice === null || Math.abs(Number(atIdx.price) - expectedPrice) <= 0.01;
      const otherSamePrice = expectedPrice !== null && matchingIndices.some(
        (i) => i !== rawIndex && Math.abs(Number(pool[i].price) - expectedPrice) <= 0.01
      );
      if (priceMatches && !otherSamePrice) {
        return { index: rawIndex, item: atIdx, stock: atIdx.stock ?? null };
      }
    }
    if (expectedPrice !== null) {
      const byExactPrice = matchingIndices.filter((i) => Math.abs(Number(pool[i].price) - expectedPrice) <= 0.01);
      if (byExactPrice.length === 1) {
        const idx = byExactPrice[0];
        return { index: idx, item: pool[idx], stock: pool[idx].stock ?? null };
      }
    }
    return null;
  }

  const singleIdx = matchingIndices[0];
  return { index: singleIdx, item: pool[singleIdx], stock: pool[singleIdx].stock ?? null };
}

function resolveColorInPool(
  pool: ColorOptionLike[],
  targetId: string | null,
  targetName: string | null,
  rawIndex: unknown,
  expectedPrice: number | null = null
): { index: number; item: ColorOptionLike } | null {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  const cleanName = targetName ? targetName.trim().toLowerCase() : '';
  if (targetId) {
    const idxById = pool.findIndex((c) => c && (String(c._id || '') === targetId || String(c.id || '') === targetId));
    if (idxById >= 0) {
      const hit = pool[idxById];
      if (cleanName && String(hit.colorName || '').trim().toLowerCase() !== cleanName) {
        return null;
      }
      return { index: idxById, item: hit };
    }
    return null;
  }
  if (!cleanName) return null;

  const matchingIndices: number[] = [];
  for (let i = 0; i < pool.length; i += 1) {
    const c = pool[i];
    if (c && String(c.colorName || '').trim().toLowerCase() === cleanName) {
      matchingIndices.push(i);
    }
  }
  if (matchingIndices.length === 0) return null;

  if (matchingIndices.length > 1) {
    if (typeof rawIndex === 'number' && Number.isInteger(rawIndex) && matchingIndices.includes(rawIndex)) {
      const atIdx = pool[rawIndex];
      const priceMatches = expectedPrice === null || Math.abs(Number(atIdx.price) - expectedPrice) <= 0.01;
      if (priceMatches) return { index: rawIndex, item: atIdx };
    }
    return null;
  }

  const singleIdx = matchingIndices[0];
  return { index: singleIdx, item: pool[singleIdx] };
}

export function resolveProductCardPresentation(product: ProductLikeForMatch): ResolvedCardPresentation {
  const pid = String(product.id || product._id || product.productId || '');
  const baseImage = product.imageUrl || product.image || (Array.isArray(product.images) && product.images[0]) || '';
  const validMatch = parseValidSearchMatchMeta(product.searchMatchMeta, product);

  if (validMatch) {
    const cartVariantLabel = validMatch.matchedVariantLabel || '';
    const cartColorName = validMatch.matchedColorName || '';
    let matchedImage = baseImage;
    if (
      validMatch.matchedColorVariantIndex !== null &&
      validMatch.matchedColorVariantIndex !== undefined &&
      validMatch.matchedColorVariantIndex >= 0 &&
      Array.isArray(product.colorVariants) &&
      product.colorVariants[validMatch.matchedColorVariantIndex]?.images?.[0]
    ) {
      matchedImage = product.colorVariants[validMatch.matchedColorVariantIndex].images![0] || baseImage;
    }

    let effectiveStock = product.stock;
    if (validMatch.matchedSelectionType === 'variant' && validMatch.matchedVariantIndex !== null && validMatch.matchedVariantIndex !== undefined) {
      const v = product.variants?.[validMatch.matchedVariantIndex];
      if (v && v.stock !== undefined && v.stock !== null) effectiveStock = Number(v.stock);
    } else if (
      (validMatch.matchedSelectionType === 'color' || validMatch.matchedSelectionType === 'color_variant') &&
      validMatch.matchedColorVariantIndex !== null &&
      validMatch.matchedColorVariantIndex !== undefined &&
      validMatch.matchedColorVariantIndex >= 0
    ) {
      const cv = product.colorVariants?.[validMatch.matchedColorVariantIndex];
      const sub = validMatch.matchedVariantIndex !== null && validMatch.matchedVariantIndex !== undefined
        ? cv?.variants?.[validMatch.matchedVariantIndex]
        : null;
      if (sub && sub.stock !== undefined && sub.stock !== null) effectiveStock = Number(sub.stock);
      else if (cv && cv.stock !== undefined && cv.stock !== null) effectiveStock = Number(cv.stock);
    } else if (
      validMatch.matchedSelectionType === 'color_variant' &&
      validMatch.matchedColorVariantIndex === -1 &&
      validMatch.matchedVariantIndex !== null &&
      validMatch.matchedVariantIndex !== undefined
    ) {
      const v = product.variants?.[validMatch.matchedVariantIndex];
      if (v && v.stock !== undefined && v.stock !== null) effectiveStock = Number(v.stock);
    }

    const isOutOfStock = product.isAvailable === false || (effectiveStock !== undefined && effectiveStock <= 0);
    return {
      displayPrice: validMatch.matchedPrice,
      displayOriginalPrice: validMatch.matchedOriginalPrice ?? null,
      displayUnit: validMatch.matchedUnit || validMatch.matchedVariantLabel || product.unit || '1 unit',
      displayColorName: validMatch.matchedColorName || null,
      isMatchedSelection: validMatch.matchedSelectionType !== 'base' || Boolean(validMatch.constraintMatched),
      showMatchBadge: Boolean(validMatch.constraintMatched),
      cartVariantLabel,
      cartColorName,
      cartItemKey: buildCartQuantityKey(pid, cartColorName, cartVariantLabel),
      effectiveStock,
      isOutOfStock,
      imageUri: matchedImage
    };
  }

  const isOutOfStock = product.isAvailable === false || (product.stock !== undefined && product.stock <= 0);
  return {
    displayPrice: Number(product.price),
    displayOriginalPrice: product.originalPrice !== undefined && product.originalPrice !== null ? Number(product.originalPrice) : null,
    displayUnit: product.unit || '1 unit',
    displayColorName: null,
    isMatchedSelection: false,
    showMatchBadge: false,
    cartVariantLabel: '',
    cartColorName: '',
    cartItemKey: pid,
    effectiveStock: product.stock,
    isOutOfStock,
    imageUri: baseImage
  };
}

/**
 * Resolves initial colorIndex & variantIndex on ProductDetailScreen from `searchMatchMeta`,
 * detecting when a previously matched option became unavailable in fresh backend details
 * so the user is informed instead of silently adding a different variant/quantity.
 */
export function resolveProductDetailInitialSelection(
  product: ProductLikeForMatch,
  colorOptions: ColorOptionLike[],
  baseVariants: VariantOptionLike[]
): ResolvedDetailInitialSelection {
  const rawMatch = product.searchMatchMeta;
  if (!rawMatch || typeof rawMatch !== 'object') {
    return {
      colorIndex: 0,
      variantIndex: 0,
      preselectedFromSearch: false,
      selectionUnavailableNotice: null,
      requiresManualSelection: false
    };
  }

  const validated = parseValidSearchMatchMeta(rawMatch, product);
  if (!validated) {
    // Only warn when search explicitly carried a non-base matched variant/color that became unavailable
    const lostLabel = rawMatch.matchedVariantLabel || rawMatch.matchedColorName || rawMatch.matchedUnit;
    const isNonBase = rawMatch.matchedSelectionType && rawMatch.matchedSelectionType !== 'base';
    return {
      colorIndex: 0,
      variantIndex: 0,
      preselectedFromSearch: false,
      selectionUnavailableNotice: isNonBase && lostLabel
        ? `Matched option (${lostLabel}) is currently unavailable or out of stock. Please choose an available option before adding to cart.`
        : null,
      requiresManualSelection: Boolean(isNonBase && lostLabel)
    };
  }

  let colorIndex = 0;
  let variantIndex = 0;

  if (colorOptions.length > 0 && validated.matchedColorVariantIndex !== null && validated.matchedColorVariantIndex !== undefined) {
    if (validated.matchedColorVariantIndex === -1) {
      colorIndex = 0;
    } else {
      // `colorOptions` prepends default color at index 0, so `colorVariants[k]` maps to `k + 1`
      const targetColorName = (validated.matchedColorName || '').trim().toLowerCase();
      const idxByName = targetColorName
        ? colorOptions.findIndex((c, i) => i > 0 && String(c.colorName || '').trim().toLowerCase() === targetColorName)
        : -1;
      const mappedIdx = idxByName > 0 ? idxByName : (validated.matchedColorVariantIndex + 1);
      colorIndex = mappedIdx >= 0 && mappedIdx < colorOptions.length ? mappedIdx : 0;
    }
    const targetVarPool = colorOptions[colorIndex]?.variants || [];
    if (validated.matchedVariantLabel && targetVarPool.length > 0) {
      const mIdx = resolveVariantInPool(targetVarPool, validated.matchedVariantId || null, validated.matchedVariantLabel, validated.matchedVariantIndex);
      if (mIdx) variantIndex = mIdx.index;
    }
  } else if (baseVariants.length > 0 && validated.matchedVariantLabel) {
    const mIdx = resolveVariantInPool(baseVariants, validated.matchedVariantId || null, validated.matchedVariantLabel, validated.matchedVariantIndex);
    if (mIdx) variantIndex = mIdx.index;
  }

  return {
    colorIndex,
    variantIndex,
    preselectedFromSearch: validated.matchedSelectionType !== 'base',
    selectionUnavailableNotice: null,
    requiresManualSelection: false
  };
}
