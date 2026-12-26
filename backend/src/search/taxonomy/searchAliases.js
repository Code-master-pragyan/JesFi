'use strict';

/**
 * Controlled Multilingual & Category Search Alias Dictionary (Phase 2B.1)
 *
 * Foundational data structure ONLY — NOT yet active in Phase 2A production search routes.
 *
 * Explicitly separates:
 * - exactEquivalents (true linguistic equivalents preserving product identity)
 * - transliterationVariants (verified Romanized Hindi / Assamese equivalents)
 * - spellingVariants (deterministic orthography differences)
 * - categoryAliases (phrase -> taxonomy category/branch)
 * - ambiguousTerms (multi-target terms that MUST NOT resolve to a single arbitrary node)
 * - relatedConcepts & occasionExtensionPoints (discovery hints, NEVER unrestricted synonyms)
 * - unverifiedAliases (explicitly marked requiresReview: true, verified: false)
 */

const EXACT_EQUIVALENT_ALIASES = Object.freeze([
  { alias: 'moisturiser', canonicalTerm: 'moisturizer', taxonomyIds: ['beauty.skin_care.moisturizers'], language: 'en', verified: true },
  { alias: 'moisturizer', canonicalTerm: 'moisturizer', taxonomyIds: ['beauty.skin_care.moisturizers'], language: 'en', verified: true },
  { alias: 'tomato', canonicalTerm: 'tomato', taxonomyIds: ['fresh_produce.vegetables.fresh_vegetables'], language: 'en', verified: true },
  { alias: 'বিলাহী', canonicalTerm: 'tomato', taxonomyIds: ['fresh_produce.vegetables.fresh_vegetables'], language: 'as', verified: true },
  { alias: 'दही', canonicalTerm: 'curd', taxonomyIds: ['grocery.dairy.curd_yogurt'], language: 'hi', verified: true },
  { alias: 'दूध', canonicalTerm: 'milk', taxonomyIds: ['grocery.dairy.milk'], language: 'hi', excludedContexts: ['milk chocolate', 'dairy milk chocolate'], verified: true },
  { alias: 'গাখীৰ', canonicalTerm: 'milk', taxonomyIds: ['grocery.dairy.milk'], language: 'as', excludedContexts: ['milk chocolate', 'dairy milk chocolate'], verified: true },
  { alias: 'पंखा', canonicalTerm: 'electric fan', taxonomyIds: ['electronics.appliances.fans'], language: 'hi', boundaryMode: 'word', verified: true },
  { alias: 'चावल', canonicalTerm: 'rice', taxonomyIds: ['grocery.staples.rice_grains'], language: 'hi', verified: true },
  { alias: 'মিঠাতেল', canonicalTerm: 'mustard oil', taxonomyIds: ['grocery.staples.cooking_oils'], language: 'as', verified: true },
  { alias: 'momo', canonicalTerm: 'momos', taxonomyIds: ['prepared_food.fast_food_noodles.momos_dumplings'], language: 'en', verified: true },
  { alias: 'momos', canonicalTerm: 'momos', taxonomyIds: ['prepared_food.fast_food_noodles.momos_dumplings'], language: 'en', verified: true },
  { alias: 'chowmein', canonicalTerm: 'chowmein', taxonomyIds: ['prepared_food.fast_food_noodles.chowmein_noodles'], language: 'en', verified: true },
  { alias: 'chow mein', canonicalTerm: 'chowmein', taxonomyIds: ['prepared_food.fast_food_noodles.chowmein_noodles'], language: 'en', verified: true },
  { alias: 'water', canonicalTerm: 'drinking water', taxonomyIds: ['beverages.cold_drinks_juices.drinking_water'], language: 'en', excludedContexts: ['micellar water', 'rose water', 'toilet water', 'coconut water'], verified: true }
]);

