'use strict';

/**
 * Curated Hyperlocal FMCG, Personal Care, Baby Care & Appliance Brand Dictionary (Phase 2B.2)
 *
 * Rules:
 * - Multi-word specific brands sorted before shorter parent brands (e.g. "Surf Excel" > "Surf").
 * - Strictly boundary-matched; generic adjectives ("Fresh", "Gold", "Pure", "Classic") are NEVER brands.
 * - Brand detection alone NEVER infers product type/taxonomy.
 */

const { normalizeSearchText, containsPhraseWithBoundary, normalizeProductInput } = require('./normalizer');

const BRAND_DICTIONARY_VERSION = '2026-12.3';

const GENERIC_NON_BRAND_TERMS = new Set([
  'fresh', 'pure', 'gold', 'classic', 'original', 'special', 'premium',
  'organic', 'natural', 'herbal', 'super', 'smart', 'home', 'daily',
  'local', 'artisan', 'generic', 'pack', 'combo', 'regular'
]);

const BRAND_ENTRIES = Object.freeze([
  // Food, Dairy, Snacks & Beverages
  { canonicalBrand: 'Mother Dairy', parentCompany: 'Mother Dairy', aliases: ['mother dairy'] },
  { canonicalBrand: 'Brooke Bond', parentCompany: 'HUL', aliases: ['brooke bond', 'brooke bond taj mahal', 'taj mahal tea', 'red label'] },
  { canonicalBrand: 'Tata Tea', parentCompany: 'Tata Consumer Products', aliases: ['tata tea'] },
  { canonicalBrand: 'Tata Salt', parentCompany: 'Tata Consumer Products', aliases: ['tata salt'] },
  { canonicalBrand: 'Tata Sampann', parentCompany: 'Tata Consumer Products', aliases: ['tata sampann'] },
  { canonicalBrand: 'Tata', parentCompany: 'Tata Consumer Products', aliases: ['tata'] },
  { canonicalBrand: 'Amul', parentCompany: 'GCMMF', aliases: ['amul'] },
  { canonicalBrand: 'Nestlé', parentCompany: 'Nestlé', aliases: ['nestle', 'nestlé'] },
  { canonicalBrand: 'Maggi', parentCompany: 'Nestlé', aliases: ['maggi', 'maggie', 'magii'] },
  { canonicalBrand: 'Nescafé', parentCompany: 'Nestlé', aliases: ['nescafe', 'nescafé'] },
  { canonicalBrand: 'Cadbury', parentCompany: 'Mondelez', aliases: ['cadbury', 'cadburys'] },
  { canonicalBrand: 'Parle', parentCompany: 'Parle Products', aliases: ['parle', 'parle g', 'parle-g'] },
  { canonicalBrand: 'Britannia', parentCompany: 'Britannia Industries', aliases: ['britannia'] },
  { canonicalBrand: 'Sunfeast', parentCompany: 'ITC', aliases: ['sunfeast'] },
  { canonicalBrand: 'Aashirvaad', parentCompany: 'ITC', aliases: ['aashirvaad', 'ashirwad', 'ashirvaad'] },
  { canonicalBrand: 'Fortune', parentCompany: 'Adani Wilmar', aliases: ['fortune'] },
  { canonicalBrand: 'Saffola', parentCompany: 'Marico', aliases: ['saffola'] },
  { canonicalBrand: 'Maxcare', parentCompany: 'Maxcare', aliases: ['maxcare'] },
  { canonicalBrand: 'Haldiram', parentCompany: 'Haldiram', aliases: ['haldiram', 'haldirams'] },
  { canonicalBrand: "Lay's", parentCompany: 'PepsiCo', aliases: ['lays'] },
  { canonicalBrand: 'Kurkure', parentCompany: 'PepsiCo', aliases: ['kurkure'] },
  { canonicalBrand: 'Diabex', parentCompany: 'Diabex', aliases: ['diabex'] },
  { canonicalBrand: 'Coca-Cola', parentCompany: 'Coca-Cola', aliases: ['coca cola', 'coke'] },
  { canonicalBrand: 'Pepsi', parentCompany: 'PepsiCo', aliases: ['pepsi'] },
  { canonicalBrand: 'Sprite', parentCompany: 'Coca-Cola', aliases: ['sprite'] },
  { canonicalBrand: 'Maaza', parentCompany: 'Coca-Cola', aliases: ['maaza'] },
  { canonicalBrand: 'Frooti', parentCompany: 'Parle Agro', aliases: ['frooti'] },
  { canonicalBrand: 'Bisleri', parentCompany: 'Bisleri', aliases: ['bisleri'] },
  { canonicalBrand: 'Bru', parentCompany: 'HUL', aliases: ['bru'] },

  // Beauty, Personal Care, Household & Baby Care
  { canonicalBrand: 'The Derma Co', parentCompany: 'Honasa', aliases: ['the derma co', 'derma co'] },
  { canonicalBrand: 'Surf Excel', parentCompany: 'HUL', aliases: ['surf excel'] },
  { canonicalBrand: "Johnson's", parentCompany: 'Kenvue', aliases: ['johnsons', 'johnson baby', 'johnsons baby', 'johnson'] },
  { canonicalBrand: 'Minimalist', parentCompany: 'Minimalist', aliases: ['minimalist'] },
  { canonicalBrand: 'Mamaearth', parentCompany: 'Honasa', aliases: ['mamaearth', 'mama earth'] },
  { canonicalBrand: 'Himalaya', parentCompany: 'Himalaya Wellness', aliases: ['himalaya'] },
  { canonicalBrand: 'Nivea', parentCompany: 'Beiersdorf', aliases: ['nivea'] },
  { canonicalBrand: 'Dove', parentCompany: 'HUL', aliases: ['dove'] },
  { canonicalBrand: 'Cetaphil', parentCompany: 'Galderma', aliases: ['cetaphil'] },
  { canonicalBrand: 'Vaseline', parentCompany: 'HUL', aliases: ['vaseline'] },
  { canonicalBrand: 'Garnier', parentCompany: "L'Oreal", aliases: ['garnier'] },
  { canonicalBrand: 'Parachute', parentCompany: 'Marico', aliases: ['parachute'] },
  { canonicalBrand: 'Lifebuoy', parentCompany: 'HUL', aliases: ['lifebuoy'] },
  { canonicalBrand: 'Dettol', parentCompany: 'Reckitt', aliases: ['dettol'] },
  { canonicalBrand: 'Colgate', parentCompany: 'Colgate-Palmolive', aliases: ['colgate'] },
  { canonicalBrand: 'Pepsodent', parentCompany: 'HUL', aliases: ['pepsodent'] },
  { canonicalBrand: 'Sensodyne', parentCompany: 'Haleon', aliases: ['sensodyne'] },
  { canonicalBrand: 'Ariel', parentCompany: 'P&G', aliases: ['ariel'] },
  { canonicalBrand: 'Tide', parentCompany: 'P&G', aliases: ['tide'] },
  { canonicalBrand: 'Vim', parentCompany: 'HUL', aliases: ['vim'] },
  { canonicalBrand: 'Lizol', parentCompany: 'Reckitt', aliases: ['lizol'] },
  { canonicalBrand: 'Harpic', parentCompany: 'Reckitt', aliases: ['harpic'] },
  { canonicalBrand: 'Pampers', parentCompany: 'P&G', aliases: ['pampers'] },
  { canonicalBrand: 'Huggies', parentCompany: 'Kimberly-Clark', aliases: ['huggies'] },
  { canonicalBrand: 'Sunsilk', parentCompany: 'HUL', aliases: ['sunsilk', 'sun silk'] },
  { canonicalBrand: 'Nirma', parentCompany: 'Nirma', aliases: ['super nirma', 'nirma'] },
  { canonicalBrand: 'Glow & Lovely', parentCompany: 'HUL', aliases: ['glow and lovely', 'glow lovely', 'glow n lovely', 'fair and lovely', 'fair n lovely', 'fair lovely'] },
  { canonicalBrand: 'Savlon', parentCompany: 'ITC', aliases: ['savlon'] },

  // Pharmacy & OTC Brands
  { canonicalBrand: 'Vicks', parentCompany: 'P&G', aliases: ['vicks'] },
  { canonicalBrand: 'Durex', parentCompany: 'Reckitt', aliases: ['durex'] },
  { canonicalBrand: 'Manforce', parentCompany: 'Mankind Pharma', aliases: ['manforce'] },
  { canonicalBrand: 'ENO', parentCompany: 'Haleon', aliases: ['eno'], requireCategoriesOrKeywords: ['pharmacy', 'antacid', 'digestive', 'sachet'] },
  { canonicalBrand: 'Glucon-D', parentCompany: 'Zydus Wellness', aliases: ['glucon d', 'glucon-d'] },

  // Electronics, Smartphones & Electricals
  { canonicalBrand: 'Vivo', parentCompany: 'Vivo', aliases: ['vivo'] },
  { canonicalBrand: 'Oppo', parentCompany: 'Oppo', aliases: ['oppo'] },
  { canonicalBrand: 'Realme', parentCompany: 'Realme', aliases: ['realme'] },
  { canonicalBrand: 'Samsung', parentCompany: 'Samsung', aliases: ['samsung galaxy', 'samsung'] },
  { canonicalBrand: 'Redmi', parentCompany: 'Xiaomi', aliases: ['redmi'] },
  { canonicalBrand: 'Poco', parentCompany: 'Xiaomi', aliases: ['poco'] },
  { canonicalBrand: 'Motorola', parentCompany: 'Motorola', aliases: ['motorola', 'moto g', 'moto edge'] },
  { canonicalBrand: 'Infinix', parentCompany: 'Transsion', aliases: ['infinix'] },
  { canonicalBrand: 'Apple', parentCompany: 'Apple', aliases: ['iphone', 'ipad', 'macbook', 'airpods', 'apple'], requireCategoriesOrKeywords: ['electronics', 'iphone', 'ipad', 'macbook', 'airpods', 'smartphone', 'laptop', 'charger', 'cable', 'watch'] },
  { canonicalBrand: 'Orient', parentCompany: 'Orient Electric', aliases: ['orient'] },
  { canonicalBrand: 'Anchor', parentCompany: 'Panasonic', aliases: ['anchor'] },
  { canonicalBrand: 'Fybros', parentCompany: 'Fybros', aliases: ['fybros'] },
  { canonicalBrand: 'Halonix', parentCompany: 'Halonix', aliases: ['halonix'] },
  { canonicalBrand: 'TISVA', parentCompany: 'Usha', aliases: ['tisva'] },
  { canonicalBrand: 'Usha', parentCompany: 'Usha International', aliases: ['usha'] },
  { canonicalBrand: 'Havells', parentCompany: 'Havells', aliases: ['havells'] },
  { canonicalBrand: 'Bajaj', parentCompany: 'Bajaj Electricals', aliases: ['bajaj'] },
  { canonicalBrand: 'Philips', parentCompany: 'Philips', aliases: ['philips'] },
  { canonicalBrand: 'Crompton', parentCompany: 'Crompton Greaves', aliases: ['crompton'] },
  { canonicalBrand: 'Syska', parentCompany: 'Syska', aliases: ['syska'] },
  { canonicalBrand: 'Eveready', parentCompany: 'Eveready', aliases: ['eveready'] }
]);

