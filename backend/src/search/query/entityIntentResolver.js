'use strict';

/**
 * Entity, Taxonomy, Occasion, Need & Ambiguity Intent Resolver (Phase 2B.3)
 *
 * Pure deterministic resolver for customer queries. Distinguishes:
 * - explicit curated brands vs product lines vs leaf product types vs category branches
 * - multi-word phrase guards ("tea tree face wash" != tea, "milk chocolate" != plain milk)
 * - genuine ambiguity ("oil", "coconut oil", "cream")
 * - curated occasion & dry-skin discovery without medical claims
 * - medical/diagnostic queries (explicitly abstained)
 * - out-of-domain / unsupported queries vs plausible unresolved merchant SKUs
 */

const { RAW_TAXONOMY_NODES } = require('../taxonomy/productTaxonomy');
const { getTaxonomyNode, getTaxonomyDescendants } = require('../taxonomy/taxonomyService');
const {
  EXACT_EQUIVALENT_ALIASES,
  TRANSLITERATION_ALIASES,
  SPELLING_VARIANT_ALIASES,
  CATEGORY_ALIASES,
  AMBIGUOUS_ALIASES,
  UNVERIFIED_REVIEW_ALIASES,
  RELATED_AND_OCCASION_EXTENSION_POINTS
} = require('../taxonomy/searchAliases');
const { BRAND_ENTRIES } = require('../enrichment/brandDictionary');
const { PRODUCT_LINE_ENTRIES } = require('../enrichment/productLineDictionary');
const { CLASSIFICATION_RULES } = require('../enrichment/classificationRules');
const { normalizeSearchText, containsPhraseWithBoundary } = require('../enrichment/normalizer');

// Build static phrase lookup tables at module load (immutable, zero runtime allocations)
const SORTED_BRAND_ALIASES = (() => {
  const list = [];
  for (const b of BRAND_ENTRIES) {
    for (const rawAlias of b.aliases) {
      const normAlias = normalizeSearchText(rawAlias);
      if (normAlias) {
        list.push({
          normAlias,
          canonicalBrand: b.canonicalBrand,
          parentCompany: b.parentCompany,
          requireCategoriesOrKeywords: Array.isArray(b.requireCategoriesOrKeywords) ? b.requireCategoriesOrKeywords : [],
          wordCount: normAlias.split(' ').length,
          length: normAlias.length
        });
      }
    }
  }
  list.sort((a, b) => b.wordCount - a.wordCount || b.length - a.length);
  return Object.freeze(list);
})();

const SORTED_PRODUCT_LINES = (() => {
  const list = [];
  for (const line of PRODUCT_LINE_ENTRIES) {
    const excluded = line.excludedPhrases.map((p) => normalizeSearchText(p)).filter(Boolean);
    for (const rawPhrase of line.phrases) {
      const normPhrase = normalizeSearchText(rawPhrase);
      if (normPhrase) {
        list.push({
          normPhrase,
          lineId: line.lineId,
          lineName: line.lineName,
          brand: line.brand,
          taxonomyId: line.taxonomyId,
          canonicalProductType: line.canonicalProductType,
          excludedPhrases: excluded,
          confidence: line.confidence,
          wordCount: normPhrase.split(' ').length,
          length: normPhrase.length
        });
      }
    }
  }
  list.sort((a, b) => b.wordCount - a.wordCount || b.length - a.length);
  return Object.freeze(list);
})();