const TRANSLITERATION_ALIASES = Object.freeze([
  { alias: 'doodh', canonicalTerm: 'milk', taxonomyIds: ['grocery.dairy.milk'], language: 'hi-Latn', excludedContexts: ['milk chocolate', 'cadbury dairy milk', 'dairy milk chocolate', 'dairy milk silk'], verified: true },
  { alias: 'dudh', canonicalTerm: 'milk', taxonomyIds: ['grocery.dairy.milk'], language: 'hi-Latn', excludedContexts: ['milk chocolate', 'cadbury dairy milk', 'dairy milk chocolate', 'dairy milk silk'], verified: true },
  { alias: 'gakhir', canonicalTerm: 'milk', taxonomyIds: ['grocery.dairy.milk'], language: 'as-Latn', excludedContexts: ['milk chocolate', 'cadbury dairy milk', 'dairy milk chocolate', 'dairy milk silk'], verified: true },
  { alias: 'pankha', canonicalTerm: 'electric fan', taxonomyIds: ['electronics.appliances.fans'], language: 'hi-Latn', boundaryMode: 'word', verified: true },
  { alias: 'bilahi', canonicalTerm: 'tomato', taxonomyIds: ['fresh_produce.vegetables.fresh_vegetables'], language: 'as-Latn', verified: true },
  { alias: 'tamatar', canonicalTerm: 'tomato', taxonomyIds: ['fresh_produce.vegetables.fresh_vegetables'], language: 'hi-Latn', verified: true },
  { alias: 'dahi', canonicalTerm: 'curd', taxonomyIds: ['grocery.dairy.curd_yogurt'], language: 'hi-Latn', verified: true },
  { alias: 'chawal', canonicalTerm: 'rice', taxonomyIds: ['grocery.staples.rice_grains'], language: 'hi-Latn', verified: true },
  { alias: 'mithatel', canonicalTerm: 'mustard oil', taxonomyIds: ['grocery.staples.cooking_oils'], language: 'as-Latn', verified: true },
  { alias: 'mitha tel', canonicalTerm: 'mustard oil', taxonomyIds: ['grocery.staples.cooking_oils'], language: 'as-Latn', verified: true },
  { alias: 'aloo', canonicalTerm: 'potato', taxonomyIds: ['fresh_produce.vegetables.root_vegetables'], language: 'hi-Latn', verified: true },
  { alias: 'pyaz', canonicalTerm: 'onion', taxonomyIds: ['fresh_produce.vegetables.root_vegetables'], language: 'hi-Latn', verified: true },
  { alias: 'pyaaz', canonicalTerm: 'onion', taxonomyIds: ['fresh_produce.vegetables.root_vegetables'], language: 'hi-Latn', verified: true },
  { alias: 'biskut', canonicalTerm: 'biscuits', taxonomyIds: ['grocery.snacks_bakery.biscuits_cookies'], language: 'hi-Latn', verified: true },
  { alias: 'haldi', canonicalTerm: 'turmeric', taxonomyIds: ['grocery.staples.spices_masala'], language: 'hi-Latn', verified: true },
  { alias: 'rou', canonicalTerm: 'rohu fish', taxonomyIds: ['grocery.meat_poultry.fresh_meat_fish'], language: 'as-Latn', excludedContexts: ['curry', 'biryani', 'thali', 'fry'], verified: true },
  { alias: 'borali', canonicalTerm: 'freshwater fish', taxonomyIds: ['grocery.meat_poultry.fresh_meat_fish'], language: 'as-Latn', verified: true },
  { alias: 'pulau', canonicalTerm: 'pulao', taxonomyIds: ['prepared_food.rice_meals.biryani_pulao'], language: 'hi-Latn', verified: true },
  { alias: 'pokora', canonicalTerm: 'pakoda', taxonomyIds: ['prepared_food.starters_snacks.fried_snacks'], language: 'as-Latn', verified: true },
  { alias: 'pakoda', canonicalTerm: 'pakora', taxonomyIds: ['prepared_food.starters_snacks.fried_snacks'], language: 'hi-Latn', verified: true }
]);

