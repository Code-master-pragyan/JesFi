/**
 * Production Product Search & Relevance Ranking Engine
 *
 * Handles:
 * - Multi-word & out-of-order token matching (e.g. "usha fan" -> "Usha Mist Air Ceiling Fan")
 * - Singular/plural normalization (e.g. "fans" <-> "fan", "chips" <-> "chip", "tomatoes" <-> "tomato")
 * - Rich Indian hyperlocal synonym & related-product expansion (e.g. "chips" -> lays/kurkure/wafers/namkeen)
 * - Searching across product name, category, description, variants, colorVariants, and shop name/category
 * - Typo tolerance via bounded Levenshtein edit distance fallback
 * - Deterministic relevance scoring + nearest-store distance tie-breaking
 */

const STOP_WORDS = new Set(['for', 'and', 'the', 'with', 'of', 'in', 'a', 'an', 'to', 'by', 'on']);

const SYNONYM_GROUPS = [
  // Cooling & Fans
  ['fan', 'fans', 'ceiling fan', 'table fan', 'stand fan', 'pedestal fan', 'exhaust fan', 'wall fan', 'pankha', 'air cooler', 'cooler', 'blower'],
  // Chips & Crispy Snacks
  ['chip', 'chips', 'wafer', 'wafers', 'crisp', 'crisps', 'lays', 'kurkure', 'bingo', 'pringles', 'nachos', 'namkeen', 'bhujia', 'mixture', 'sev', 'makhana', 'popcorn', 'snack', 'snacks'],
  // Biscuits & Bakery
  ['biscuit', 'biscuits', 'cookie', 'cookies', 'rusk', 'parle', 'britannia', 'sunfeast', 'oreo', 'good day', 'marie', 'bourbon', 'monaco', 'bread', 'pav', 'bun', 'bakery'],
  // Cakes & Gifts
  ['cake', 'cakes', 'pastry', 'cupcake', 'gift', 'gifts', 'hamper', 'chocolate', 'chocolates', 'bouquet', 'flower', 'flowers'],
  // Chocolates & Sweets
  ['chocolate', 'chocolates', 'candy', 'candies', 'toffee', 'cadbury', 'dairy milk', 'kitkat', 'perk', 'munch', 'snickers', 'ice cream', 'kulfi', 'sweet', 'sweets', 'mithai'],
  // Cold Drinks & Beverages
  ['cold drink', 'cold drinks', 'soft drink', 'soft drinks', 'soda', 'cola', 'coke', 'coca cola', 'pepsi', 'sprite', 'fanta', 'mirinda', 'thums up', 'limca', 'maaza', 'frooti', 'slice', 'juice', 'energy drink', 'sting', 'red bull', 'lassi', 'chaas', 'buttermilk'],
  ['tea', 'chai', 'green tea', 'coffee', 'nescafe', 'bru'],
  // Electronics & Appliances
  ['bulb', 'led', 'led bulb', 'tube light', 'tubelight', 'light', 'lamp', 'torch', 'flashlight'],
  ['charger', 'adapter', 'cable', 'usb', 'data cable', 'earphone', 'earphones', 'earbuds', 'headphone', 'headphones', 'bluetooth', 'speaker', 'power bank', 'powerbank'],
  ['phone', 'mobile', 'smartphone', 'mobile phone', 'handset', 'smartwatch', 'watch'],
  ['extension', 'extension board', 'socket', 'switch', 'plug', 'wire', 'battery', 'batteries', 'cell'],
  ['iron', 'electric iron', 'press', 'mixer', 'grinder', 'juicer', 'kettle', 'electric kettle', 'induction', 'heater', 'geyser', 'trimmer', 'shaver'],
  // Dairy & Breakfast
  ['milk', 'doodh', 'amul', 'curd', 'dahi', 'yogurt', 'paneer', 'cheese', 'butter', 'ghee', 'cream', 'dairy'],
  ['egg', 'eggs', 'anda', 'omelette'],
  ['cereal', 'cornflakes', 'oats', 'muesli', 'jam', 'honey', 'peanut butter'],
  // Staples & Cooking
  ['atta', 'flour', 'wheat', 'wheat flour', 'chakki atta', 'maida', 'besan', 'sooji', 'suji', 'rava'],
  ['rice', 'chawal', 'basmati', 'poha', 'flattened rice'],
  ['dal', 'lentil', 'lentils', 'pulses', 'moong', 'masoor', 'toor', 'arhar', 'urad', 'chana', 'rajma', 'chole'],
  ['oil', 'cooking oil', 'mustard oil', 'refined oil', 'sunflower oil', 'soybean oil', 'fortune', 'saffola'],
  ['sugar', 'cheeni', 'jaggery', 'gur', 'salt', 'namak'],
  ['masala', 'spice', 'spices', 'haldi', 'turmeric', 'mirch', 'chilli', 'jeera', 'cumin', 'dhania', 'coriander', 'garam masala'],
  ['noodles', 'maggi', 'pasta', 'macaroni', 'vermicelli', 'ketchup', 'sauce', 'pickle', 'achar'],
  // Vegetables
  ['vegetable', 'vegetables', 'sabzi', 'sabji', 'veggies'],
  ['potato', 'potatoes', 'aloo', 'alu'],
  ['onion', 'onions', 'pyaz', 'pyaj'],
  ['tomato', 'tomatoes', 'tamatar'],
  ['ginger', 'adrak', 'garlic', 'lahsun', 'lemon', 'nimbu', 'chilli', 'mirchi'],
  ['carrot', 'gajar', 'cabbage', 'cauliflower', 'gobhi', 'peas', 'matar', 'spinach', 'palak', 'brinjal', 'baingan', 'bhindi', 'okra', 'cucumber', 'kheera'],
  // Fruits
  ['fruit', 'fruits', 'apple', 'banana', 'kela', 'mango', 'aam', 'orange', 'santra', 'grapes', 'angoor', 'pomegranate', 'anar', 'papaya', 'watermelon', 'coconut', 'nariyal'],
  // Meat & Fish
  ['meat', 'chicken', 'broiler', 'mutton', 'lamb', 'goat', 'poultry', 'fish', 'machli', 'rohu', 'katla', 'prawn', 'prawns', 'seafood'],
  // Pharmacy & Healthcare
  ['medicine', 'medicines', 'pharmacy', 'tablet', 'tablets', 'capsule', 'syrup', 'drops', 'ointment', 'bandage', 'cotton', 'antiseptic', 'dettol', 'savlon', 'sanitizer', 'thermometer'],
  ['fever', 'paracetamol', 'dolo', 'crocin', 'pain', 'headache', 'cold', 'cough', 'acidity', 'eno', 'digene', 'ors', 'electral', 'vitamin', 'multivitamin'],
  ['diaper', 'diapers', 'pad', 'pads', 'sanitary', 'sanitary pad'],
  // Personal Care & Cleaning
  ['soap', 'bath soap', 'body wash', 'handwash', 'hand wash'],
  ['shampoo', 'conditioner', 'hair oil', 'face wash', 'facewash', 'lotion', 'moisturizer', 'sunscreen', 'deodorant', 'deo', 'perfume'],
  ['toothpaste', 'brush', 'toothbrush', 'colgate', 'pepsodent', 'sensodyne', 'razor', 'shaving'],
  ['detergent', 'washing powder', 'surf', 'surf excel', 'ariel', 'tide', 'rin', 'vim', 'dishwash', 'harpic', 'phenyl', 'lizol', 'cleaner'],
  ['mosquito', 'repellent', 'good knight', 'all out', 'coil']
];