// Customer-oriented taxonomy & verified multilingual aliases (longest phrase first)
const CUSTOMER_TAXONOMY_PHRASES = (() => {
  const entries = [];

  const pushEntry = (rawPhrase, taxonomyId, source, extra = {}) => {
    const normPhrase = normalizeSearchText(rawPhrase);
    if (!normPhrase) return;
    if (!getTaxonomyNode(taxonomyId)) return;
    entries.push({
      normPhrase,
      taxonomyId,
      canonicalProductType: extra.canonicalProductType || getTaxonomyNode(taxonomyId).label,
      source,
      language: extra.language || 'en',
      excludedContexts: (extra.excludedContexts || []).map((c) => normalizeSearchText(c)).filter(Boolean),
      wordCount: normPhrase.split(' ').length,
      length: normPhrase.length,
      priority: extra.priority || 80
    });
  };

  for (const item of EXACT_EQUIVALENT_ALIASES) {
    if (!item.verified) continue;
    for (const taxId of item.taxonomyIds) {
      pushEntry(item.alias, taxId, 'exact_equivalent_alias', {
        canonicalProductType: item.canonicalTerm,
        language: item.language,
        excludedContexts: item.excludedContexts,
        priority: 95
      });
    }
  }

  for (const item of TRANSLITERATION_ALIASES) {
    if (!item.verified) continue;
    for (const taxId of item.taxonomyIds) {
      pushEntry(item.alias, taxId, 'transliteration_alias', {
        canonicalProductType: item.canonicalTerm,
        language: item.language,
        excludedContexts: item.excludedContexts,
        priority: 94
      });
    }
  }

  for (const item of SPELLING_VARIANT_ALIASES) {
    if (!item.verified) continue;
    for (const taxId of item.taxonomyIds) {
      pushEntry(item.alias, taxId, 'spelling_variant_alias', {
        canonicalProductType: item.canonicalTerm,
        language: item.language,
        priority: 93
      });
    }
  }

  for (const item of CATEGORY_ALIASES) {
    if (!item.verified) continue;
    for (const taxId of item.taxonomyIds) {
      pushEntry(item.alias, taxId, 'category_alias', {
        canonicalProductType: item.canonicalTerm,
        language: item.language,
        excludedContexts: item.excludedContexts,
        priority: 92
      });
    }
  }

  for (const node of RAW_TAXONOMY_NODES) {
    if (node.id.startsWith('unclassified')) continue;
    pushEntry(node.label, node.id, 'taxonomy_label', { priority: 88 });
    for (const alias of node.aliases) {
      // Bare 'tea', 'milk', 'egg', 'eggs' handled with explicit guards below
      if (['milk', 'tea', 'egg', 'eggs'].includes(normalizeSearchText(alias))) continue;
      pushEntry(alias, node.id, 'taxonomy_alias', { priority: 86 });
    }
  }

  for (const r of CLASSIFICATION_RULES) {
    if (!getTaxonomyNode(r.targetTaxonomyId)) continue;
    for (const p of r.positivePhrases) {
      if (['sugar', 'salt'].includes(normalizeSearchText(p))) {
        // Skip overly short rule tokens that clash with attributes ('sugar free')
        continue;
      }
      pushEntry(p, r.targetTaxonomyId, `rule_${r.ruleId}`, {
        canonicalProductType: r.canonicalProductType,
        excludedContexts: r.excludedContext,
        priority: r.priority || 85
      });
    }
  }

  // Verified customer-friendly category/leaf additions not already listed
  const extraVerified = [
    ['skin care products', 'beauty.skin_care', ['skin']],
    ['personal care products', 'beauty', []],
    ['hair care products', 'beauty.hair_care', []],
    ['dairy item', 'grocery.dairy', []],
    ['dairy items', 'grocery.dairy', []],
    ['milk products', 'grocery.dairy', ['milk chocolate', 'cadbury dairy milk']],
    ['fresh dairy milk', 'grocery.dairy.milk', []],
    ['amul dairy milk', 'grocery.dairy.milk', []],
    ['dairy milk', 'grocery.dairy.milk', ['cadbury', 'chocolate', 'silk', 'roast almond', 'crispello', 'fruit nut']],
    ['cow milk', 'grocery.dairy.milk', []],
    ['toned milk', 'grocery.dairy.milk', []],
    ['full cream milk', 'grocery.dairy.milk', []],
    ['milk', 'grocery.dairy.milk', ['milk chocolate', 'cadbury dairy milk', 'dairy milk chocolate', 'dairy milk silk', 'chocolate milk', 'milk bikis', 'milk soap', 'almond milk', 'condensed milk', 'milk powder']],
    ['chocolate milk', 'beverages.cold_drinks_juices.dairy_drinks', []],
    ['flavoured milk', 'beverages.cold_drinks_juices.dairy_drinks', []],
    ['flavored milk', 'beverages.cold_drinks_juices.dairy_drinks', []],
    ['milk shake', 'beverages.cold_drinks_juices.dairy_drinks', []],
    ['milkshake', 'beverages.cold_drinks_juices.dairy_drinks', []],
    ['fan', 'electronics.appliances.fans', ['infant', 'fantasy', 'fantastic', 'fanta', 'fanny']],
    ['fans', 'electronics.appliances.fans', ['infant', 'fantasy']],
    ['tea', 'beverages.hot_beverages.tea', ['tea tree', 'eat with tea', 'with tea', 'tea time']],
    ['biscuit', 'grocery.snacks_bakery.biscuits_cookies', []],
    ['cookie', 'grocery.snacks_bakery.biscuits_cookies', []],
    ['chocolates', 'grocery.snacks_bakery.chocolates_sweets', []],
    ['milk chocolate', 'grocery.snacks_bakery.chocolates_sweets', []],
    ['dark chocolate', 'grocery.snacks_bakery.chocolates_sweets', []],
    ['sunscreen cream', 'beauty.skin_care.sunscreens', []],
    ['sunscreen lotion', 'beauty.skin_care.sunscreens', []],
    ['face wash gel', 'beauty.skin_care.face_wash', []],
    ['hair oil', 'beauty.hair_care.hair_oil', []],
    ['coconut hair oil', 'beauty.hair_care.hair_oil', []],
    ['edible coconut oil', 'grocery.staples.cooking_oils', []],
    ['refined cooking oil', 'grocery.staples.cooking_oils', []],
    ['cooking oils', 'grocery.staples.cooking_oils', []],
    ['salt', 'grocery.staples.salt_sugar', ['oral rehydration']],
    ['sugar', 'grocery.staples.salt_sugar', ['sugar free', 'no sugar', 'zero sugar', 'low sugar']],
    ['vegetable', 'fresh_produce.vegetables', []],
    ['fruit', 'fresh_produce.fruits', []],
    ['sanitary pad', 'beauty.personal_care.feminine_hygiene', []],
    ['diaper', 'baby_care.essentials.diapers', []],
    ['moisturising', 'beauty.skin_care.moisturizers', ['shampoo', 'soap', 'body wash']],
    ['moisturizing', 'beauty.skin_care.moisturizers', ['shampoo', 'soap', 'body wash']],
    ['soft drinks', 'beverages.cold_drinks_juices.soft_drinks', []],
    ['soft drink', 'beverages.cold_drinks_juices.soft_drinks', []],
    ['cold drink', 'beverages.cold_drinks_juices.soft_drinks', []],
    ['snacks', 'grocery.snacks_bakery', []],
    ['grocery', 'grocery', []],
    ['vegetables', 'fresh_produce.vegetables', []],
    ['fruits', 'fresh_produce.fruits', []],
    // Phase 3.2C verified customer phrases (prepared food, electronics, pharmacy, raw protein)
    ['food', 'prepared_food', ['pet food', 'baby food', 'cat food', 'dog food']],
    ['restaurant meals', 'prepared_food', []],
    ['biryani', 'prepared_food.rice_meals.biryani_pulao', []],
    ['chicken biryani', 'prepared_food.rice_meals.biryani_pulao', []],
    ['egg biryani', 'prepared_food.rice_meals.biryani_pulao', []],
    ['mutton biryani', 'prepared_food.rice_meals.biryani_pulao', []],
    ['veg biryani', 'prepared_food.rice_meals.biryani_pulao', []],
    ['pulao', 'prepared_food.rice_meals.biryani_pulao', []],
    ['fried rice', 'prepared_food.rice_meals.fried_rice', []],
    ['egg fried rice', 'prepared_food.rice_meals.fried_rice', []],
    ['chicken fried rice', 'prepared_food.rice_meals.fried_rice', []],
    ['veg fried rice', 'prepared_food.rice_meals.fried_rice', []],
    ['momo', 'prepared_food.fast_food_noodles.momos_dumplings', []],
    ['momos', 'prepared_food.fast_food_noodles.momos_dumplings', []],
    ['veg momo', 'prepared_food.fast_food_noodles.momos_dumplings', []],
    ['chicken momo', 'prepared_food.fast_food_noodles.momos_dumplings', []],
    ['chowmein', 'prepared_food.fast_food_noodles.chowmein_noodles', []],
    ['chow mein', 'prepared_food.fast_food_noodles.chowmein_noodles', []],
    ['rolls', 'prepared_food.fast_food_noodles.rolls_wraps_shawarma', []],
    ['shawarma', 'prepared_food.fast_food_noodles.rolls_wraps_shawarma', []],
    ['burger', 'prepared_food.fast_food_noodles.burgers_sandwiches', []],
    ['burgers', 'prepared_food.fast_food_noodles.burgers_sandwiches', []],
    ['sandwich', 'prepared_food.fast_food_noodles.burgers_sandwiches', []],
    ['sandwiches', 'prepared_food.fast_food_noodles.burgers_sandwiches', []],
    ['pizza', 'prepared_food.fast_food_noodles.pizza', []],
    ['thali', 'prepared_food.rice_meals.thali_meals', []],
    ['paneer butter masala', 'prepared_food.curries_breads.curries_gravies', []],
    ['paratha', 'prepared_food.curries_breads.roti_paratha', []],
    ['roti', 'prepared_food.curries_breads.roti_paratha', []],
    ['naan', 'prepared_food.curries_breads.roti_paratha', []],
    ['lassi', 'beverages.cafe_shakes.shakes_smoothies', []],
    ['milkshake', 'beverages.cafe_shakes.shakes_smoothies', []],
    ['milkshakes', 'beverages.cafe_shakes.shakes_smoothies', []],
    ['mojito', 'beverages.cafe_shakes.mojitos_mocktails', []],
    ['milk tea', 'beverages.cafe_shakes.prepared_tea_coffee', []],
    ['phone', 'electronics.smartphones.mobile_phones', ['headphone', 'headphones', 'earphone', 'earphones']],
    ['phones', 'electronics.smartphones.mobile_phones', ['headphone', 'headphones', 'earphone', 'earphones']],
    ['mobile', 'electronics.smartphones.mobile_phones', []],
    ['mobiles', 'electronics.smartphones.mobile_phones', []],
    ['smartphone', 'electronics.smartphones.mobile_phones', []],
    ['smartphones', 'electronics.smartphones.mobile_phones', []],
    ['headphone', 'electronics.audio.headphones_earphones', []],
    ['headphones', 'electronics.audio.headphones_earphones', []],
    ['earbuds', 'electronics.audio.headphones_earphones', []],
    ['earphones', 'electronics.audio.headphones_earphones', []],
    ['bulb', 'electronics.lighting', ['bulb holder']],
    ['bulbs', 'electronics.lighting', ['bulb holder']],
    ['led lights', 'electronics.lighting', []],
    ['led light', 'electronics.lighting', []],
    ['bulb holder', 'electronics.lighting_accessories.bulb_holders', []],
    ['extension board', 'electronics.lighting_accessories.extension_boards', []],
    ['extension boards', 'electronics.lighting_accessories.extension_boards', []],
    ['switches', 'electronics.electrical_fittings.switches_boards', []],
    ['switchboard', 'electronics.electrical_fittings.switches_boards', []],
    ['plugs', 'electronics.electrical_fittings.plugs_sockets', []],
    ['sockets', 'electronics.electrical_fittings.plugs_sockets', []],
    ['electrical wire', 'electronics.electrical_fittings.wiring_cables', []],
    ['copper wire', 'electronics.electrical_fittings.wiring_cables', []],
    ['electrical accessories', 'electronics.electrical_fittings', []],
    ['mcb', 'electronics.electrical_fittings.circuit_breakers_mcb', []],
    ['exhaust fan', 'electronics.appliances.fans', []],
    ['room freshener', 'household.supplies.room_fresheners', []],
    ['lpg regulator', 'household.kitchen_gas.lpg_accessories', []],
    ['lpg burner', 'household.kitchen_gas.lpg_accessories', []],
    ['laundry detergent', 'household.cleaning.detergents', []],
    ['fresh fish', 'grocery.meat_poultry.fresh_meat_fish', ['fish curry', 'fish fry', 'fish thali', 'fish finger']],
    ['fish', 'grocery.meat_poultry.fresh_meat_fish', ['fish fry', 'fish curry', 'fish thali', 'fish finger', 'fish fillet cooked']],
    ['raw chicken', 'grocery.meat_poultry.fresh_meat_fish', []],
    ['fresh chicken', 'grocery.meat_poultry.fresh_meat_fish', []],
    ['raw duck', 'grocery.meat_poultry.fresh_meat_fish', []],
    ['duck meat', 'grocery.meat_poultry.fresh_meat_fish', []],
    ['duck', 'grocery.meat_poultry.fresh_meat_fish', ['duck pulao', 'duck curry', 'roast duck', 'roasted duck', 'duck roast', 'chilli duck', 'duck fry', 'duck masala', 'duck thali', 'rubber duck', 'bath duck', 'toy']],
    ['veg manchurian', 'prepared_food.starters_snacks.fried_snacks', []],
    ['gobi manchurian', 'prepared_food.starters_snacks.fried_snacks', []],
    ['manchurian', 'prepared_food.starters_snacks.fried_snacks', []],
    ['carrot fries', 'prepared_food.starters_snacks.fried_snacks', []],
    ['onion rings', 'prepared_food.starters_snacks.fried_snacks', []],
    ['chilli chicken', 'prepared_food.curries_breads.curries_gravies', []],
    ['chilly chicken', 'prepared_food.curries_breads.curries_gravies', []],
    ['chicken chilli', 'prepared_food.curries_breads.curries_gravies', []],
    ['chicken chilly', 'prepared_food.curries_breads.curries_gravies', []],
    ['moong dal', 'grocery.staples.pulses_legumes', []],
    ['masoor dal', 'grocery.staples.pulses_legumes', []],
    ['toor dal', 'grocery.staples.pulses_legumes', []],
    ['chana dal', 'grocery.staples.pulses_legumes', []],
    ['urad dal', 'grocery.staples.pulses_legumes', []],
    ['dal', 'grocery.staples.pulses_legumes', ['dal makhani', 'dal tadka', 'dal fry']],
    ['atta', 'grocery.staples.flour_atta', ['atta noodles', 'rusk', 'biscuit']],
    ['plain paratha', 'prepared_food.curries_breads.roti_paratha', []],
    ['egg maggi', 'prepared_food.fast_food_noodles.prepared_pasta_maggi', []],
    ['eggs', 'grocery.meat_poultry.eggs', ['egg roll', 'egg wrap', 'egg biryani', 'egg briyani', 'egg curry', 'egg fried rice', 'egg thali', 'egg maggi', 'egg magii', 'egg pasta', 'egg noodles', 'egg chowmein', 'egg bhurji', 'egg paratha', 'egg patties', 'egg do pyaza']],
    ['egg', 'grocery.meat_poultry.eggs', ['egg roll', 'egg wrap', 'egg biryani', 'egg briyani', 'egg curry', 'egg fried rice', 'egg thali', 'egg maggi', 'egg magii', 'egg pasta', 'egg noodles', 'egg chowmein', 'egg bhurji', 'egg paratha', 'egg patties', 'egg do pyaza']],
    ['antiseptic', 'pharmacy_wellness.first_aid.antiseptics_bandages', []],
    ['ors', 'pharmacy_wellness.medicines_care.digestive_care', []],
    ['condoms', 'pharmacy_wellness.medicines_care.sexual_wellness', []],
    ['sexual wellness', 'pharmacy_wellness.medicines_care.sexual_wellness', []],
    ['apple', 'fresh_produce.fruits', ['iphone', 'ipad', 'macbook', 'apple phone', 'apple pie', 'apple juice', 'apple cider']],
    ['apples', 'fresh_produce.fruits', ['iphone', 'ipad', 'macbook', 'apple juice']],
    ['dates', 'fresh_produce.fruits', []]
  ];
  for (const [phrase, taxId, excl] of extraVerified) {
    pushEntry(phrase, taxId, 'curated_customer_phrase', { excludedContexts: excl, priority: 96 });
  }

  entries.sort((a, b) => b.wordCount - a.wordCount || b.length - a.length || b.priority - a.priority);
  return Object.freeze(entries);
})();

