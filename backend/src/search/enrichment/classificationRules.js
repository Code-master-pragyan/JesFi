'use strict';

/**
 * Validated Evidence-Based Product Classification Rules (Phase 2B.2)
 *
 * Each rule specifies:
 * - ruleId, ruleVersion
 * - targetTaxonomyId (must exist in TAXONOMY_VERSION)
 * - canonicalProductType
 * - positivePhrases (word/phrase-boundary matched)
 * - requiredContext (optional phrases that must also appear if ambiguous)
 * - excludedContext (phrases that suppress false positive matches)
 * - categoryHints (existing legacy operational categories for corroboration boost)
 * - allowDescriptionFallback (whether description-only match is sufficient when name lacks type)
 * - evidenceStrength ('strong' | 'moderate')
 * - priority (higher wins within same source tier)
 */

const { getTaxonomyNode } = require('../taxonomy/taxonomyService');
const { normalizeSearchText } = require('./normalizer');

const ENRICHMENT_RULE_VERSION = '2026-12.3';

function rule(def) {
  return Object.freeze({
    requiredContext: Object.freeze([]),
    excludedContext: Object.freeze([]),
    categoryHints: Object.freeze([]),
    allowDescriptionFallback: true,
    evidenceStrength: 'strong',
    priority: 90,
    ruleVersion: ENRICHMENT_RULE_VERSION,
    ...def,
    positivePhrases: Object.freeze([...(def.positivePhrases || [])]),
    requiredContext: Object.freeze([...(def.requiredContext || [])]),
    excludedContext: Object.freeze([...(def.excludedContext || [])]),
    categoryHints: Object.freeze([...(def.categoryHints || [])])
  });
}