const TERM_TO_SYNONYMS = new Map();
for (const group of SYNONYM_GROUPS) {
  const lowerGroup = group.map((t) => t.toLowerCase());
  for (const term of lowerGroup) {
    const existing = TERM_TO_SYNONYMS.get(term) || new Set();
    for (const related of lowerGroup) {
      if (related !== term) existing.add(related);
    }
    TERM_TO_SYNONYMS.set(term, existing);
  }
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function generateStemVariants(token) {
  const variants = new Set([token]);
  if (token.length >= 4 && token.endsWith('ies')) {
    variants.add(`${token.slice(0, -3)}y`);
  } else if (token.length >= 4 && token.endsWith('es')) {
    variants.add(token.slice(0, -2));
    variants.add(token.slice(0, -1));
  } else if (token.length >= 3 && token.endsWith('s') && !token.endsWith('ss')) {
    variants.add(token.slice(0, -1));
  }

  if (token.length >= 3 && !token.endsWith('s')) {
    variants.add(`${token}s`);
    if (token.endsWith('y') && token.length >= 4) {
      variants.add(`${token.slice(0, -1)}ies`);
    }
  }
  return Array.from(variants);
}

/**
 * Parses a raw user search string into normalized phrase, tokens, stem variants, and related synonym terms.
 */
function analyzeSearchQuery(rawQuery) {
  const rawTrimmed = String(rawQuery || '').trim();
  const normalizedPhrase = normalizeText(rawTrimmed);
  const allTokens = normalizedPhrase ? normalizedPhrase.split(' ').filter(Boolean) : [];
  const filtered = allTokens.filter((t) => !STOP_WORDS.has(t));
  const primaryTokens = filtered.length > 0 ? filtered : allTokens;

  const primaryVariants = new Set();
  for (const t of primaryTokens) {
    for (const v of generateStemVariants(t)) {
      primaryVariants.add(v);
    }
  }

  const relatedTerms = new Set();
  const addSynonymsFor = (key) => {
    const syns = TERM_TO_SYNONYMS.get(key);
    if (!syns) return;
    for (const s of syns) {
      if (!primaryVariants.has(s) && s !== normalizedPhrase) {
        relatedTerms.add(s);
      }
    }
  };

  if (normalizedPhrase) {
    addSynonymsFor(normalizedPhrase);
  }
  for (const v of primaryVariants) {
    addSynonymsFor(v);
  }

  return {
    rawTrimmed,
    normalizedPhrase,
    primaryTokens,
    primaryVariants: Array.from(primaryVariants),
    relatedTerms: Array.from(relatedTerms)
  };
}

function buildTokenRegex(token) {
  const escaped = escapeRegex(token);
  if (token.length <= 3) {
    // Word-start boundary for short tokens (e.g. "fan" matches "Fan", "Fans", "Table Fan", not "infant")
    return new RegExp(`(^|[^a-z0-9])${escaped}`, 'i');
  }
  return new RegExp(escaped, 'i');
}

/**
 * Builds a broad MongoDB candidate filter covering primary tokens, stems, synonyms,
 * product fields (name, category, description, variants), and matching shop IDs.
 */
function buildCandidateMongoFilter(queryInfo, matchingShopIds = []) {
  const terms = [...queryInfo.primaryVariants, ...queryInfo.relatedTerms].filter(Boolean);
  if (queryInfo.normalizedPhrase && !terms.includes(queryInfo.normalizedPhrase)) {
    terms.unshift(queryInfo.normalizedPhrase);
  }

  const orClauses = [];
  for (const term of terms) {
    const rx = buildTokenRegex(term);
    orClauses.push({ name: rx });
    orClauses.push({ category: rx });
    orClauses.push({ description: rx });
    orClauses.push({ 'variants.label': rx });
    orClauses.push({ 'colorVariants.colorName': rx });
  }

  if (Array.isArray(matchingShopIds) && matchingShopIds.length > 0) {
    orClauses.push({ shop: { $in: matchingShopIds } });
  }

  return orClauses.length > 0 ? { $or: orClauses } : {};
}

function levenshtein(a, b) {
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
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + cost);
      }
    }
  }
  return dp[al][bl];
}