const SPELLING_VARIANT_ALIASES = Object.freeze([
  { alias: 'facewash', canonicalTerm: 'face wash', taxonomyIds: ['beauty.skin_care.face_wash'], language: 'en', verified: true },
  { alias: 'handwash', canonicalTerm: 'hand wash', taxonomyIds: ['beauty.personal_care.body_wash'], language: 'en', verified: true },
  { alias: 'dishwash', canonicalTerm: 'dishwash', taxonomyIds: ['household.cleaning.dishwashing'], language: 'en', verified: true },
  { alias: 'tometo', canonicalTerm: 'tomato', taxonomyIds: ['fresh_produce.vegetables.fresh_vegetables'], language: 'en', verified: true },
  { alias: 'biscut', canonicalTerm: 'biscuits', taxonomyIds: ['grocery.snacks_bakery.biscuits_cookies'], language: 'en', verified: true },
  { alias: 'chiken', canonicalTerm: 'chicken', taxonomyIds: ['grocery.meat_poultry.fresh_meat_fish'], language: 'en', excludedContexts: ['curry', 'biryani', 'momo', 'roll', 'wrap', 'pakoda', 'pokora', 'lolipop', 'lollipop', 'burger', 'sandwich', 'chowmein', 'maggi', 'dry fry', '65', 'wing', 'drumstick', 'nugget', 'paratha', 'kulcha', 'shawarma', 'thali'], verified: true },
  { alias: 'bulp', canonicalTerm: 'bulb', taxonomyIds: ['electronics.lighting_accessories.lighting'], language: 'en', excludedContexts: ['holder'], verified: true },
  { alias: 'shampo', canonicalTerm: 'shampoo', taxonomyIds: ['beauty.hair_care.shampoo'], language: 'en', verified: true },
  { alias: 'moduler', canonicalTerm: 'modular', taxonomyIds: ['electronics.electrical_fittings.switches_boards'], language: 'en', verified: true },
  { alias: 'cheiling', canonicalTerm: 'ceiling', taxonomyIds: ['electronics.lighting_accessories.lighting'], language: 'en', verified: true },
  { alias: 'paner', canonicalTerm: 'paneer', taxonomyIds: ['grocery.dairy.paneer'], language: 'en', excludedContexts: ['masala', 'fried rice', 'paratha', 'momo', 'roll', 'pizza', 'burger', 'sandwich', 'tikka'], verified: true },
  { alias: 'lolipop', canonicalTerm: 'chicken lollipop', taxonomyIds: ['prepared_food.starters_snacks.chicken_starters'], language: 'en', verified: true },
  { alias: 'omlette', canonicalTerm: 'omelette', taxonomyIds: ['prepared_food.starters_snacks.egg_breakfast_dishes'], language: 'en', verified: true },
  { alias: 'room freshner', canonicalTerm: 'room freshener', taxonomyIds: ['household.supplies.room_fresheners'], language: 'en', verified: true },
  { alias: 'briyani', canonicalTerm: 'biryani', taxonomyIds: ['prepared_food.rice_meals.biryani_pulao'], language: 'en', verified: true },
  { alias: 'sabdwich', canonicalTerm: 'sandwich', taxonomyIds: ['prepared_food.fast_food_noodles.burgers_sandwiches'], language: 'en', verified: true },
  { alias: 'magii', canonicalTerm: 'prepared maggi', taxonomyIds: ['prepared_food.fast_food_noodles.prepared_pasta_maggi'], language: 'en', excludedContexts: ['2 minute', 'masala noodles', 'atta noodles', 'cup noodles', 'grocery', 'ketchup', 'sauce'], verified: true },
  { alias: 'dail', canonicalTerm: 'dal', taxonomyIds: ['grocery.staples.pulses_legumes'], language: 'en', excludedContexts: ['daily', 'dal makhani', 'dal tadka', 'dal fry'], verified: true },
  { alias: 'mong dal', canonicalTerm: 'moong dal', taxonomyIds: ['grocery.staples.pulses_legumes'], language: 'en', verified: true },
  { alias: 'mong dail', canonicalTerm: 'moong dal', taxonomyIds: ['grocery.staples.pulses_legumes'], language: 'en', verified: true },
  { alias: 'moong dail', canonicalTerm: 'moong dal', taxonomyIds: ['grocery.staples.pulses_legumes'], language: 'en', verified: true },
  { alias: 'masoor dail', canonicalTerm: 'masoor dal', taxonomyIds: ['grocery.staples.pulses_legumes'], language: 'en', verified: true },
  { alias: 'masur dal', canonicalTerm: 'masoor dal', taxonomyIds: ['grocery.staples.pulses_legumes'], language: 'en', verified: true },
  { alias: 'masur dail', canonicalTerm: 'masoor dal', taxonomyIds: ['grocery.staples.pulses_legumes'], language: 'en', verified: true },
  { alias: 'ata', canonicalTerm: 'atta', taxonomyIds: ['grocery.staples.flour_atta'], language: 'hi-Latn', excludedContexts: ['rusk', 'noodles', 'biscuit', 'bata', 'slipper', 'shoe', 'sandal'], verified: true },
  { alias: 'poori', canonicalTerm: 'puri', taxonomyIds: ['prepared_food.curries_breads.roti_paratha'], language: 'hi-Latn', excludedContexts: ['puri sabji', 'puri bhaji', 'puri with bhaji', 'poori sabji', 'poori bhaji', 'pani puri', 'panipuri', 'sev puri', 'bhel puri', 'dahi puri', 'masala puri'], verified: true },
  { alias: 'puri', canonicalTerm: 'puri', taxonomyIds: ['prepared_food.curries_breads.roti_paratha'], language: 'hi-Latn', excludedContexts: ['puri sabji', 'puri bhaji', 'puri with bhaji', 'poori sabji', 'poori bhaji', 'pani puri', 'panipuri', 'sev puri', 'bhel puri', 'dahi puri', 'masala puri'], verified: true },
  { alias: 'chicken chilly', canonicalTerm: 'chilli chicken', taxonomyIds: ['prepared_food.curries_breads.curries_gravies'], language: 'en', verified: true },
  { alias: 'chiken chilly', canonicalTerm: 'chilli chicken', taxonomyIds: ['prepared_food.curries_breads.curries_gravies'], language: 'en', verified: true }
]);