const OCCASION_PHRASES = Object.freeze([
  {
    occasionId: 'tea_time_snacks',
    phrases: ['something to eat with tea', 'eat with tea', 'snacks for tea', 'snacks with tea', 'tea time snacks', 'tea time', 'evening snacks', 'with tea', 'for tea time'],
    taxonomyIds: RELATED_AND_OCCASION_EXTENSION_POINTS.occasionIntents.tea_time_snacks,
    label: 'Tea-time snacks'
  },
  {
    occasionId: 'breakfast',
    phrases: ['something for breakfast', 'breakfast items', 'breakfast food', 'breakfast essentials', 'for breakfast', 'breakfast'],
    taxonomyIds: RELATED_AND_OCCASION_EXTENSION_POINTS.occasionIntents.breakfast,
    label: 'Breakfast items'
  },
  {
    occasionId: 'household_cleaning',
    phrases: ['things for household cleaning', 'household cleaning items', 'cleaning supplies', 'home cleaning items', 'cleaning products', 'for cleaning'],
    taxonomyIds: RELATED_AND_OCCASION_EXTENSION_POINTS.occasionIntents.household_cleaning,
    label: 'Household cleaning essentials'
  },
  {
    occasionId: 'sweet_after_dinner',
    phrases: ['something sweet after dinner', 'sweet after dinner', 'after dinner dessert', 'something sweet', 'dessert'],
    taxonomyIds: RELATED_AND_OCCASION_EXTENSION_POINTS.occasionIntents.sweet_after_dinner,
    label: 'Sweets & chocolates'
  },
  {
    occasionId: 'chicken_dishes',
    phrases: ['chicken dishes', 'chicken items', 'chicken meal', 'chicken meals', 'chicken food'],
    taxonomyIds: [
      'prepared_food.starters_snacks.chicken_starters',
      'prepared_food.curries_breads.curries_gravies',
      'prepared_food.rice_meals.biryani_pulao',
      'prepared_food.fast_food_noodles.rolls_wraps_shawarma',
      'prepared_food.fast_food_noodles.momos_dumplings'
    ],
    label: 'Prepared chicken dishes'
  }
]);