function matchesTermInText(normalizedText, term, allowFuzzy = false) {
  if (!normalizedText || !term) return { matched: false, wordStart: false, fuzzy: false };
  const padded = ` ${normalizedText} `;
  if (padded.includes(` ${term} `) || normalizedText.startsWith(`${term} `) || padded.includes(` ${term}`)) {
    return { matched: true, wordStart: true, fuzzy: false };
  }
  if (term.length >= 4 && normalizedText.includes(term)) {
    return { matched: true, wordStart: false, fuzzy: false };
  }
  if (allowFuzzy && term.length >= 4) {
    const maxDist = term.length >= 7 ? 2 : 1;
    const words = normalizedText.split(' ');
    for (const w of words) {
      if (w.length >= 3 && levenshtein(w, term) <= maxDist) {
        return { matched: true, wordStart: false, fuzzy: true };
      }
    }
  }
  return { matched: false, wordStart: false, fuzzy: false };
}

/**
 * Computes a deterministic relevance score for a product document.
 * Direct name/token matches score highest (tier 2-4); related synonym & category matches score >0 (tier 1).
 */
function scoreProductMatch(product, queryInfo, options = {}) {
  const { allowFuzzy = false } = options;
  const { normalizedPhrase, primaryTokens, relatedTerms } = queryInfo;
  if (!normalizedPhrase) return 1;

  const nameNorm = normalizeText(product?.name);
  const catNorm = normalizeText(product?.category);
  const descNorm = normalizeText(product?.description);
  const shopNameNorm = normalizeText(product?.shop?.name);
  const shopCatNorm = normalizeText(product?.shop?.category);
  const variantNorm = normalizeText([
    ...(Array.isArray(product?.variants) ? product.variants.map((v) => v?.label) : []),
    ...(Array.isArray(product?.colorVariants) ? product.colorVariants.map((v) => v?.colorName) : [])
  ].join(' '));

  let score = 0;

  // 1. Full phrase matches on product name
  if (nameNorm === normalizedPhrase) {
    score += 150;
  } else if (nameNorm.startsWith(`${normalizedPhrase} `) || nameNorm === normalizedPhrase) {
    score += 120;
  } else if (nameNorm.startsWith(normalizedPhrase)) {
    score += 105;
  } else if (normalizedPhrase.length >= 3 && ` ${nameNorm} `.includes(` ${normalizedPhrase} `)) {
    score += 95;
  } else if (normalizedPhrase.length >= 4 && nameNorm.includes(normalizedPhrase)) {
    score += 80;
  }

  // 2. Primary token & stem matches across fields
  let nameMatchedTokens = 0;
  let anyFieldMatchedTokens = 0;

  for (const token of primaryTokens) {
    const variants = generateStemVariants(token);
    let bestInName = { matched: false, wordStart: false, fuzzy: false };
    let matchedCat = false;
    let matchedShop = false;
    let matchedDesc = false;
    let matchedVariant = false;

    for (const v of variants) {
      const mName = matchesTermInText(nameNorm, v, allowFuzzy);
      if (mName.matched) {
        if (!bestInName.matched || (mName.wordStart && !bestInName.wordStart) || (bestInName.fuzzy && !mName.fuzzy)) {
          bestInName = mName;
        }
      }
      if (!matchedCat && matchesTermInText(catNorm, v, false).matched) matchedCat = true;
      if (!matchedShop && (matchesTermInText(shopNameNorm, v, false).matched || matchesTermInText(shopCatNorm, v, false).matched)) matchedShop = true;
      if (!matchedDesc && matchesTermInText(descNorm, v, false).matched) matchedDesc = true;
      if (!matchedVariant && matchesTermInText(variantNorm, v, false).matched) matchedVariant = true;
    }

    if (bestInName.matched) {
      nameMatchedTokens += 1;
      anyFieldMatchedTokens += 1;
      score += bestInName.fuzzy ? 16 : bestInName.wordStart ? 45 : 30;
    } else if (matchedCat || matchedShop || matchedDesc || matchedVariant) {
      anyFieldMatchedTokens += 1;
    }

    if (matchedCat) score += 26;
    if (matchedShop) score += 18;
    if (matchedDesc) score += 14;
    if (matchedVariant) score += 12;
  }

  // Multi-word completeness bonus (e.g. "usha fan" matches both tokens in "Usha Ceiling Fan")
  if (primaryTokens.length > 1) {
    if (nameMatchedTokens === primaryTokens.length) {
      score += 65;
    } else if (anyFieldMatchedTokens === primaryTokens.length) {
      score += 30;
    }
  }

  // 3. Related synonym / product-family matches (so searching "chips" finds Lays/Kurkure/Wafers/Namkeen)
  if (relatedTerms.length > 0) {
    let synNameMatched = false;
    let synOtherMatched = false;
    for (const syn of relatedTerms) {
      if (!synNameMatched && matchesTermInText(nameNorm, syn, false).matched) {
        synNameMatched = true;
      }
      if (
        !synOtherMatched &&
        (matchesTermInText(catNorm, syn, false).matched ||
          matchesTermInText(descNorm, syn, false).matched ||
          matchesTermInText(shopCatNorm, syn, false).matched)
      ) {
        synOtherMatched = true;
      }
      if (synNameMatched && synOtherMatched) break;
    }
    if (synNameMatched) score += 24;
    else if (synOtherMatched) score += 12;
  }

  return score;
}