const CATEGORY_ALIASES = Object.freeze([
  { alias: 'skin care', canonicalTerm: 'skin care', taxonomyIds: ['beauty.skin_care'], language: 'en', verified: true },
  { alias: 'skincare', canonicalTerm: 'skin care', taxonomyIds: ['beauty.skin_care'], language: 'en', verified: true },
  { alias: 'hair care', canonicalTerm: 'hair care', taxonomyIds: ['beauty.hair_care'], language: 'en', verified: true },
  { alias: 'haircare', canonicalTerm: 'hair care', taxonomyIds: ['beauty.hair_care'], language: 'en', verified: true },
  { alias: 'personal care', canonicalTerm: 'personal care', taxonomyIds: ['beauty'], language: 'en', verified: true },
  { alias: 'dairy products', canonicalTerm: 'dairy products', taxonomyIds: ['grocery.dairy'], language: 'en', verified: true },
  { alias: 'dairy', canonicalTerm: 'dairy products', taxonomyIds: ['grocery.dairy'], language: 'en', verified: true },
  { alias: 'breakfast items', canonicalTerm: 'breakfast items', taxonomyIds: ['grocery.breakfast_packaged'], language: 'en', verified: true },
  { alias: 'household essentials', canonicalTerm: 'household essentials', taxonomyIds: ['household'], language: 'en', verified: true },
  { alias: 'cold drinks', canonicalTerm: 'cold drinks', taxonomyIds: ['beverages.cold_drinks_juices'], language: 'en', verified: true },
  { alias: 'baby care', canonicalTerm: 'baby care', taxonomyIds: ['baby_care'], language: 'en', verified: true },
  { alias: 'cooking oil', canonicalTerm: 'cooking oil', taxonomyIds: ['grocery.staples.cooking_oils'], language: 'en', verified: true },
  { alias: 'mustard oil', canonicalTerm: 'mustard oil', taxonomyIds: ['grocery.staples.cooking_oils'], language: 'en', verified: true },
  { alias: 'hair oil', canonicalTerm: 'hair oil', taxonomyIds: ['beauty.hair_care.hair_oil'], language: 'en', verified: true },
  { alias: 'tea tree face wash', canonicalTerm: 'tea tree face wash', taxonomyIds: ['beauty.skin_care.face_wash'], language: 'en', verified: true },
  { alias: 'drinking tea', canonicalTerm: 'tea', taxonomyIds: ['beverages.hot_beverages.tea'], language: 'en', verified: true },
  { alias: 'chai', canonicalTerm: 'tea', taxonomyIds: ['beverages.hot_beverages.tea'], language: 'hi-Latn', excludedContexts: ['tea tree'], verified: true },
  { alias: 'food', canonicalTerm: 'prepared food', taxonomyIds: ['prepared_food'], language: 'en', verified: true },
  { alias: 'fast food', canonicalTerm: 'fast food', taxonomyIds: ['prepared_food.fast_food_noodles'], language: 'en', verified: true },
  { alias: 'restaurant meals', canonicalTerm: 'restaurant meals', taxonomyIds: ['prepared_food'], language: 'en', verified: true },
  { alias: 'chicken dishes', canonicalTerm: 'chicken dishes', taxonomyIds: ['prepared_food.starters_snacks.chicken_starters'], language: 'en', verified: true },
  { alias: 'smartphones', canonicalTerm: 'smartphones', taxonomyIds: ['electronics.smartphones.mobile_phones'], language: 'en', verified: true },
  { alias: 'mobile phones', canonicalTerm: 'mobile phones', taxonomyIds: ['electronics.smartphones.mobile_phones'], language: 'en', verified: true },
  { alias: 'electrical accessories', canonicalTerm: 'electrical accessories', taxonomyIds: ['electronics.electrical_fittings'], language: 'en', verified: true },
  { alias: 'led lights', canonicalTerm: 'led lighting', taxonomyIds: ['electronics.lighting_accessories.lighting'], language: 'en', verified: true },
  { alias: 'fresh fish', canonicalTerm: 'fresh fish', taxonomyIds: ['grocery.meat_poultry.fresh_meat_fish'], language: 'en', verified: true },
  { alias: 'laundry detergent', canonicalTerm: 'laundry detergent', taxonomyIds: ['household.cleaning.laundry_detergent'], language: 'en', verified: true }
]);