const NEED_PHRASES = Object.freeze([
  {
    needId: 'dry_skin_care',
    phrases: ['something for dry skin', 'products for dry skin', 'for dry skin', 'dry skin care', 'dry skin', 'hydrating skincare', 'hydration for skin'],
    taxonomyIds: ['beauty.skin_care.moisturizers', 'beauty.skin_care.body_lotions', 'beauty.skin_care.facial_cleansers'],
    excludedTaxonomyIds: ['beauty.skin_care.scrubs'],
    warning: 'Non-medical skin comfort mapping; excludes harsh physical scrubs and implies no dermatological suitability'
  },
  {
    needId: 'dry_hair_care',
    phrases: ['something for dry hair', 'for dry hair', 'for frizzy hair', 'frizzy hair'],
    taxonomyIds: ['beauty.hair_care.conditioner', 'beauty.hair_care.hair_serum', 'beauty.hair_care.hair_oil'],
    excludedTaxonomyIds: [],
    warning: 'Cosmetic hair-care discovery only; no clinical efficacy implied'
  },
  {
    needId: 'sun_protection',
    phrases: ['protection from sun', 'sun protection', 'for sun tan', 'uv protection'],
    taxonomyIds: ['beauty.skin_care.sunscreens'],
    excludedTaxonomyIds: [],
    warning: 'General cosmetic sun protection category lookup'
  }
]);