/**
 * Ranks matched product entries by relevance tier first, then nearest distance (or explicit price sort).
 */
function rankSearchResults(entries, sort = 'distance_asc') {
  return [...entries].sort((a, b) => {
    if (sort === 'price_asc') {
      const pA = Number(a.product.price || 0);
      const pB = Number(b.product.price || 0);
      if (pA !== pB) return pA - pB;
    } else if (sort === 'price_desc') {
      const pA = Number(a.product.price || 0);
      const pB = Number(b.product.price || 0);
      if (pA !== pB) return pB - pA;
    } else {
      // Group direct title matches (score >= 40), strong field matches (20-39), and related matches (<20)
      const tierA = a.score >= 80 ? 3 : a.score >= 40 ? 2 : a.score >= 20 ? 1 : 0;
      const tierB = b.score >= 80 ? 3 : b.score >= 40 ? 2 : b.score >= 20 ? 1 : 0;
      if (tierA !== tierB) return tierB - tierA;

      const distA = a.distanceKm !== null && a.distanceKm !== undefined ? a.distanceKm : 999999;
      const distB = b.distanceKm !== null && b.distanceKm !== undefined ? b.distanceKm : 999999;
      if (distA !== distB) return distA - distB;
    }

    if (a.score !== b.score) return b.score - a.score;
    const soldA = Number(a.product.soldCount || 0);
    const soldB = Number(b.product.soldCount || 0);
    if (soldA !== soldB) return soldB - soldA;
    const nameCmp = (a.product.name || '').localeCompare(b.product.name || '');
    if (nameCmp !== 0) return nameCmp;
    return String(a.product._id).localeCompare(String(b.product._id));
  });
}