const CLASSIFICATION_RULES = Object.freeze([
  // =========================================================================
  // 1. BEAUTY & PERSONAL CARE
  // =========================================================================
  rule({
    ruleId: 'R_SKIN_FACE_WASH',
    targetTaxonomyId: 'beauty.skin_care.face_wash',
    canonicalProductType: 'face wash',
    positivePhrases: ['face wash', 'facewash', 'facial wash', 'tea tree face wash'],
    excludedContext: ['detergent', 'laundry', 'dishwash'],
    categoryHints: ['Beauty & Fashion', 'Pharmacy', 'Grocery'],
    priority: 98
  }),
  rule({
    ruleId: 'R_SKIN_FACIAL_CLEANSER',
    targetTaxonomyId: 'beauty.skin_care.facial_cleansers',
    canonicalProductType: 'facial cleanser',
    positivePhrases: ['facial cleanser', 'face cleanser', 'skin cleanser', 'micellar water', 'cleansing lotion'],
    categoryHints: ['Beauty & Fashion', 'Pharmacy'],
    priority: 96
  }),
  rule({
    ruleId: 'R_SKIN_MOISTURIZER',
    targetTaxonomyId: 'beauty.skin_care.moisturizers',
    canonicalProductType: 'moisturizer',
    positivePhrases: ['moisturizer cream', 'moisturiser cream', 'moisturizer', 'moisturiser', 'moisturizing cream', 'moisturising cream', 'hydrating cream', 'hydrating gel', 'soft cream'],
    excludedContext: ['baby', 'infant', 'sunscreen', 'body lotion', 'hair'],
    categoryHints: ['Beauty & Fashion', 'Pharmacy', 'Grocery'],
    priority: 96
  }),
  rule({
    ruleId: 'R_SKIN_BODY_LOTION',
    targetTaxonomyId: 'beauty.skin_care.body_lotions',
    canonicalProductType: 'body lotion',
    positivePhrases: ['body lotion', 'body milk lotion', 'deep moisture lotion', 'moisturizing lotion', 'moisturising lotion', 'deep moisture'],
    excludedContext: ['shampoo', 'soap', 'body wash'],
    categoryHints: ['Beauty & Fashion', 'Pharmacy', 'Grocery'],
    priority: 96
  }),
  rule({
    ruleId: 'R_SKIN_SUNSCREEN',
    targetTaxonomyId: 'beauty.skin_care.sunscreens',
    canonicalProductType: 'sunscreen',
    positivePhrases: ['sunscreen', 'sunscreen lotion', 'sunscreen gel', 'sunblock', 'uv protection lotion'],
    categoryHints: ['Beauty & Fashion', 'Pharmacy'],
    priority: 98
  }),
  rule({
    ruleId: 'R_SKIN_FACE_SERUM',
    targetTaxonomyId: 'beauty.skin_care.face_serums',
    canonicalProductType: 'face serum',
    positivePhrases: ['face serum', 'facial serum', 'vitamin c serum', 'niacinamide serum', 'hyaluronic serum'],
    excludedContext: ['hair serum'],
    categoryHints: ['Beauty & Fashion', 'Pharmacy'],
    priority: 97
  }),
  rule({
    ruleId: 'R_SKIN_FACE_CREAM',
    targetTaxonomyId: 'beauty.skin_care.face_creams',
    canonicalProductType: 'face cream',
    positivePhrases: ['face cream', 'day cream', 'night cream', 'moisturizer cream', 'cold cream'],
    excludedContext: ['baby', 'infant', 'ice cream'],
    categoryHints: ['Beauty & Fashion', 'Grocery'],
    priority: 92
  }),
  rule({
    ruleId: 'R_SKIN_FACE_MASK',
    targetTaxonomyId: 'beauty.skin_care.face_masks',
    canonicalProductType: 'face mask',
    positivePhrases: ['sheet mask', 'clay mask', 'clay face mask', 'peel off mask', 'charcoal face mask', 'charcoal mask', 'charcoal peel', 'face mask', 'face pack'],
    excludedContext: ['surgical', 'n95', 'kn95', 'pollution'],
    categoryHints: ['Beauty & Fashion'],
    priority: 95
  }),
  rule({
    ruleId: 'R_SKIN_SCRUB',
    targetTaxonomyId: 'beauty.skin_care.scrubs',
    canonicalProductType: 'scrub',
    positivePhrases: ['face scrub', 'facial scrub', 'exfoliating scrub', 'walnut scrub', 'body scrub'],
    excludedContext: ['utensil', 'steel scrub', 'dish'],
    categoryHints: ['Beauty & Fashion'],
    priority: 96
  }),
  rule({
    ruleId: 'R_HAIR_SHAMPOO',
    targetTaxonomyId: 'beauty.hair_care.shampoo',
    canonicalProductType: 'shampoo',
    positivePhrases: ['shampoo', 'anti dandruff shampoo', 'tea tree shampoo', 'shampo'],
    excludedContext: ['baby shampoo', 'infant'],
    categoryHints: ['Beauty & Fashion', 'Grocery', 'Pharmacy'],
    priority: 98
  }),
  rule({
    ruleId: 'R_HAIR_CONDITIONER',
    targetTaxonomyId: 'beauty.hair_care.conditioner',
    canonicalProductType: 'conditioner',
    positivePhrases: ['hair conditioner', 'conditioner'],
    excludedContext: ['fabric conditioner', 'air conditioner'],
    categoryHints: ['Beauty & Fashion', 'Grocery'],
    priority: 96
  }),
  rule({
    ruleId: 'R_HAIR_OIL',
    targetTaxonomyId: 'beauty.hair_care.hair_oil',
    canonicalProductType: 'hair oil',
    positivePhrases: ['hair oil', 'coconut hair oil', 'amla hair oil', 'almond hair oil', 'onion hair oil', 'scalp oil'],
    excludedContext: ['cooking', 'edible', 'mustard', 'kitchen'],
    categoryHints: ['Beauty & Fashion', 'Grocery', 'Pharmacy'],
    priority: 98
  }),
  rule({
    ruleId: 'R_HAIR_SERUM',
    targetTaxonomyId: 'beauty.hair_care.hair_serum',
    canonicalProductType: 'hair serum',
    positivePhrases: ['hair serum', 'anti frizz serum'],
    categoryHints: ['Beauty & Fashion'],
    priority: 97
  }),
  rule({
    ruleId: 'R_HAIR_MASK',
    targetTaxonomyId: 'beauty.hair_care.hair_masks',
    canonicalProductType: 'hair mask',
    positivePhrases: ['hair mask', 'hair spa cream'],
    categoryHints: ['Beauty & Fashion'],
    priority: 95
  }),
  rule({
    ruleId: 'R_PERSONAL_SOAP',
    targetTaxonomyId: 'beauty.personal_care.soap',
    canonicalProductType: 'bath soap',
    positivePhrases: ['bath soap', 'bathing soap', 'bathing bar', 'cream beauty bathing bar', 'soap bar', 'soap'],
    excludedContext: ['dish soap', 'dishwash', 'utensil soap', 'utensil', 'tub pack', 'liquid soap', 'detergent', 'laundry', 'baby soap', 'soap free'],
    categoryHints: ['Grocery', 'Beauty & Fashion', 'Pharmacy'],
    priority: 93
  }),
  rule({
    ruleId: 'R_PERSONAL_BODY_WASH',
    targetTaxonomyId: 'beauty.personal_care.body_wash',
    canonicalProductType: 'body wash',
    positivePhrases: ['body wash', 'shower gel', 'handwash liquid', 'hand wash liquid', 'foaming hand wash', 'hand wash refill'],
    excludedContext: ['detergent', 'laundry', 'washing powder', 'clothes', 'hand wash feel'],
    categoryHints: ['Beauty & Fashion', 'Grocery', 'Pharmacy'],
    priority: 96
  }),
  rule({
    ruleId: 'R_PERSONAL_TOOTHPASTE',
    targetTaxonomyId: 'beauty.personal_care.toothpaste',
    canonicalProductType: 'toothpaste',
    positivePhrases: ['toothpaste', 'tooth paste', 'dental cream', 'tooth powder'],
    categoryHints: ['Grocery', 'Pharmacy', 'Beauty & Fashion'],
    priority: 97
  }),
  rule({
    ruleId: 'R_PERSONAL_TOOTHBRUSH',
    targetTaxonomyId: 'beauty.personal_care.toothbrush',
    canonicalProductType: 'toothbrush',
    positivePhrases: ['toothbrush', 'tooth brush', 'toothbrushes'],
    categoryHints: ['Grocery', 'Pharmacy', 'Beauty & Fashion'],
    priority: 97
  }),
  rule({
    ruleId: 'R_PERSONAL_ORAL_CARE',
    targetTaxonomyId: 'beauty.personal_care.oral_care',
    canonicalProductType: 'oral care',
    positivePhrases: ['mouthwash', 'dental floss', 'tongue cleaner'],
    categoryHints: ['Pharmacy', 'Grocery', 'Beauty & Fashion'],
    priority: 95
  }),
  rule({
    ruleId: 'R_PERSONAL_DEODORANT',
    targetTaxonomyId: 'beauty.personal_care.deodorants',
    canonicalProductType: 'deodorant',
    positivePhrases: ['deodorant', 'body spray', 'perfume', 'roll on', 'eau de parfum'],
    categoryHints: ['Beauty & Fashion'],
    priority: 95
  }),
  rule({
    ruleId: 'R_PERSONAL_SHAVING',
    targetTaxonomyId: 'beauty.personal_care.shaving_grooming',
    canonicalProductType: 'shaving grooming',
    positivePhrases: ['shaving foam', 'shaving cream', 'shaving gel', 'shaving razor', 'aftershave', 'beard oil'],
    categoryHints: ['Beauty & Fashion', 'Grocery'],
    priority: 95
  }),
  rule({
    ruleId: 'R_PERSONAL_HYGIENE',
    targetTaxonomyId: 'beauty.personal_care.feminine_hygiene',
    canonicalProductType: 'sanitary pads',
    positivePhrases: ['sanitary pad', 'sanitary pads', 'sanitary napkin', 'pantyliner', 'period pad'],
    categoryHints: ['Pharmacy', 'Grocery', 'Beauty & Fashion'],
    priority: 97
  }),

  // =========================================================================
  // 2. BABY CARE
  // =========================================================================
  rule({
    ruleId: 'R_BABY_DIAPERS',
    targetTaxonomyId: 'baby_care.essentials.diapers',
    canonicalProductType: 'diapers',
    positivePhrases: ['diaper', 'diapers', 'baby diapers', 'diaper pants', 'pant style diapers'],
    categoryHints: ['Pharmacy', 'Grocery'],
    priority: 98
  }),
  rule({
    ruleId: 'R_BABY_WIPES',
    targetTaxonomyId: 'baby_care.essentials.baby_wipes',
    canonicalProductType: 'baby wipes',
    positivePhrases: ['baby wipes', 'infant wipes', 'baby wet wipes'],
    categoryHints: ['Pharmacy', 'Grocery'],
    priority: 98
  }),
  rule({
    ruleId: 'R_BABY_SKINCARE',
    targetTaxonomyId: 'baby_care.essentials.baby_skincare',
    canonicalProductType: 'baby skincare',
    positivePhrases: ['infant baby mild lotion', 'baby mild lotion', 'infant lotion', 'baby lotion', 'baby moisturizing lotion', 'infant baby cream', 'baby cream', 'baby massage oil', 'baby oil', 'baby powder', 'diaper rash cream'],
    categoryHints: ['Pharmacy', 'Beauty & Fashion', 'Grocery'],
    priority: 98
  }),
  rule({
    ruleId: 'R_BABY_BATH',
    targetTaxonomyId: 'baby_care.essentials.baby_bath',
    canonicalProductType: 'baby bath',
    positivePhrases: ['baby wash', 'baby shampoo', 'baby soap', 'head to toe baby wash'],
    categoryHints: ['Pharmacy', 'Grocery'],
    priority: 98
  }),

  // =========================================================================
  // 3. HOUSEHOLD ESSENTIALS
  // =========================================================================
  rule({
    ruleId: 'R_HH_DETERGENT',
    targetTaxonomyId: 'household.cleaning.laundry_detergent',
    canonicalProductType: 'laundry detergent',
    positivePhrases: ['laundry detergent', 'detergent powder', 'washing powder', 'liquid detergent', 'detergent bar', 'detergent', 'fabric conditioner'],
    categoryHints: ['Grocery'],
    priority: 97
  }),
  rule({
    ruleId: 'R_HH_DISHWASH',
    targetTaxonomyId: 'household.cleaning.dishwashing',
    canonicalProductType: 'dishwash',
    positivePhrases: ['dishwash gel', 'dishwash liquid', 'dishwashing gel', 'dishwashing liquid', 'dishwash bar', 'dishwash tub', 'utensil cleaner', 'utensil soap', 'dishwash'],
    categoryHints: ['Grocery'],
    priority: 97
  }),
  rule({
    ruleId: 'R_HH_FLOOR_CLEANER',
    targetTaxonomyId: 'household.cleaning.floor_cleaners',
    canonicalProductType: 'floor cleaner',
    positivePhrases: ['floor cleaner', 'disinfectant surface floor cleaner', 'phenyl', 'citronella phenyl'],
    categoryHints: ['Grocery'],
    priority: 96
  }),
  rule({
    ruleId: 'R_HH_TOILET_CLEANER',
    targetTaxonomyId: 'household.cleaning.toilet_cleaners',
    canonicalProductType: 'toilet cleaner',
    positivePhrases: ['toilet cleaner', 'toilet bowl cleaner', 'lavatory cleaner'],
    categoryHints: ['Grocery'],
    priority: 97
  }),
  rule({
    ruleId: 'R_HH_SURFACE_CLEANER',
    targetTaxonomyId: 'household.cleaning.surface_cleaners',
    canonicalProductType: 'surface cleaner',
    positivePhrases: ['glass cleaner', 'kitchen cleaner', 'surface cleaner', 'colin spray'],
    categoryHints: ['Grocery'],
    priority: 95
  }),
  rule({
    ruleId: 'R_HH_TOOLS',
    targetTaxonomyId: 'household.cleaning.cleaning_tools',
    canonicalProductType: 'cleaning tools',
    positivePhrases: ['floor mop', 'cleaning broom', 'scrub pad', 'steel scrubber', 'toilet brush'],
    categoryHints: ['Grocery'],
    priority: 93
  }),
  rule({
    ruleId: 'R_HH_TISSUE',
    targetTaxonomyId: 'household.supplies.tissue_paper',
    canonicalProductType: 'tissue paper',
    positivePhrases: ['tissue paper', 'facial tissue', 'toilet roll', 'kitchen towel roll', 'paper napkin'],
    categoryHints: ['Grocery'],
    priority: 95
  }),
  rule({
    ruleId: 'R_HH_GARBAGE_BAGS',
    targetTaxonomyId: 'household.supplies.garbage_bags',
    canonicalProductType: 'garbage bags',
    positivePhrases: ['garbage bag', 'garbage bags', 'trash bag', 'trash bags'],
    categoryHints: ['Grocery'],
    priority: 96
  }),
  rule({
    ruleId: 'R_HH_PEST',
    targetTaxonomyId: 'household.supplies.pest_repellents',
    canonicalProductType: 'mosquito repellent',
    positivePhrases: ['mosquito repellent', 'mosquito coil', 'liquid vaporizer refill', 'insect spray'],
    categoryHints: ['Grocery'],
    priority: 95
  }),
  rule({
    ruleId: 'R_HH_ROOM_FRESHENER',
    targetTaxonomyId: 'household.supplies.room_fresheners',
    canonicalProductType: 'room freshener',
    positivePhrases: ['room freshener', 'room freshner', 'air freshener', 'room spray'],
    categoryHints: ['Grocery', 'Household'],
    priority: 96
  }),
  rule({
    ruleId: 'R_HH_LPG_ACCESSORIES',
    targetTaxonomyId: 'household.kitchen_gas.lpg_accessories',
    canonicalProductType: 'lpg accessory',
    positivePhrases: ['lpg burner', 'lpg regulator', 'gas regulator', 'gas burner'],
    categoryHints: ['Others', 'Electronics', 'Household'],
    priority: 96
  }),

  // =========================================================================
  // 4. GROCERY — DAIRY, STAPLES, SNACKS & BREAKFAST
  // =========================================================================
  rule({
    ruleId: 'R_DAIRY_MILK',
    targetTaxonomyId: 'grocery.dairy.milk',
    canonicalProductType: 'milk',
    positivePhrases: ['toned milk', 'full cream milk', 'cow milk', 'fresh dairy milk', 'dairy milk', 'skimmed milk', 'milk', 'doodh', 'dudh', 'gakhir', 'গাখীৰ', 'दूध'],
    excludedContext: ['cadbury dairy milk', 'dairy milk silk', 'dairy milk chocolate', 'milk chocolate', 'chocolate milk', 'chocolate flavored milk', 'condensed milk', 'milk powder', 'milk bikis', 'milk rusk', 'rusk', 'face wash', 'lotion', 'soap', 'cream beauty', 'almond milk lotion', 'ice cream', 'butter', 'cheese', 'paneer', 'curd'],
    categoryHints: ['Grocery', 'Dairy', 'Food'],
    priority: 94
  }),
  rule({
    ruleId: 'R_DAIRY_CURD',
    targetTaxonomyId: 'grocery.dairy.curd_yogurt',
    canonicalProductType: 'curd',
    positivePhrases: ['fresh curd', 'curd', 'dahi', 'yogurt', 'yoghurt', 'greek yogurt', 'दही'],
    categoryHints: ['Grocery', 'Dairy', 'Food'],
    priority: 95
  }),
  rule({
    ruleId: 'R_DAIRY_PANEER',
    targetTaxonomyId: 'grocery.dairy.paneer',
    canonicalProductType: 'paneer',
    positivePhrases: ['paneer', 'malai paneer', 'fresh paneer', 'paner'],
    categoryHints: ['Grocery', 'Dairy', 'Food'],
    priority: 96
  }),
  rule({
    ruleId: 'R_DAIRY_BUTTER',
    targetTaxonomyId: 'grocery.dairy.butter',
    canonicalProductType: 'butter',
    positivePhrases: ['pasteurised butter', 'pasteurized butter', 'table butter', 'salted butter', 'unsalted butter', 'butter'],
    excludedContext: ['peanut butter', 'almond butter', 'body butter', 'cocoa butter'],
    categoryHints: ['Grocery', 'Dairy', 'Food'],
    priority: 94
  }),
  rule({
    ruleId: 'R_DAIRY_CHEESE',
    targetTaxonomyId: 'grocery.dairy.cheese',
    canonicalProductType: 'cheese',
    positivePhrases: ['processed cheese', 'cheese slices', 'cheese block', 'cheese cubes', 'mozzarella cheese', 'cheddar cheese', 'cheese spread', 'pizza cheese', 'cheese'],
    excludedContext: ['paneer', 'cottage cheese', 'pizza'],
    categoryHints: ['Grocery', 'Dairy', 'Food'],
    priority: 94
  }),
  rule({
    ruleId: 'R_STAPLE_RICE',
    targetTaxonomyId: 'grocery.staples.rice_grains',
    canonicalProductType: 'rice',
    positivePhrases: ['basmati rice', 'sona masoori rice', 'johar rice', 'brown rice', 'rice', 'chawal', 'चावल', 'poha', 'flattened rice'],
    excludedContext: ['rice bran oil', 'rice flour', 'rice water', 'rice face'],
    categoryHints: ['Grocery'],
    priority: 94
  }),
  rule({
    ruleId: 'R_STAPLE_FLOUR',
    targetTaxonomyId: 'grocery.staples.flour_atta',
    canonicalProductType: 'atta',
    positivePhrases: ['chakki atta', 'wheat flour', 'whole wheat atta', 'aashirvaad ata', 'ashirwad ata', 'wheat ata', 'atta', 'ata', 'maida', 'besan', 'rice flour', 'sooji', 'suji', 'rava'],
    excludedContext: ['rusk', 'noodles', 'biscuit', 'bata', 'slipper', 'shoe', 'sandal'],
    categoryHints: ['Grocery'],
    priority: 94
  }),
  rule({
    ruleId: 'R_STAPLE_PULSES',
    targetTaxonomyId: 'grocery.staples.pulses_legumes',
    canonicalProductType: 'pulses',
    positivePhrases: ['toor dal', 'toor dail', 'arhar dal', 'arhar dail', 'moong dal', 'moong dail', 'mong dal', 'mong dail', 'masoor dal', 'masoor dail', 'masur dal', 'masur dail', 'chana dal', 'chana dail', 'urad dal', 'urad dail', 'dal', 'dail', 'rajma', 'kabuli chana', 'lentils', 'pulses'],
    excludedContext: ['daily', 'dal makhani', 'dal tadka', 'dal fry'],
    categoryHints: ['Grocery'],
    priority: 94
  }),
  rule({
    ruleId: 'R_STAPLE_COOKING_OIL',
    targetTaxonomyId: 'grocery.staples.cooking_oils',
    canonicalProductType: 'cooking oil',
    positivePhrases: ['cooking oil', 'edible coconut oil', 'virgin edible coconut oil', 'mustard oil', 'kachi ghani', 'refined oil', 'sunflower oil', 'soybean oil', 'rice bran oil', 'olive oil', 'mithatel', 'mitha tel', 'মিঠাতেল'],
    excludedContext: ['hair oil', 'scalp', 'baby oil', 'massage oil', 'body oil', 'beauty', 'cosmetic'],
    categoryHints: ['Grocery'],
    priority: 97
  }),
  rule({
    ruleId: 'R_STAPLE_GHEE',
    targetTaxonomyId: 'grocery.staples.ghee',
    canonicalProductType: 'ghee',
    positivePhrases: ['cow ghee', 'desi ghee', 'pure ghee', 'ghee', 'clarified butter'],
    categoryHints: ['Grocery', 'Dairy'],
    priority: 95
  }),
  rule({
    ruleId: 'R_STAPLE_SPICES',
    targetTaxonomyId: 'grocery.staples.spices_masala',
    canonicalProductType: 'spices',
    positivePhrases: ['garam masala', 'turmeric powder', 'haldi powder', 'haldi', 'chilli powder', 'coriander powder', 'cumin seeds', 'jeera', 'black pepper', 'masala'],
    excludedContext: ['noodles', 'oats', 'chips', 'chai', 'kurkure', 'snack', 'munch', 'puff', 'corn puff', 'namkeen', 'bhujia', 'curry cut', 'paneer butter', 'chicken butter', 'paneer masala'],
    categoryHints: ['Grocery'],
    priority: 92
  }),
  rule({
    ruleId: 'R_STAPLE_SALT_SUGAR',
    targetTaxonomyId: 'grocery.staples.salt_sugar',
    canonicalProductType: 'salt or sugar',
    positivePhrases: ['iodized salt', 'table salt', 'rock salt', 'white sugar', 'cane sugar', 'sugar', 'jaggery', 'namak', 'cheeni'],
    excludedContext: ['sugar free', 'zero sugar', 'zero calorie', 'low sugar', 'no added sugar', 'reduced sugar', 'cola', 'soda', 'drink', 'biscuit', 'biscuits', 'oats', 'oral rehydration'],
    categoryHints: ['Grocery'],
    priority: 92
  }),
  rule({
    ruleId: 'R_SNACK_BISCUITS',
    targetTaxonomyId: 'grocery.snacks_bakery.biscuits_cookies',
    canonicalProductType: 'biscuits',
    positivePhrases: ['biscuits', 'biscuit', 'cookies', 'cookie', 'digestive biscuits', 'cream biscuits', 'marie biscuits'],
    categoryHints: ['Grocery', 'Food', 'Bakery'],
    priority: 96
  }),
  rule({
    ruleId: 'R_SNACK_RUSK',
    targetTaxonomyId: 'grocery.snacks_bakery.rusk',
    canonicalProductType: 'rusk',
    positivePhrases: ['rusk', 'toast rusk', 'suji rusk', 'elaichi rusk'],
    categoryHints: ['Grocery', 'Bakery', 'Food'],
    priority: 97
  }),
  rule({
    ruleId: 'R_SNACK_CHIPS',
    targetTaxonomyId: 'grocery.snacks_bakery.chips',
    canonicalProductType: 'chips',
    positivePhrases: ['potato chips', 'potato crisps', 'banana chips', 'banana wafers', 'salted wafers', 'chips', 'crisps', 'wafers', 'nachos', 'tortilla chips', 'popcorn', 'corn puff'],
    categoryHints: ['Grocery', 'Food'],
    priority: 95
  }),
  rule({
    ruleId: 'R_SNACK_NAMKEEN',
    targetTaxonomyId: 'grocery.snacks_bakery.namkeen',
    canonicalProductType: 'namkeen',
    positivePhrases: ['namkeen', 'bhujia', 'aloo bhujia', 'khatta meetha', 'mixture', 'chanachur', 'makhana'],
    categoryHints: ['Grocery', 'Food'],
    priority: 95
  }),
  rule({
    ruleId: 'R_SNACK_CHOCOLATE',
    targetTaxonomyId: 'grocery.snacks_bakery.chocolates_sweets',
    canonicalProductType: 'chocolate',
    positivePhrases: ['milk chocolate', 'dark chocolate', 'chocolate bar', 'chocolate', 'chocolates', 'candy', 'toffee', 'mithai', 'gulab jamun', 'rasgulla'],
    excludedContext: ['chocolate milk', 'chocolate flavored milk', 'chocolate syrup', 'chocolate oats', 'chocolate biscuit', 'chocolate cookies'],
    categoryHints: ['Food', 'Grocery', 'Gift & Cake'],
    priority: 96
  }),
  rule({
    ruleId: 'R_BAKERY_BREAD',
    targetTaxonomyId: 'grocery.snacks_bakery.bakery_bread',
    canonicalProductType: 'bread',
    positivePhrases: ['brown bread', 'white bread', 'whole wheat bread', 'multigrain bread', 'sandwich bread', 'bread', 'pav', 'burger bun'],
    categoryHints: ['Bakery', 'Food', 'Grocery'],
    priority: 95
  }),
  rule({
    ruleId: 'R_BF_CEREALS',
    targetTaxonomyId: 'grocery.breakfast_packaged.cereals',
    canonicalProductType: 'breakfast cereals',
    positivePhrases: ['cornflakes', 'corn flakes', 'chocos', 'breakfast cereal'],
    categoryHints: ['Grocery', 'Food'],
    priority: 96
  }),
  rule({
    ruleId: 'R_BF_OATS',
    targetTaxonomyId: 'grocery.breakfast_packaged.oats',
    canonicalProductType: 'oats',
    positivePhrases: ['rolled oats', 'masala oats', 'instant oats', 'oats', 'muesli'],
    categoryHints: ['Grocery', 'Food'],
    priority: 96
  }),
  rule({
    ruleId: 'R_BF_NOODLES',
    targetTaxonomyId: 'grocery.breakfast_packaged.instant_noodles',
    canonicalProductType: 'instant noodles',
    positivePhrases: ['instant noodles', 'masala noodles', 'cup noodles', 'noodles', 'hakka noodles'],
    categoryHints: ['Grocery', 'Food'],
    priority: 95
  }),
  rule({
    ruleId: 'R_BF_PASTA',
    targetTaxonomyId: 'grocery.breakfast_packaged.pasta',
    canonicalProductType: 'pasta',
    positivePhrases: ['pasta', 'penne pasta', 'macaroni', 'vermicelli', 'sewai'],
    categoryHints: ['Grocery', 'Food'],
    priority: 95
  }),
  rule({
    ruleId: 'R_BF_SAUCES',
    targetTaxonomyId: 'grocery.breakfast_packaged.sauces_spreads',
    canonicalProductType: 'sauces or spreads',
    positivePhrases: ['tomato ketchup', 'ketchup', 'chilli sauce', 'soy sauce', 'peanut butter', 'mixed fruit jam', 'honey', 'mango pickle'],
    categoryHints: ['Grocery', 'Food'],
    priority: 95
  }),
  rule({
    ruleId: 'R_MEAT_FISH',
    targetTaxonomyId: 'grocery.meat_poultry.fresh_meat_fish',
    canonicalProductType: 'meat or fish',
    positivePhrases: ['chicken curry cut', 'chicken breast', 'boneless chicken', 'broiler chicken', 'fresh chicken', 'fresh chiken', 'local chicken meat', 'local chiken meat', 'local chicken', 'fresh duck meat', 'duck meat', 'local duck', 'duck curry cut', 'duck', 'mutton', 'rohu fish', 'rohu', 'rou', 'katla fish', 'catla', 'katla', 'chanda', 'borali', 'prawns', 'chiken'],
    excludedContext: ['loaded', 'biryani', 'briyani', 'pulao', 'pulau', 'curry masala', 'chicken curry', 'chiken curry', 'egg curry', 'kadai', 'handi', 'korma', 'hydrabadi', 'mughlai', 'momo', 'momos', 'roll', 'rolls', 'wrap', 'shawarma', 'pakoda', 'pakora', 'pokora', 'lollipop', 'lolipop', 'burger', 'sandwich', 'sabdwich', 'chowmein', 'chow mein', 'maggi', 'maggie', 'magii', 'dry fry', '65', 'wing', 'wings', 'drumstick', 'drumsticks', 'leg piece', 'finger', 'tandoori', 'tandori', 'nugget', 'nuggets', 'thali', 'paratha', 'kulcha', 'soup', 'thukpa', 'fried rice', 'butter chicken', 'chilly chicken', 'chicken chilly', 'crispy chicken', 'kfc style', 'hot spicy', 'duck pulao', 'duck curry', 'roast duck', 'roasted duck', 'duck roast', 'chilli duck', 'duck fry', 'duck masala', 'duck thali', 'rubber duck', 'bath duck', 'toy'],
    categoryHints: ['Fish And Meat', 'Meat & Poultry', 'Fish & Meat'],
    priority: 96
  }),
  rule({
    ruleId: 'R_EGGS',
    targetTaxonomyId: 'grocery.meat_poultry.eggs',
    canonicalProductType: 'eggs',
    positivePhrases: ['farm eggs', 'brown eggs', 'white eggs', 'hen eggs', 'eggs'],
    categoryHints: ['Grocery', 'Food', 'Dairy'],
    priority: 95
  }),

  // =========================================================================
  // 5. FRUITS & VEGETABLES
  // =========================================================================
  rule({
    ruleId: 'R_PRODUCE_FRUITS',
    targetTaxonomyId: 'fresh_produce.fruits.fresh_fruits',
    canonicalProductType: 'fresh fruit',
    positivePhrases: ['shimla apple', 'fresh apples', 'apples', 'apple', 'banana', 'bananas', 'robusta banana', 'alphonso mango', 'mango', 'mangoes', 'nagpur orange', 'orange', 'oranges', 'pomegranate', 'grapes', 'watermelon', 'tender coconut', 'green coconut', 'coconut', 'nariyal', 'dates', 'papaya', 'guava'],
    excludedContext: ['juice', 'drink', 'fruit drink', 'mango drink', 'sip pack', 'tetra', 'maaza', 'frooti', 'nectar', 'chips', 'wafers', 'crisps', 'flavour', 'flavor', 'candy', 'soap', 'shampoo', 'jam', 'oil', 'hair oil', 'cooking oil', 'lassi', 'shake', 'mojito', 'cake', 'bingsu', 'splash', 'iphone', 'ipad', 'macbook', 'airpods', 'laptop', 'charger', 'cable', 'gb', 'tb', '5g', '4g', 'electronics', 'orange carrot', 'orange carrots'],
    categoryHints: ['Fruits', 'Fruits & Vegetables'],
    priority: 94
  }),
  rule({
    ruleId: 'R_PRODUCE_VEG',
    targetTaxonomyId: 'fresh_produce.vegetables.fresh_vegetables',
    canonicalProductType: 'fresh vegetable',
    positivePhrases: ['tomato', 'tomatoes', 'fresh farm tomatoes', 'tamatar', 'bilahi', 'বিলাহী', 'cucumber', 'brinjal', 'bhindi', 'okra', 'cauliflower', 'cabbage', 'capsicum', 'pumpkin', 'squash', 'lemon'],
    excludedContext: ['ketchup', 'soup', 'chips', 'sauce', 'puree', 'pickle', 'lemon tea', 'lemon soda', 'eno lemon', 'mojito', 'cold drink', 'soft drink', 'soda', 'drink', 'beverage', 'sprite', 'limca', 'lemonade', 'dishwash', 'soap', 'cleaner', 'floor', 'detergent'],
    categoryHints: ['Vegetables', 'Fruits & Vegetables'],
    priority: 94
  }),
  rule({
    ruleId: 'R_PRODUCE_LEAFY',
    targetTaxonomyId: 'fresh_produce.vegetables.leafy_vegetables',
    canonicalProductType: 'leafy vegetable',
    positivePhrases: ['fresh spinach', 'spinach', 'palak', 'fenugreek leaves', 'methi'],
    categoryHints: ['Vegetables'],
    priority: 94
  }),
  rule({
    ruleId: 'R_PRODUCE_ROOT',
    targetTaxonomyId: 'fresh_produce.vegetables.root_vegetables',
    canonicalProductType: 'root vegetable',
    positivePhrases: ['farm potatoes', 'potato', 'potatoes', 'red onions', 'onion', 'onions', 'ginger', 'garlic', 'carrots', 'carrot', 'gajar', 'beetroot', 'peas', 'green peas', 'radish', 'mooli', 'sweet potato'],
    excludedContext: ['chips', 'crisps', 'wafers', 'namkeen', 'bhujia', 'snack', 'munch', 'oil', 'paste', 'powder', 'shampoo', 'carrot fries', 'onion rings', 'crispy onion rings', 'french fries', 'carrot cake', 'carrot halwa', 'gajar halwa'],
    categoryHints: ['Vegetables'],
    priority: 94
  }),
  rule({
    ruleId: 'R_PRODUCE_HERBS',
    targetTaxonomyId: 'fresh_produce.vegetables.herbs',
    canonicalProductType: 'fresh herbs',
    positivePhrases: ['coriander leaves', 'fresh coriander', 'mint leaves', 'curry leaves'],
    categoryHints: ['Vegetables'],
    priority: 94
  }),

  // =========================================================================
  // 6. BEVERAGES
  // =========================================================================
  rule({
    ruleId: 'R_BEV_TEA',
    targetTaxonomyId: 'beverages.hot_beverages.tea',
    canonicalProductType: 'tea',
    positivePhrases: ['black tea', 'green tea', 'assam tea', 'leaf tea', 'masala chai', 'tata tea gold', 'tata tea', 'taj mahal tea', 'red label tea', 'tea leaves', 'chai patti', 'tea'],
    excludedContext: ['tea tree', 'face wash', 'shampoo', 'serum', 'cream', 'lotion', 'biscuit', 'biscuits', 'rusk', 'tea time', 'evening tea', 'pound cake', 'cake'],
    categoryHints: ['Grocery', 'Food'],
    priority: 95
  }),
  rule({
    ruleId: 'R_BEV_COFFEE',
    targetTaxonomyId: 'beverages.hot_beverages.coffee',
    canonicalProductType: 'coffee',
    positivePhrases: ['instant coffee', 'filter coffee', 'roasted coffee', 'coffee'],
    excludedContext: ['scrub', 'face wash', 'body wash', 'candy', 'chocolate'],
    categoryHints: ['Grocery', 'Food'],
    priority: 94
  }),
  rule({
    ruleId: 'R_BEV_SOFT_DRINK',
    targetTaxonomyId: 'beverages.cold_drinks_juices.soft_drinks',
    canonicalProductType: 'soft drink',
    positivePhrases: ['soft drink', 'carbonated beverage', 'cola', 'coca cola', 'thums up', 'sprite', 'fanta', 'limca', 'soda water'],
    categoryHints: ['Grocery', 'Food'],
    priority: 96
  }),
  rule({
    ruleId: 'R_BEV_JUICE',
    targetTaxonomyId: 'beverages.cold_drinks_juices.fruit_juices',
    canonicalProductType: 'fruit juice',
    positivePhrases: ['fruit juice', 'mango drink', 'orange juice', 'apple juice', 'mixed fruit juice', 'maaza', 'frooti', 'tropicana', 'real juice'],
    categoryHints: ['Grocery', 'Food'],
    priority: 96
  }),
  rule({
    ruleId: 'R_BEV_WATER',
    targetTaxonomyId: 'beverages.cold_drinks_juices.drinking_water',
    canonicalProductType: 'drinking water',
    positivePhrases: ['mineral water', 'packaged drinking water', 'spring water', 'bisleri water'],
    excludedContext: ['micellar water', 'rose water'],
    categoryHints: ['Grocery', 'Food'],
    priority: 97
  }),
  rule({
    ruleId: 'R_BEV_ENERGY',
    targetTaxonomyId: 'beverages.cold_drinks_juices.energy_drinks',
    canonicalProductType: 'energy drink',
    positivePhrases: ['energy drink', 'red bull', 'sting energy', 'electrolyte drink'],
    categoryHints: ['Grocery', 'Food'],
    priority: 97
  }),
  rule({
    ruleId: 'R_BEV_DAIRY_DRINKS',
    targetTaxonomyId: 'beverages.cold_drinks_juices.dairy_drinks',
    canonicalProductType: 'dairy drink',
    positivePhrases: ['chocolate milk', 'chocolate flavored milk', 'flavored milk', 'lassi', 'masala chaas', 'buttermilk'],
    categoryHints: ['Grocery', 'Dairy', 'Food'],
    priority: 97
  }),

  // =========================================================================
  // 7. ELECTRONICS & APPLIANCES
  // =========================================================================
  rule({
    ruleId: 'R_ELEC_FAN',
    targetTaxonomyId: 'electronics.appliances.fans',
    canonicalProductType: 'electric fan',
    positivePhrases: ['ceiling fan', 'pedestal fan', 'stand fan', 'table fan', 'wall fan', 'exhaust fan', 'electric fan', 'fan', 'pankha', 'पंखा', 'exhaust'],
    excludedContext: ['infant', 'baby', 'lotion', 'cream', 'powder'],
    categoryHints: ['Electronics'],
    priority: 97
  }),
  rule({
    ruleId: 'R_ELEC_IRON',
    targetTaxonomyId: 'electronics.appliances.electric_irons',
    canonicalProductType: 'electric iron',
    positivePhrases: ['dry electric iron', 'steam iron', 'dry iron', 'electric iron', 'steam press'],
    categoryHints: ['Electronics'],
    priority: 97
  }),
  rule({
    ruleId: 'R_ELEC_SMALL_APPL',
    targetTaxonomyId: 'electronics.appliances.small_appliances',
    canonicalProductType: 'small appliance',
    positivePhrases: ['electric kettle', 'mixer grinder', 'induction cooktop', 'room heater', 'water heater', 'hair dryer', 'air cooler', 'desert air cooler', 'room cooler'],
    categoryHints: ['Electronics'],
    priority: 95
  }),
  rule({
    ruleId: 'R_ELEC_LIGHTING',
    targetTaxonomyId: 'electronics.lighting_accessories.lighting',
    canonicalProductType: 'lighting',
    positivePhrases: ['inverter led lamp', 'led lamp', 'led bulb', 'led bulp', 'ceiling bulb', 'ceiling bulp', 'cheiling bulp', 'watt bulb', 'watt bulp', 'tube light', 'batten light', 'emergency light', 'led torch', 'bulp'],
    excludedContext: ['holder', 'bulb holder', 'bulp holder'],
    categoryHints: ['Electronics'],
    priority: 96
  }),
  rule({
    ruleId: 'R_ELEC_BULB_HOLDER',
    targetTaxonomyId: 'electronics.lighting_accessories.bulb_holders',
    canonicalProductType: 'bulb holder',
    positivePhrases: ['bulb holder', 'bulp holder', 'lamp holder'],
    categoryHints: ['Electronics'],
    priority: 98
  }),
  rule({
    ruleId: 'R_ELEC_EXTENSION_BOARD',
    targetTaxonomyId: 'electronics.lighting_accessories.extension_boards',
    canonicalProductType: 'extension board',
    positivePhrases: ['extension board', 'power extension board', 'extension cord', 'power strip'],
    excludedContext: ['hair extension', 'eyelash extension', 'nail extension'],
    categoryHints: ['Electronics'],
    priority: 97
  }),
  rule({
    ruleId: 'R_ELEC_SMARTPHONE',
    targetTaxonomyId: 'electronics.smartphones.mobile_phones',
    canonicalProductType: 'smartphone',
    positivePhrases: ['smartphone', '5g smartphone', 'mobile phone', 'android phone'],
    categoryHints: ['Electronics'],
    priority: 98
  }),
  rule({
    ruleId: 'R_ELEC_HEADPHONES',
    targetTaxonomyId: 'electronics.audio.headphones_earphones',
    canonicalProductType: 'headphones or earphones',
    positivePhrases: ['headphone', 'headphones', 'earphone', 'earphones', 'earbuds', 'neckband', 'bluetooth headset'],
    categoryHints: ['Electronics'],
    priority: 97
  }),
  rule({
    ruleId: 'R_ELEC_SWITCHES',
    targetTaxonomyId: 'electronics.electrical_fittings.switches_boards',
    canonicalProductType: 'switch or switchboard',
    positivePhrases: ['modular switch board', 'moduler switch board', 'switch board', 'switchboard', 'electrical board switch', 'modular switch', 'electrical switch'],
    categoryHints: ['Electronics'],
    priority: 98
  }),
  rule({
    ruleId: 'R_ELEC_PLUGS_SOCKETS',
    targetTaxonomyId: 'electronics.electrical_fittings.plugs_sockets',
    canonicalProductType: 'plug or socket',
    positivePhrases: ['3 pin plug', '3 pin pluck', '2 pin plug', 'power plug', 'plug top', '3 pin socket', 'power socket', 'socket'],
    excludedContext: ['extension board'],
    categoryHints: ['Electronics'],
    priority: 97
  }),
  rule({
    ruleId: 'R_ELEC_WIRING',
    targetTaxonomyId: 'electronics.electrical_fittings.wiring_cables',
    canonicalProductType: 'electrical wire',
    positivePhrases: ['copper wire', 'electrical wire', 'house wire', 'insulated wire'],
    categoryHints: ['Electronics'],
    priority: 97
  }),
  rule({
    ruleId: 'R_ELEC_TAPE',
    targetTaxonomyId: 'electronics.electrical_fittings.electrical_tape',
    canonicalProductType: 'electrical tape',
    positivePhrases: ['electrical tape', 'electric tape', 'insulation tape', 'pvc tape'],
    categoryHints: ['Electronics'],
    priority: 98
  }),
  rule({
    ruleId: 'R_ELEC_MCB',
    targetTaxonomyId: 'electronics.electrical_fittings.circuit_breakers_mcb',
    canonicalProductType: 'circuit breaker or mcb',
    positivePhrases: ['mcb', 'miniature circuit breaker', 'circuit breaker'],
    categoryHints: ['Electronics'],
    priority: 98
  }),
  rule({
    ruleId: 'R_ELEC_CHARGER',
    targetTaxonomyId: 'electronics.lighting_accessories.chargers',
    canonicalProductType: 'charger',
    positivePhrases: ['wall charger', 'fast charger', 'usb charger', 'power adapter', 'mobile charger'],
    categoryHints: ['Electronics'],
    priority: 96
  }),
  rule({
    ruleId: 'R_ELEC_CABLE',
    targetTaxonomyId: 'electronics.lighting_accessories.cables',
    canonicalProductType: 'cable',
    positivePhrases: ['usb cable', 'charging cable', 'data cable', 'type c cable', 'surge protector'],
    categoryHints: ['Electronics'],
    priority: 96
  }),
  rule({
    ruleId: 'R_ELEC_BATTERY',
    targetTaxonomyId: 'electronics.lighting_accessories.batteries',
    canonicalProductType: 'battery',
    positivePhrases: ['alkaline battery', 'alkaline batteries', 'aa battery', 'aaa battery', 'aa batteries', 'lithium cell', 'dry cell'],
    categoryHints: ['Electronics', 'Grocery'],
    priority: 96
  }),

  // =========================================================================
  // 8. PHARMACY & WELLNESS (Broad OTC Non-Diagnostic Only)
  // =========================================================================
  rule({
    ruleId: 'R_PHARM_FIRST_AID',
    targetTaxonomyId: 'pharmacy_wellness.otc_care.antiseptics_first_aid',
    canonicalProductType: 'antiseptic or first aid',
    positivePhrases: ['antiseptic liquid', 'antiseptic solution', 'adhesive bandage', 'bandages', 'absorbent cotton', 'cotton wool', 'first aid'],
    categoryHints: ['Pharmacy', 'Medicine'],
    priority: 97
  }),
  rule({
    ruleId: 'R_PHARM_SANITIZER',
    targetTaxonomyId: 'pharmacy_wellness.otc_care.hygiene_sanitizers',
    canonicalProductType: 'sanitizer or thermometer',
    positivePhrases: ['hand sanitizer', 'sanitiser', 'digital thermometer', 'n95 mask', 'surgical face mask'],
    categoryHints: ['Pharmacy', 'Medicine'],
    priority: 96
  }),
  rule({
    ruleId: 'R_PHARM_WELLNESS',
    targetTaxonomyId: 'pharmacy_wellness.otc_care.general_wellness',
    canonicalProductType: 'general wellness',
    positivePhrases: ['oral rehydration salts', 'ors powder', 'electral', 'multivitamin tablets', 'multivitamin'],
    excludedContext: ['cream', 'lotion', 'serum', 'face wash', 'shampoo', 'soap', 'moisturizer', 'cosmetic'],
    categoryHints: ['Pharmacy', 'Medicine'],
    priority: 95
  }),
  rule({
    ruleId: 'R_PHARM_DIGESTIVE',
    targetTaxonomyId: 'pharmacy_wellness.medicines_care.digestive_care',
    canonicalProductType: 'digestive care',
    positivePhrases: ['polycrol', 'aristozyme syrup', 'aristozyme', 'digestive syrup', 'antacid', 'antacid gel', 'pantocid dsr', 'pantoprazole', 'liv r', 'liversafe', 'topliv'],
    categoryHints: ['Pharmacy', 'Medicine'],
    priority: 96
  }),
  rule({
    ruleId: 'R_PHARM_SUPPLEMENTS',
    targetTaxonomyId: 'pharmacy_wellness.medicines_care.nutritional_supplements',
    canonicalProductType: 'nutritional supplement',
    positivePhrases: ['evion 400', 'vitamin e capsule', 'vitamin e capsules', 'glucon d', 'glucose powder'],
    categoryHints: ['Pharmacy', 'Grocery'],
    priority: 96
  }),
  rule({
    ruleId: 'R_PHARM_RESPIRATORY',
    targetTaxonomyId: 'pharmacy_wellness.medicines_care.respiratory_care',
    canonicalProductType: 'respiratory care',
    positivePhrases: ['vicks inhaler', 'nasal inhaler', 'tulsi plus', 'cough syrup'],
    categoryHints: ['Pharmacy', 'Medicine'],
    priority: 96
  }),
  rule({
    ruleId: 'R_PHARM_SEXUAL_WELLNESS',
    targetTaxonomyId: 'pharmacy_wellness.medicines_care.sexual_wellness',
    canonicalProductType: 'sexual wellness',
    positivePhrases: ['condom', 'condoms', 'extra thin', 'extra ribbed', 'extra dots', 'real feel', 'manforce cocktail'],
    requiredContext: ['durex', 'manforce', 'condom', 'condoms', 'pharmacy'],
    categoryHints: ['Pharmacy'],
    priority: 98
  }),
  rule({
    ruleId: 'R_PHARM_GENERAL_MEDICINE',
    targetTaxonomyId: 'pharmacy_wellness.medicines_care.general_medicines',
    canonicalProductType: 'pharmacy medicine',
    positivePhrases: ['tablets', 'capsules', 'syrup'],
    requiredContext: ['pharmacy', 'mg'],
    excludedContext: ['dishwash', 'detergent', 'toilet', 'rose syrup', 'chocolate syrup', 'maple syrup'],
    categoryHints: ['Pharmacy'],
    priority: 88
  }),

  // =========================================================================
  // 9. PREPARED BEVERAGES & RESTAURANT MEALS
  // =========================================================================
  rule({
    ruleId: 'R_BEV_SHAKES',
    targetTaxonomyId: 'beverages.cafe_shakes.shakes_smoothies',
    canonicalProductType: 'milkshake',
    positivePhrases: ['velvet shake', 'delight shake', 'dream shake', 'biscoff shake', 'butterscotch shake', 'oreo shake', 'chocolate shake', 'mango shake', 'strawberry shake', 'milkshake', 'milk shake', 'thick shake'],
    categoryHints: ['Food', 'Beverages'],
    priority: 98
  }),
  rule({
    ruleId: 'R_BEV_MOJITOS',
    targetTaxonomyId: 'beverages.cafe_shakes.mojitos_mocktails',
    canonicalProductType: 'mojito or mocktail',
    positivePhrases: ['kiwi mojito', 'strawberry mojito', 'cranberry mojito', 'virgin mojito', 'mint mojito', 'mojito', 'mocktail'],
    categoryHints: ['Food', 'Beverages'],
    priority: 98
  }),
  rule({
    ruleId: 'R_BEV_PREPARED_TEA_COFFEE',
    targetTaxonomyId: 'beverages.cafe_shakes.prepared_tea_coffee',
    canonicalProductType: 'prepared tea or coffee',
    positivePhrases: ['milk tea', 'milk coffee', 'masala special tea', 'hot coffee', 'cold coffee', 'black coffee cup', 'lemon tea', 'ginger tea'],
    excludedContext: ['tea leaves', 'chai patti', 'tea bag', 'tea powder', 'instant coffee powder'],
    categoryHints: ['Food', 'Beverages'],
    priority: 99
  }),
  rule({
    ruleId: 'R_FOOD_BIRYANI',
    targetTaxonomyId: 'prepared_food.rice_meals.biryani_pulao',
    canonicalProductType: 'biryani or pulao',
    positivePhrases: ['chicken handi dum biryani', 'chicken handi biryani', 'chicken dum biryani', 'chicken dum briyani', 'chiken dum biryani', 'chiken dum briyani', 'chicken biryani', 'chicken briyani', 'mutton biryani', 'mutton briyani', 'egg biryani', 'egg briyani', 'veg biryani', 'veg briyani', 'hyderabadi biryani', 'hyderabadi briyani', 'biryani', 'briyani', 'veg pulao', 'veg pulau', 'chicken pulao', 'duck pulao', 'peas pulao', 'pulao', 'pulau'],
    excludedContext: ['masala powder', 'biryani masala', 'essence'],
    categoryHints: ['Food'],
    priority: 99
  }),
  rule({
    ruleId: 'R_FOOD_FRIED_RICE',
    targetTaxonomyId: 'prepared_food.rice_meals.fried_rice',
    canonicalProductType: 'fried rice',
    positivePhrases: ['egg fried rice', 'chicken fried rice', 'veg fried rice', 'paneer fried rice', 'burn garlic fried rice', 'burnt garlic fried rice', 'onion garlic fried rice', 'schezwan fried rice', 'mixed fried rice', 'fried rice'],
    categoryHints: ['Food'],
    priority: 99
  }),
  rule({
    ruleId: 'R_FOOD_THALI',
    targetTaxonomyId: 'prepared_food.rice_meals.thali_meals',
    canonicalProductType: 'thali meal',
    positivePhrases: ['veg thali', 'chicken thali', 'mutton thali', 'fish thali', 'special thali', 'egg thali', 'thali', 'roti sabji', 'puri sabji', 'puri with bhaji', 'poori sabji', 'poori bhaji', 'paratha with sabji'],
    categoryHints: ['Food'],
    priority: 99
  }),
  rule({
    ruleId: 'R_FOOD_CURRIES',
    targetTaxonomyId: 'prepared_food.curries_breads.curries_gravies',
    canonicalProductType: 'prepared curry',
    positivePhrases: ['paneer butter masala', 'chicken butter masala', 'butter chicken', 'paneer masala', 'matar paneer', 'matar paner', 'kadai chicken', 'chiken kadai', 'chicken kadai', 'chicken curry', 'chiken curry', 'local chicken curry', 'local chiken curry', 'egg curry', 'egg do pyaza', 'egg do payaza', 'chicken handi', 'chiken handi', 'chicken korma', 'chiken korma', 'chicken hyderabadi', 'chiken hydrabadi', 'mughlai chicken', 'chilly chicken', 'chilli chicken', 'chicken chilly', 'chicken chilli', 'chiken chilly', 'chilli chiken', 'chilly chiken', 'chilli paneer', 'chilly paneer', 'paneer chilly', 'mix veg', 'mixed veg curry', 'chole bhature', 'dal makhani', 'dal tadka', 'fish curry', 'mutton curry'],
    excludedContext: ['curry cut', 'raw', 'dressed', 'masala powder', 'curry powder', 'ready to cook', 'biryani', 'dum biryani', 'briyani', 'dum briyani'],
    categoryHints: ['Food'],
    priority: 99
  }),
  rule({
    ruleId: 'R_FOOD_ROTI_PARATHA',
    targetTaxonomyId: 'prepared_food.curries_breads.roti_paratha',
    canonicalProductType: 'roti or paratha',
    positivePhrases: ['plain paratha', 'aloo paratha', 'lacha paratha', 'laccha paratha', 'lachha paratha', 'paneer paratha', 'egg paratha', 'chicken mughai paratha', 'chicken keema paratha', 'paratha', 'tawa roti', 'tandoori roti', 'butter roti', 'rotis', 'chiken kulcha', 'chicken kulcha', 'kulcha', 'naan', 'bedmi poori', 'poori', 'puri', 'luchi'],
    excludedContext: ['paratha with sabji', 'roti sabji', 'puri sabji', 'puri bhaji', 'puri with bhaji', 'poori sabji', 'poori bhaji', 'pani puri', 'panipuri', 'sev puri', 'bhel puri', 'dahi puri', 'masala puri', 'frozen'],
    categoryHints: ['Food'],
    priority: 98
  }),
  rule({
    ruleId: 'R_FOOD_MOMOS',
    targetTaxonomyId: 'prepared_food.fast_food_noodles.momos_dumplings',
    canonicalProductType: 'momos',
    positivePhrases: ['veg momo', 'veg fry momo', 'chicken momo', 'chiken momo', 'chicken fry momo', 'chicken fried momo', 'fried chicken momo', 'gravy chicken momo', 'pan fry momo', 'kur kuri momo', 'kurkure momo', 'steam momo', 'steamed momo', 'fried momo', 'momo', 'momos'],
    categoryHints: ['Food'],
    priority: 99
  }),
  rule({
    ruleId: 'R_FOOD_ROLLS_SHAWARMA',
    targetTaxonomyId: 'prepared_food.fast_food_noodles.rolls_wraps_shawarma',
    canonicalProductType: 'roll or shawarma',
    positivePhrases: ['chicken shawarma roll', 'chicken shawarma rolls', 'jumbo chicken shawarma roll', 'chicken shawarma combo', 'chicken shawarma bowl', 'plate shawarma', 'shawarma roll', 'shawarma', 'chicken roll', 'chiken roll', 'egg roll', 'veg roll', 'chiken with egg roll', 'paneer cheese bake roll', 'chicken wrap', 'chiken wrap', 'egg wrap', 'veg wrap', 'kathi roll', 'roll'],
    excludedContext: ['tissue roll', 'toilet roll', 'kitchen roll', 'roll on', 'tape', 'foil', 'wire', 'spring roll sheet'],
    categoryHints: ['Food'],
    priority: 98
  }),
  rule({
    ruleId: 'R_FOOD_CHOWMEIN',
    targetTaxonomyId: 'prepared_food.fast_food_noodles.chowmein_noodles',
    canonicalProductType: 'chowmein',
    positivePhrases: ['veg chowmein', 'veg chow mein', 'egg chowmein', 'egg chow mein', 'chicken chowmein', 'chicken chow mein', 'paneer chowmein', 'hakka noodles', 'chowmein', 'chow mein', 'egg noodles', 'chicken noodles', 'veg noodles'],
    excludedContext: ['2 minute', 'instant noodles', 'cup noodles', 'grocery', 'uncooked'],
    categoryHints: ['Food'],
    priority: 99
  }),
  rule({
    ruleId: 'R_FOOD_PASTA_MAGGI_DISH',
    targetTaxonomyId: 'prepared_food.fast_food_noodles.prepared_pasta_maggi',
    canonicalProductType: 'prepared pasta or maggi',
    positivePhrases: ['plain maggi', 'plain magii', 'egg maggi', 'egg magii', 'chicken maggi', 'chicken magii', 'chiken maggi', 'chiken magii', 'veg maggi', 'veg magii', 'cheese maggi', 'cheese magii', 'maggie', 'maggi', 'magii', 'egg pasta', 'chicken pasta', 'white sauce pasta', 'red sauce pasta', 'masala pasta', 'cheese pasta'],
    excludedContext: ['2 minute', 'masala noodles', 'atta noodles', 'cup noodles', 'ketchup', 'sauce', 'tomato', 'tamarind', 'uncooked', 'raw', 'grocery'],
    categoryHints: ['Food'],
    priority: 99
  }),
  rule({
    ruleId: 'R_FOOD_BURGERS_SANDWICHES',
    targetTaxonomyId: 'prepared_food.fast_food_noodles.burgers_sandwiches',
    canonicalProductType: 'burger or sandwich',
    positivePhrases: ['veg burger regular', 'veg burger combo', 'veg burger', 'chicken burger regular', 'chicken burger combo', 'chicken patty burger', 'chiken patty burger', 'zinger burger', 'cheese burger', 'burger', 'veg sandwich', 'veg sabdwich', 'chicken grilled sandwich', 'chicken grilled sabdwich', 'chicken sandwich', 'chicken sabdwich', 'grilled sandwich', 'grilled sabdwich', 'paneer sandwich', 'paneer sabdwich', 'club sandwich', 'club sabdwich', 'sandwich', 'sabdwich'],
    excludedContext: ['burger bun', 'sandwich bread', 'bread'],
    categoryHints: ['Food'],
    priority: 98
  }),
  rule({
    ruleId: 'R_FOOD_PIZZA',
    targetTaxonomyId: 'prepared_food.fast_food_noodles.pizza',
    canonicalProductType: 'pizza',
    positivePhrases: ['margherita pizza', 'double cheese pizza', 'paneer pizza', 'chicken pizza', 'veg pizza', 'pizza'],
    excludedContext: ['pizza sauce', 'pizza base', 'oregano', 'pizza cheese', 'mozzarella pizza'],
    categoryHints: ['Food'],
    priority: 99
  }),
  rule({
    ruleId: 'R_FOOD_CHICKEN_STARTERS',
    targetTaxonomyId: 'prepared_food.starters_snacks.chicken_starters',
    canonicalProductType: 'chicken starter',
    positivePhrases: ['chicken lollipop', 'chicken lolipop', 'chiken lolipop', 'chicken dry fry', 'chiken dry fry', 'chicken 65', 'chiken 65', 'chicken tandoori kabab', 'chicken tandori kabab', 'chicken drumsticks', 'chicken leg piece', 'chicken wings', 'chicken finger', 'crispy chicken', 'kfc style chiken fry', 'kfc style chicken', 'hot spicy chicken'],
    categoryHints: ['Food', 'Grocery'],
    priority: 99
  }),
  rule({
    ruleId: 'R_FOOD_FRIED_SNACKS',
    targetTaxonomyId: 'prepared_food.starters_snacks.fried_snacks',
    canonicalProductType: 'fried snack',
    positivePhrases: ['french fries', 'salted french fries', 'carrot fries', 'fries', 'crispy onion rings', 'onion rings', 'veg manchurian', 'gobi manchurian', 'gobhi manchurian', 'paneer manchurian', 'manchurian', 'chicken pakoda', 'chicken pokora', 'chiken pakoda', 'veg pakoda', 'chicken nuggets', 'veg nuggets', 'nuggets', 'samosa', 'egg patties', 'veg patties', 'veggie stix', 'honey chilli potato', 'crispy baby corn'],
    excludedContext: ['frozen', 'shawarma'],
    categoryHints: ['Food', 'Grocery'],
    priority: 98
  }),
  rule({
    ruleId: 'R_FOOD_EGG_DISHES',
    targetTaxonomyId: 'prepared_food.starters_snacks.egg_breakfast_dishes',
    canonicalProductType: 'egg dish',
    positivePhrases: ['omelette', 'omlette', 'poached egg', 'egg bhurji', 'boiled egg plate', 'masala omelette'],
    categoryHints: ['Food'],
    priority: 98
  }),
  rule({
    ruleId: 'R_FOOD_SOUPS_THUKPA',
    targetTaxonomyId: 'prepared_food.starters_snacks.soups_thukpa',
    canonicalProductType: 'soup or thukpa',
    positivePhrases: ['chicken thukpa', 'veg thukpa', 'non veg thukpa', 'thukpa', 'manchow soup', 'sweet corn soup', 'chicken soup', 'non veg soup', 'veg soup', 'hot and sour soup', 'soup'],
    excludedContext: ['soup powder', 'instant soup', 'knorr'],
    categoryHints: ['Food'],
    priority: 98
  }),
  rule({
    ruleId: 'R_FOOD_DESSERTS',
    targetTaxonomyId: 'prepared_food.desserts.prepared_desserts',
    canonicalProductType: 'prepared dessert',
    positivePhrases: ['dry cake', 'bingsu', 'lotus biscoff bingsu', 'butterscotch bingsu', 'chocho vanilla frost', 'chocolate pastry', 'cupcake'],
    excludedContext: ['soap', 'cake rusk'],
    categoryHints: ['Food', 'Bakery'],
    priority: 96
  })
]);