// Ambiguous aliases MUST NEVER silently pick a single taxonomy node.
const AMBIGUOUS_ALIASES = Object.freeze([
  {
    alias: 'oil',
    ambiguityCandidates: ['grocery.staples.cooking_oils', 'beauty.hair_care.hair_oil', 'baby_care.essentials.baby_skincare'],
    reason: '"oil" spans edible cooking oils, hair oils, and baby skin oils',
    verified: true
  },
  {
    alias: 'coconut oil',
    ambiguityCandidates: ['grocery.staples.cooking_oils', 'beauty.hair_care.hair_oil'],
    reason: 'Edible coconut oil belongs in cooking_oils while cosmetic coconut oil belongs in hair_care.hair_oil',
    verified: true
  },
  {
    alias: 'cream',
    ambiguityCandidates: ['beauty.skin_care.face_creams', 'beauty.skin_care.moisturizers', 'grocery.dairy'],
    reason: 'Can refer to skincare cream or edible dairy cream',
    verified: true
  },
  {
    alias: 'tea',
    ambiguityCandidates: ['beverages.hot_beverages.tea'],
    excludedPhraseContexts: ['tea tree', 'tea tree face wash', 'tea tree oil', 'green tea face'],
    boundaryMode: 'phrase_guard',
    reason: 'Beverage tea must be guarded against "tea tree" skincare compounds during token analysis',
    verified: true
  },
  {
    alias: 'milk',
    ambiguityCandidates: ['grocery.dairy.milk'],
    excludedPhraseContexts: ['milk chocolate', 'cadbury dairy milk', 'dairy milk chocolate', 'dairy milk silk', 'milk soap', 'almond milk lotion'],
    boundaryMode: 'phrase_guard',
    reason: 'Plain dairy milk must be distinguished from chocolate confectionery bars (Cadbury Dairy Milk / Milk Chocolate) while preserving Fresh Dairy Milk and Amul Dairy Milk',
    verified: true
  }
]);