const SEARCH_RESOURCE_LIMITS = Object.freeze({
  CANDIDATE_BATCH_SIZE: 200,
  PRIMARY_MAX_SCAN_DOCS: 25000,
  FUZZY_MAX_SCAN_DOCS: 5000,
  QUERY_MAX_TIME_MS: 4000,
  CPU_TIME_BUDGET_MS: 3500
});

const SEARCH_CANDIDATE_PROJECTION =
  'name category description price retailPrice soldCount shop variants.label colorVariants.colorName';

const SEARCH_PUBLIC_HYDRATION_SELECT = '-costPrice -wholesalePrice -catalogSource -searchMeta -__v';

const SUGGESTIONS_HYDRATION_SELECT = 'name category image imageUrl price retailPrice unit shop';

/**
 * Builds a minimal ranking entry retaining only scalar fields required by rankSearchResults(),
 * allowing scanned Product candidate documents to be garbage-collected per batch.
 */
function buildCompactRankEntry(product, score, distanceKm = null) {
  const resolvedPrice = product?.price !== undefined && product?.price !== null
    ? Number(product.price)
    : Number(product?.retailPrice || 0);
  return {
    idStr: String(product?._id || product?.id || ''),
    score,
    distanceKm,
    product: {
      _id: product?._id,
      name: product?.name ? String(product.name) : '',
      price: Number.isFinite(resolvedPrice) ? resolvedPrice : 0,
      soldCount: Number(product?.soldCount || 0)
    }
  };
}

module.exports = {
  SEARCH_RESOURCE_LIMITS,
  SEARCH_CANDIDATE_PROJECTION,
  SEARCH_PUBLIC_HYDRATION_SELECT,
  SUGGESTIONS_HYDRATION_SELECT,
  buildCompactRankEntry,
  analyzeSearchQuery,
  buildCandidateMongoFilter,
  scoreProductMatch,
  rankSearchResults,
  normalizeText,
  generateStemVariants
};