/**
 * Validates rule definitions against structural integrity and active taxonomy.
 */
function validateClassificationRules(rules = CLASSIFICATION_RULES) {
  const errors = [];
  const seenIds = new Set();

  if (!Array.isArray(rules) || rules.length === 0) {
    return { valid: false, errors: ['Rules collection must be non-empty.'] };
  }

  for (let i = 0; i < rules.length; i += 1) {
    const r = rules[i];
    if (!r || typeof r !== 'object') {
      errors.push(`Rule at index ${i} is invalid.`);
      continue;
    }
    if (!r.ruleId || typeof r.ruleId !== 'string') {
      errors.push(`Missing ruleId at index ${i}.`);
    } else if (seenIds.has(r.ruleId)) {
      errors.push(`Duplicate ruleId '${r.ruleId}'.`);
    } else {
      seenIds.add(r.ruleId);
    }

    const node = getTaxonomyNode(r.targetTaxonomyId);
    if (!node) {
      errors.push(`Rule '${r.ruleId}' targets unknown taxonomy ID '${r.targetTaxonomyId}'.`);
    }
    if (!r.canonicalProductType || typeof r.canonicalProductType !== 'string') {
      errors.push(`Rule '${r.ruleId}' missing canonicalProductType.`);
    }
    if (!Array.isArray(r.positivePhrases) || r.positivePhrases.length === 0) {
      errors.push(`Rule '${r.ruleId}' must define non-empty positivePhrases.`);
    } else {
      for (const p of r.positivePhrases) {
        if (typeof p !== 'string' || !normalizeSearchText(p)) {
          errors.push(`Rule '${r.ruleId}' has invalid positive phrase '${String(p)}'.`);
        }
      }
    }
    if (!Number.isFinite(r.priority) || r.priority < 0 || r.priority > 100) {
      errors.push(`Rule '${r.ruleId}' has invalid priority '${r.priority}'.`);
    }
  }

  return { valid: errors.length === 0, errors, ruleCount: rules.length };
}

module.exports = {
  ENRICHMENT_RULE_VERSION,
  CLASSIFICATION_RULES,
  validateClassificationRules
};