const MEDICAL_ABSTENTION_TERMS = Object.freeze([
  'acne', 'pimple', 'pimples', 'eczema', 'psoriasis', 'dermatitis', 'fungal infection',
  'infection', 'fever', 'cough', 'cold medicine', 'headache', 'migraine', 'diabetes',
  'diabetic', 'hypertension', 'blood pressure', 'thyroid', 'asthma', 'allergy',
  'prescription', 'antibiotic', 'paracetamol', 'ibuprofen', 'painkiller', 'tablet',
  'capsule', 'cure for', 'treatment for', 'medicine for', 'remedy for'
]);

const OUT_OF_DOMAIN_TERMS = Object.freeze([
  'helicopter', 'airplane', 'aeroplane', 'car tire', 'car tyre', 'brake pad',
  'spare parts', 'flight ticket', 'train ticket', 'hotel booking', 'real estate',
  'laptop motherboard', 'graphics card', 'gpu', 'motorcycle engine', 'cement bag',
  'petrol', 'diesel', 'gold jewellery', 'gold jewelry'
]);

const CONVERSATIONAL_STOPWORDS = new Set([
  'something', 'things', 'thing', 'item', 'items', 'product', 'products',
  'for', 'with', 'to', 'eat', 'buy', 'want', 'need', 'find', 'show', 'me',
  'give', 'get', 'some', 'any', 'good', 'best', 'cheap', 'cheapest', 'affordable',
  'related', 'looking', 'search', 'pls', 'please', 'in', 'of', 'on', 'the', 'a', 'an', 'and', 'or'
]);

const NON_ASCII_SCRIPT_REGEX = /[\u0900-\u09FF]/;

function isWordCovered(text, matchIdx, matchLen) {
  const before = matchIdx === 0 ? ' ' : text[matchIdx - 1];
  const after = matchIdx + matchLen >= text.length ? ' ' : text[matchIdx + matchLen];
  return (before === ' ' || !/[a-z0-9\u0900-\u09ff]/i.test(before)) &&
         (after === ' ' || !/[a-z0-9\u0900-\u09ff]/i.test(after));
}