// Flatten and sort descending by normalized alias word count & length so specific brands win
const BRAND_PATTERNS = [];
for (const entry of BRAND_ENTRIES) {
  for (const rawAlias of entry.aliases) {
    const normAlias = normalizeSearchText(rawAlias);
    if (!normAlias || GENERIC_NON_BRAND_TERMS.has(normAlias)) continue;
    BRAND_PATTERNS.push({
      normAlias,
      tokenCount: normAlias.split(' ').length,
      canonicalBrand: entry.canonicalBrand,
      parentCompany: entry.parentCompany,
      requireCategoriesOrKeywords: entry.requireCategoriesOrKeywords || null
    });
  }
}
BRAND_PATTERNS.sort((a, b) => {
  if (b.tokenCount !== a.tokenCount) return b.tokenCount - a.tokenCount;
  if (b.normAlias.length !== a.normAlias.length) return b.normAlias.length - a.normAlias.length;
  return a.canonicalBrand.localeCompare(b.canonicalBrand);
});

/**
 * Detects curated brand evidence from explicit brand field or product name/description.
 * Never guesses an arbitrary first word or generic word as a brand.
 */
function detectBrand(productOrNormalized) {
  const norm = productOrNormalized && 'normName' in productOrNormalized
    ? productOrNormalized
    : normalizeProductInput(productOrNormalized);

  // 1. Prefer trustworthy explicit structured brand field if curated or non-generic
  if (norm.normExplicitBrand && !GENERIC_NON_BRAND_TERMS.has(norm.normExplicitBrand)) {
    const curatedMatch = BRAND_PATTERNS.find((bp) => bp.normAlias === norm.normExplicitBrand);
    return {
      matched: true,
      brand: curatedMatch ? curatedMatch.canonicalBrand : norm.rawExplicitBrand,
      parentCompany: curatedMatch ? curatedMatch.parentCompany : null,
      matchedAlias: curatedMatch ? curatedMatch.normAlias : norm.normExplicitBrand,
      sourceField: 'brand',
      isCurated: Boolean(curatedMatch),
      reason: curatedMatch
        ? `Explicit structured brand matched curated brand '${curatedMatch.canonicalBrand}'`
        : 'Explicit non-generic structured brand field accepted'
    };
  }

  const isBrandContextAllowed = (bp) => {
    if (!bp.requireCategoriesOrKeywords || bp.requireCategoriesOrKeywords.length === 0) return true;
    const catPlusText = `${norm.normCategory} ${norm.normName} ${norm.normDescription}`.trim();
    return bp.requireCategoriesOrKeywords.some((kw) => containsPhraseWithBoundary(catPlusText, normalizeSearchText(kw)));
  };

  // 2. Match curated brand boundary phrase in product name
  for (const bp of BRAND_PATTERNS) {
    if (!isBrandContextAllowed(bp)) continue;
    if (containsPhraseWithBoundary(norm.normName, bp.normAlias)) {
      return {
        matched: true,
        brand: bp.canonicalBrand,
        parentCompany: bp.parentCompany,
        matchedAlias: bp.normAlias,
        sourceField: 'name',
        isCurated: true,
        reason: `Curated brand phrase '${bp.normAlias}' matched in product name`
      };
    }
  }

const ACCOMPANIMENT_BEVERAGE_CONDIMENT_BRANDS = new Set([
  'Coca-Cola',
  'Pepsi',
  'Sprite',
  'Maaza',
  'Frooti',
  'Bisleri'
]);

const COMPOSITE_MEAL_NAME_HINTS = /\b(?:combo|thali|meal|platter|burger|roll|wrap|shawarma|biryani|pulao|pizza|sandwich|sabdwich|noodles|chowmein)\b/;
const DESCRIPTION_COMPONENT_PREFIX_RE = /(?:^|\s)(?:with|served with|comes with|includes|including|along with|paired with|combo with|made with|prepared with|topped with|compatible with|suitable for|fits|plus|and)\s+(?:\d+\s+)?$/i;

function isComponentOrCompanionDescriptionBrand(normName, normDescription, normAlias, canonicalBrand) {
  if (!normDescription || !normAlias) return false;

  const esc = normAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matchRe = new RegExp(`(^|\\s)(${esc})(?=\\s|$)`, 'g');
  let foundAnyValidPrimary = false;
  let matchCount = 0;

  let m;
  while ((m = matchRe.exec(normDescription)) !== null) {
    matchCount += 1;
    const brandStart = m.index + m[1].length;
    const prefix = normDescription.slice(Math.max(0, brandStart - 40), brandStart);
    const hasComponentConnector = DESCRIPTION_COMPONENT_PREFIX_RE.test(prefix);
    const isMealWithBeverage =
      ACCOMPANIMENT_BEVERAGE_CONDIMENT_BRANDS.has(canonicalBrand) &&
      COMPOSITE_MEAL_NAME_HINTS.test(normName || '') &&
      /\b(?:with|and|plus|includes|combo)\b/.test(normDescription.slice(0, brandStart + normAlias.length));

    if (!hasComponentConnector && !isMealWithBeverage) {
      foundAnyValidPrimary = true;
      break;
    }
  }

  return matchCount > 0 && !foundAnyValidPrimary;
}

  // 3. Conservative fallback to description only when unambiguous curated brand phrase appears
  // and is NOT merely an accompanying combo beverage, ingredient, or compatibility reference.
  for (const bp of BRAND_PATTERNS) {
    if (!isBrandContextAllowed(bp)) continue;
    if (containsPhraseWithBoundary(norm.normDescription, bp.normAlias)) {
      if (isComponentOrCompanionDescriptionBrand(norm.normName, norm.normDescription, bp.normAlias, bp.canonicalBrand)) {
        continue;
      }
      return {
        matched: true,
        brand: bp.canonicalBrand,
        parentCompany: bp.parentCompany,
        matchedAlias: bp.normAlias,
        sourceField: 'description',
        isCurated: true,
        reason: `Curated brand phrase '${bp.normAlias}' matched in description`
      };
    }
  }

  return {
    matched: false,
    brand: null,
    parentCompany: null,
    matchedAlias: null,
    sourceField: null,
    isCurated: false,
    reason: 'No trustworthy brand evidence found'
  };
}

module.exports = {
  BRAND_DICTIONARY_VERSION,
  BRAND_ENTRIES,
  GENERIC_NON_BRAND_TERMS,
  detectBrand
};