// Regional candidates explicitly awaiting verification before becoming authoritative aliases
const UNVERIFIED_REVIEW_ALIASES = Object.freeze([
  {
    alias: 'saul',
    proposedCanonicalTerm: 'rice',
    proposedTaxonomyIds: ['grocery.staples.rice_grains'],
    language: 'as-Latn',
    verified: false,
    requiresReview: true,
    note: 'Assamese Romanization varies between saul / chaul; awaiting regional merchant verification'
  },
  {
    alias: 'doi',
    proposedCanonicalTerm: 'curd',
    proposedTaxonomyIds: ['grocery.dairy.curd_yogurt'],
    language: 'as-Latn',
    verified: false,
    requiresReview: true,
    note: 'Romanized Assamese curd term; check overlap with non-food terms before promotion'
  },
  {
    alias: 'alu',
    proposedCanonicalTerm: 'potato',
    proposedTaxonomyIds: ['fresh_produce.vegetables.root_vegetables'],
    language: 'as-Latn',
    verified: false,
    requiresReview: true,
    note: 'Regional transliteration variant alongside aloo'
  }
]);

// Discovery extension points for Phase 2B.2+ occasion & intent mapping (NOT synonyms, NOT active)
const RELATED_AND_OCCASION_EXTENSION_POINTS = Object.freeze({
  occasionIntents: Object.freeze({
    breakfast: Object.freeze(['grocery.dairy.milk', 'grocery.meat_poultry.eggs', 'grocery.snacks_bakery.bakery_bread', 'grocery.breakfast_packaged.cereals', 'grocery.breakfast_packaged.oats', 'beverages.hot_beverages.tea', 'beverages.hot_beverages.coffee', 'prepared_food.starters_snacks.egg_breakfast_dishes', 'prepared_food.curries_breads.roti_paratha']),
    tea_time_snacks: Object.freeze(['grocery.snacks_bakery.biscuits_cookies', 'grocery.snacks_bakery.rusk', 'grocery.snacks_bakery.namkeen', 'grocery.snacks_bakery.chips', 'prepared_food.starters_snacks.fried_snacks', 'prepared_food.fast_food_noodles.momos_dumplings']),
    household_cleaning: Object.freeze(['household.cleaning.laundry_detergent', 'household.cleaning.dishwashing', 'household.cleaning.floor_cleaners', 'household.cleaning.toilet_cleaners', 'household.cleaning.surface_cleaners', 'household.cleaning.cleaning_tools']),
    sweet_after_dinner: Object.freeze(['grocery.snacks_bakery.chocolates_sweets'])
  }),
  complementaryPairs: Object.freeze({
    'beverages.hot_beverages.tea': Object.freeze(['grocery.snacks_bakery.biscuits_cookies', 'grocery.snacks_bakery.rusk']),
    'beauty.hair_care.shampoo': Object.freeze(['beauty.hair_care.conditioner']),
    'grocery.snacks_bakery.bakery_bread': Object.freeze(['grocery.dairy.butter', 'grocery.breakfast_packaged.sauces_spreads'])
  })
});

module.exports = {
  EXACT_EQUIVALENT_ALIASES,
  TRANSLITERATION_ALIASES,
  SPELLING_VARIANT_ALIASES,
  CATEGORY_ALIASES,
  AMBIGUOUS_ALIASES,
  UNVERIFIED_REVIEW_ALIASES,
  RELATED_AND_OCCASION_EXTENSION_POINTS
};