function findPhraseOccurrences(text, phrase) {
  const results = [];
  if (!text || !phrase) return results;
  let pos = 0;
  while (pos <= text.length - phrase.length) {
    const idx = text.indexOf(phrase, pos);
    if (idx === -1) break;
    if (isWordCovered(text, idx, phrase.length)) {
      results.push({ start: idx, end: idx + phrase.length, text: phrase });
    }
    pos = idx + Math.max(1, phrase.length);
  }
  return results;
}

function overlapsAny(span, occupied) {
  return occupied.some((o) => span.start < o.end && span.end > o.start);
}

/**
 * Detect obviously meaningless / gibberish tokens (consonant runs without vowels,
 * repeated char nonsense, etc.) while never penalizing non-ASCII scripts.
 */
function isPlausibleGibberishOnly(tokens) {
  if (!tokens || tokens.length === 0) return false;
  const meaningfulTokens = tokens.filter((t) => !CONVERSATIONAL_STOPWORDS.has(t));
  if (meaningfulTokens.length === 0) return true;

  for (const tok of meaningfulTokens) {
    if (NON_ASCII_SCRIPT_REGEX.test(tok)) return false;
    if (/^\d+$/.test(tok)) continue;
    // Consonant-only gibberish >= 5 chars or keyboard smash
    if (tok.length >= 6 && !/[aeiouy]/.test(tok)) return true;
    if (/(.)\1\1\1/.test(tok)) return true;
    if (/^(asdf|qwer|zxcv|hjkl|yuio|nmjk|qwerty)/i.test(tok)) return true;
  }
  return false;
}

function resolveEntitiesAndIntents(residualNormalizedText, fullNormalizedText = '') {
  const text = normalizeSearchText(residualNormalizedText || '');
  const fullNorm = normalizeSearchText(fullNormalizedText || text);

  const recognizedEntities = [];
  const brandTargets = [];
  const productLineTargets = [];
  const productTypeTargets = [];
  const taxonomySet = new Set();
  const occasionTargets = [];
  const needTargets = [];
  const ambiguityCandidates = [];
  const warnings = [];
  const excludedTaxonomyTargets = [];
  const matchedSpans = [];

  let medicalAbstention = false;
  let outOfDomainDetected = false;
  let ambiguityTriggered = false;

  if (!text) {
    return {
      recognizedEntities,
      brandTargets,
      productLineTargets,
      productTypeTargets,
      taxonomyTargets: [],
      expandedTaxonomyTargets: [],
      taxonomyMatchMode: 'none',
      occasionTargets,
      needTargets,
      ambiguityCandidates,
      excludedTaxonomyTargets,
      unresolvedTerms: [],
      matchedPhrases: [],
      warnings,
      medicalAbstention,
      outOfDomainDetected,
      ambiguityTriggered
    };
  }

  // 1. Check Medical / Diagnosis Abstention
  for (const term of MEDICAL_ABSTENTION_TERMS) {
    if (containsPhraseWithBoundary(fullNorm, term) || containsPhraseWithBoundary(text, term)) {
      medicalAbstention = true;
      warnings.push(`Medical or therapeutic term '${term}' abstained; clinical suitability is not inferred`);
      recognizedEntities.push({
        type: 'abstained_medical_term',
        value: term,
        matchedText: term,
        source: 'medical_guard'
      });
      break;
    }
  }

  // 2. Check Explicit Out-Of-Domain Guard
  for (const term of OUT_OF_DOMAIN_TERMS) {
    if (containsPhraseWithBoundary(text, normalizeSearchText(term))) {
      outOfDomainDetected = true;
      recognizedEntities.push({
        type: 'out_of_domain_term',
        value: term,
        matchedText: term,
        source: 'domain_guard'
      });
    }
  }

  // If medical abstention triggered without an explicit safe non-medical product noun,
  // abstain completely from returning recommendations.
  // We'll still detect brands/explicit safe nouns if user typed e.g. "sugar free biscuits for diabetic patients",
  // Wait: "something for acne" -> abstain cleanly!

  // 3. Detect Curated Product Lines (highest specificity — handles "Cadbury Dairy Milk"!)
  for (const line of SORTED_PRODUCT_LINES) {
    const blocked = line.excludedPhrases.some((ex) => containsPhraseWithBoundary(text, ex));
    if (blocked) continue;
    const occs = findPhraseOccurrences(text, line.normPhrase);
    for (const occ of occs) {
      if (overlapsAny(occ, matchedSpans)) continue;
      matchedSpans.push(occ);
      if (!productLineTargets.includes(line.lineName)) {
        productLineTargets.push(line.lineName);
      }
      if (line.brand && !brandTargets.includes(line.brand)) {
        brandTargets.push(line.brand);
        recognizedEntities.push({
          type: 'brand',
          value: line.brand,
          matchedText: occ.text,
          source: 'product_line_dictionary'
        });
      }
      if (line.canonicalProductType && !productTypeTargets.includes(line.canonicalProductType)) {
        productTypeTargets.push(line.canonicalProductType);
      }
      taxonomySet.add(line.taxonomyId);
      recognizedEntities.push({
        type: 'product_line',
        value: line.lineName,
        taxonomyId: line.taxonomyId,
        matchedText: occ.text,
        source: 'product_line_dictionary'
      });
    }
  }

  // 4. Detect Explicit Curated Brands
  for (const b of SORTED_BRAND_ALIASES) {
    if (b.canonicalBrand === 'Apple' && b.requireCategoriesOrKeywords.length > 0) {
      const hasAppleTechCtx = b.requireCategoriesOrKeywords.some((kw) =>
        containsPhraseWithBoundary(fullNorm, normalizeSearchText(kw))
      );
      if (!hasAppleTechCtx) continue;
    }
    const occs = findPhraseOccurrences(text, b.normAlias);
    for (const occ of occs) {
      // Do not consume "Dairy Milk" inside "Fresh Dairy Milk", only brand part if brand exists
      if (overlapsAny(occ, matchedSpans)) continue;
      matchedSpans.push(occ);
      if (!brandTargets.includes(b.canonicalBrand)) {
        brandTargets.push(b.canonicalBrand);
        recognizedEntities.push({
          type: 'brand',
          value: b.canonicalBrand,
          matchedText: occ.text,
          source: 'brand_dictionary'
        });
      }
    }
  }

  // 5. Check Occasion Phrases BEFORE generic word match so "something to eat with tea"
  // does NOT match beverage "tea" leaves!
  for (const occDef of OCCASION_PHRASES) {
    for (const rawPhrase of occDef.phrases) {
      const pNorm = normalizeSearchText(rawPhrase);
      const occs = findPhraseOccurrences(text, pNorm);
      for (const occ of occs) {
        if (overlapsAny(occ, matchedSpans)) continue;
        // Guard bare 'breakfast' if user explicitly searched 'breakfast cereal'
        if (pNorm === 'breakfast' && containsPhraseWithBoundary(text, 'breakfast cereal')) continue;
        matchedSpans.push(occ);
        if (!occasionTargets.includes(occDef.occasionId)) {
          occasionTargets.push(occDef.occasionId);
          recognizedEntities.push({
            type: 'occasion',
            value: occDef.occasionId,
            matchedText: occ.text,
            source: 'occasion_extension_points'
          });
        }
        for (const tId of occDef.taxonomyIds) {
          taxonomySet.add(tId);
        }
      }
    }
  }

  // 6. Check Need Phrases (e.g. "something for dry skin")
  if (!medicalAbstention) {
    for (const needDef of NEED_PHRASES) {
      for (const rawPhrase of needDef.phrases) {
        const pNorm = normalizeSearchText(rawPhrase);
        const occs = findPhraseOccurrences(text, pNorm);
        for (const occ of occs) {
          if (overlapsAny(occ, matchedSpans)) continue;
          matchedSpans.push(occ);
          if (!needTargets.includes(needDef.needId)) {
            needTargets.push(needDef.needId);
            recognizedEntities.push({
              type: 'need',
              value: needDef.needId,
              matchedText: occ.text,
              source: 'curated_need_dictionary'
            });
          }
          for (const tId of needDef.taxonomyIds) taxonomySet.add(tId);
          for (const exId of needDef.excludedTaxonomyIds) {
            if (!excludedTaxonomyTargets.includes(exId)) excludedTaxonomyTargets.push(exId);
          }
          if (needDef.warning && !warnings.includes(needDef.warning)) {
            warnings.push(needDef.warning);
          }
        }
      }
    }
  }

  // 7. Check Ambiguous Phrases BEFORE falling back to single-token taxonomy guesses
  // e.g. "coconut oil", "oil", "cream" when not already consumed by specific phrases like "coconut hair oil" or "cooking oil"
  const sortedAmbiguous = [...AMBIGUOUS_ALIASES]
    .filter((a) => !['tea', 'milk'].includes(normalizeSearchText(a.alias)))
    .sort((a, b) => normalizeSearchText(b.alias).length - normalizeSearchText(a.alias).length);

  for (const amb of sortedAmbiguous) {
    const aNorm = normalizeSearchText(amb.alias);
    const occs = findPhraseOccurrences(text, aNorm);
    for (const occ of occs) {
      if (overlapsAny(occ, matchedSpans)) continue;
      // Check if a longer taxonomy phrase covers this exact position (e.g. "coconut hair oil" or "face cream" or "ice cream")
      const longerMatch = CUSTOMER_TAXONOMY_PHRASES.find((tp) => {
        if (tp.length <= aNorm.length) return false;
        const excluded = tp.excludedContexts.some((ex) => containsPhraseWithBoundary(fullNorm, ex) || containsPhraseWithBoundary(text, ex));
        if (excluded) return false;
        return findPhraseOccurrences(text, tp.normPhrase).some((to) => occ.start >= to.start && occ.end <= to.end);
      });
      if (longerMatch) continue;

      // Also check "coconut oil" in cooking vs hair oil context when explicitly qualified
      if (aNorm === 'oil' && (containsPhraseWithBoundary(text, 'cooking') || containsPhraseWithBoundary(text, 'edible') || containsPhraseWithBoundary(text, 'hair'))) {
        continue;
      }
      if (aNorm === 'cream' && (containsPhraseWithBoundary(text, 'biscuit') || containsPhraseWithBoundary(text, 'ice') || containsPhraseWithBoundary(text, 'moisturiz'))) {
        continue;
      }

      matchedSpans.push(occ);
      ambiguityTriggered = true;
      for (const candidateId of amb.ambiguityCandidates) {
        if (!ambiguityCandidates.some((c) => c.taxonomyId === candidateId)) {
          const node = getTaxonomyNode(candidateId);
          ambiguityCandidates.push({
            taxonomyId: candidateId,
            label: node ? node.label : candidateId,
            reason: amb.reason
          });
        }
      }
      recognizedEntities.push({
        type: 'ambiguous_term',
        value: amb.alias,
        matchedText: occ.text,
        source: 'ambiguous_aliases'
      });
      warnings.push(amb.reason);
    }
  }

  // 8. Check Specific Taxonomy, Multilingual & Category Aliases (longest phrase first)
  if (!medicalAbstention) {
    for (const tp of CUSTOMER_TAXONOMY_PHRASES) {
      const blocked = tp.excludedContexts.some((ex) =>
        containsPhraseWithBoundary(fullNorm, ex) || containsPhraseWithBoundary(text, ex)
      );
      if (blocked) continue;

      const occs = findPhraseOccurrences(text, tp.normPhrase);
      for (const occ of occs) {
        if (overlapsAny(occ, matchedSpans)) continue;
        matchedSpans.push(occ);
        taxonomySet.add(tp.taxonomyId);
        if (tp.canonicalProductType && !productTypeTargets.includes(tp.canonicalProductType)) {
          productTypeTargets.push(tp.canonicalProductType);
        }
        recognizedEntities.push({
          type: 'taxonomy',
          value: tp.taxonomyId,
          language: tp.language,
          matchedText: occ.text,
          source: tp.source
        });
      }
    }
  } else {
    warnings.push('Suppressed product taxonomy mapping due to medical or therapeutic intent abstention');
  }

  // 9. Check Unverified Regional Aliases explicitly (mark review required, do NOT silently promote as confirmed taxonomy)
  for (const unv of UNVERIFIED_REVIEW_ALIASES) {
    const uNorm = normalizeSearchText(unv.alias);
    const occs = findPhraseOccurrences(text, uNorm);
    for (const occ of occs) {
      if (overlapsAny(occ, matchedSpans)) continue;
      warnings.push(`Regional alias '${unv.alias}' (${unv.language}) is unverified (${unv.note}); kept as lexical candidate`);
      recognizedEntities.push({
        type: 'unverified_regional_alias',
        value: unv.alias,
        proposedCanonicalTerm: unv.proposedCanonicalTerm,
        matchedText: occ.text,
        verified: false,
        source: 'unverified_review_aliases'
      });
    }
  }

  // Compute residual unresolved tokens after subtracting all matched spans and stopwords
  const matchedTokensMask = new Array(text.length).fill(false);
  for (const span of matchedSpans) {
    for (let i = span.start; i < span.end && i < text.length; i += 1) {
      matchedTokensMask[i] = true;
    }
  }

  let unmasked = '';
  for (let i = 0; i < text.length; i += 1) {
    unmasked += matchedTokensMask[i] ? ' ' : text[i];
  }
  const unresolvedTerms = unmasked
    .trim()
    .split(/\s+/)
    .filter((t) => t && !CONVERSATIONAL_STOPWORDS.has(t));

  // If ambiguity triggered AND there are no concrete taxonomy targets resolved, keep taxonomyTargets empty
  const taxonomyTargets = ambiguityTriggered && taxonomySet.size === 0
    ? []
    : Array.from(taxonomySet);

  let taxonomyMatchMode = 'none';
  if (taxonomyTargets.length > 0) {
    if (occasionTargets.length > 0 || needTargets.length > 0) {
      taxonomyMatchMode = 'occasion_expansion';
    } else {
      const hasBranch = taxonomyTargets.some((id) => {
        const node = getTaxonomyNode(id);
        return node && (node.nodeType === 'root' || node.nodeType === 'category');
      });
      taxonomyMatchMode = hasBranch ? 'descendants' : 'exact';
    }
  }

  const expandedTaxonomyTargets = [];
  if (taxonomyTargets.length > 0) {
    const expSet = new Set();
    for (const tid of taxonomyTargets) {
      const node = getTaxonomyNode(tid);
      if (!node) continue;
      if (node.nodeType === 'leaf') {
        expSet.add(tid);
      } else {
        for (const desc of getTaxonomyDescendants(tid)) {
          if (desc.nodeType === 'leaf' && !excludedTaxonomyTargets.includes(desc.id)) {
            expSet.add(desc.id);
          }
        }
      }
    }
    expandedTaxonomyTargets.push(...expSet);
  }

  return {
    recognizedEntities,
    brandTargets,
    productLineTargets,
    productTypeTargets,
    taxonomyTargets,
    expandedTaxonomyTargets,
    taxonomyMatchMode,
    occasionTargets,
    needTargets,
    ambiguityCandidates,
    excludedTaxonomyTargets,
    unresolvedTerms,
    matchedPhrases: matchedSpans.map((s) => s.text),
    warnings,
    medicalAbstention,
    outOfDomainDetected,
    ambiguityTriggered
  };
}

module.exports = {
  resolveEntitiesAndIntents,
  isPlausibleGibberishOnly,
  CONVERSATIONAL_STOPWORDS,
  MEDICAL_ABSTENTION_TERMS,
  OUT_OF_DOMAIN_TERMS
};
