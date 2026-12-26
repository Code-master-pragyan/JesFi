'use strict';

/**
 * Curated Product-Line Dictionary (Phase 2B.2)
 *
 * Used strictly for recognized SKU product lines whose names do not always
 * repeat the generic product-type noun (e.g., "Parle-G Original", "Cadbury Dairy Milk",
 * "Maggi 2-Minute Noodles").
 *
 * Safety invariants:
 * - Complete phrase or unambiguous product-line identity required (brand-only NEVER suffices).
 * - Contradictory explicit product-type phrases in product name take precedence or flag ambiguity.
 */

const { normalizeSearchText, containsPhraseWithBoundary, normalizeProductInput } = require('./normalizer');

const PRODUCT_LINE_ENTRIES = Object.freeze([
  {
    lineId: 'LINE_CADBURY_DAIRY_MILK',
    brand: 'Cadbury',
    lineName: 'Cadbury Dairy Milk',
    phrases: ['cadbury dairy milk', 'dairy milk silk', 'dairy milk roast almond', 'dairy milk fruit nut', 'dairy milk crispello'],
    excludedPhrases: ['fresh dairy milk', 'amul dairy milk', 'mother dairy milk'],
    taxonomyId: 'grocery.snacks_bakery.chocolates_sweets',
    canonicalProductType: 'chocolate',
    confidence: 0.90,
    note: 'Curated Cadbury Dairy Milk chocolate line; never treats Fresh/Amul Dairy Milk as chocolate'
  },
  {
    lineId: 'LINE_PARLE_G',
    brand: 'Parle',
    lineName: 'Parle-G',
    phrases: ['parle g', 'parle g gold', 'parle g original'],
    excludedPhrases: [],
    taxonomyId: 'grocery.snacks_bakery.biscuits_cookies',
    canonicalProductType: 'biscuits',
    confidence: 0.91,
    note: 'Curated Parle-G glucose biscuit line'
  },
  {
    lineId: 'LINE_BRITANNIA_BISCUITS',
    brand: 'Britannia',
    lineName: 'Good Day / Marie Gold / NutriChoice / Bourbon',
    phrases: ['good day', 'marie gold', 'vita marie gold', 'nutrichoice', 'jim jam', 'little hearts', 'milk bikis'],
    excludedPhrases: ['rusk'],
    taxonomyId: 'grocery.snacks_bakery.biscuits_cookies',
    canonicalProductType: 'biscuits',
    confidence: 0.89,
    note: 'Curated Britannia & biscuit lines'
  },
  {
    lineId: 'LINE_OREO_HIDE_SEEK',
    brand: null,
    lineName: 'Oreo / Hide & Seek / Monaco',
    phrases: ['oreo', 'hide seek', 'hide and seek', 'monaco', 'krackjack', 'dark fantasy'],
    excludedPhrases: ['cake', 'ice cream', 'shake', 'milkshake'],
    taxonomyId: 'grocery.snacks_bakery.biscuits_cookies',
    canonicalProductType: 'biscuits',
    confidence: 0.88,
    note: 'Curated packaged cookie/biscuit lines excluding shakes/cakes'
  },
  {
    lineId: 'LINE_MAGGI_NOODLES',
    brand: 'Maggi',
    lineName: 'Maggi Masala / 2-Minute Noodles',
    phrases: ['maggi 2 minute', 'maggi masala noodles', 'maggi atta noodles', 'maggi chicken noodles', 'maggi noodles', 'yippee noodles'],
    excludedPhrases: ['ketchup', 'sauce', 'tomato', 'tamarind', 'plain maggi', 'plain magii', 'egg maggi', 'egg magii', 'chicken maggi', 'chicken magii', 'chiken maggi', 'chiken magii', 'veg maggi', 'veg magii', 'cheese maggi', 'cheese magii'],
    excludedCategories: ['food'],
    taxonomyId: 'grocery.breakfast_packaged.instant_noodles',
    canonicalProductType: 'instant noodles',
    confidence: 0.90,
    note: 'Distinguishes packaged Maggi instant noodles from prepared Food-shop Maggi dishes and Maggi ketchup'
  },
  {
    lineId: 'LINE_PREPARED_MAGGI_DISH',
    brand: 'Maggi',
    lineName: 'Prepared Egg / Veg / Chicken / Cheese / Plain Maggi',
    phrases: ['egg maggi', 'egg magii', 'chicken maggi', 'chicken magii', 'chiken maggi', 'chiken magii', 'veg maggi', 'veg magii', 'cheese maggi', 'cheese magii', 'plain maggi', 'plain magii'],
    excludedPhrases: ['2 minute', 'masala noodles', 'atta noodles', 'cup noodles', 'grocery', 'uncooked', 'raw', 'ketchup', 'sauce'],
    taxonomyId: 'prepared_food.fast_food_noodles.prepared_pasta_maggi',
    canonicalProductType: 'prepared pasta or maggi',
    confidence: 0.92,
    note: 'Matches prepared Food-shop Maggi dishes and their controlled magii spelling variants cleanly'
  },
  {
    lineId: 'LINE_CHOCOLATE_BAR_LINES',
    brand: null,
    lineName: 'KitKat / Perk / Munch / Snickers / 5 Star',
    phrases: ['kitkat', 'kit kat', 'cadbury perk', 'nestle munch', 'snickers', 'cadbury 5 star', '5 star chocolate', 'gems chocolate'],
    excludedPhrases: [],
    taxonomyId: 'grocery.snacks_bakery.chocolates_sweets',
    canonicalProductType: 'chocolate',
    confidence: 0.89,
    note: 'Curated chocolate bar product lines'
  },
  {
    lineId: 'LINE_CRISPY_SNACKS',
    brand: null,
    lineName: 'Lays / Kurkure / Bingo / Pringles',
    phrases: ['lays', 'kurkure', 'bingo mad angles', 'pringles', 'doritos'],
    excludedPhrases: [],
    taxonomyId: 'grocery.snacks_bakery.chips',
    canonicalProductType: 'chips',
    confidence: 0.88,
    note: 'Curated potato/corn chips & crisp puff snacks'
  },
  {
    lineId: 'LINE_TOASTEA_RUSK',
    brand: 'Britannia',
    lineName: 'Britannia Toastea',
    phrases: ['toastea'],
    excludedPhrases: [],
    taxonomyId: 'grocery.snacks_bakery.rusk',
    canonicalProductType: 'rusk',
    confidence: 0.90,
    note: 'Curated baked rusk line'
  },
  {
    lineId: 'LINE_SURF_EXCEL',
    brand: 'Surf Excel',
    lineName: 'Surf Excel Laundry Detergent',
    phrases: ['surf excel easy wash', 'surf excel quick wash', 'surf excel matic', 'surf excel'],
    excludedPhrases: [],
    taxonomyId: 'household.cleaning.laundry_detergent',
    canonicalProductType: 'laundry detergent',
    confidence: 0.90,
    note: 'Curated laundry detergent line'
  },
  {
    lineId: 'LINE_SUPER_NIRMA',
    brand: 'Nirma',
    lineName: 'Super Nirma Detergent',
    phrases: ['super nirma', 'nirma washing powder', 'nirma detergent'],
    excludedPhrases: [],
    taxonomyId: 'household.cleaning.laundry_detergent',
    canonicalProductType: 'laundry detergent',
    confidence: 0.90,
    note: 'Curated Nirma laundry detergent line'
  },
  {
    lineId: 'LINE_FAIR_N_LOVELY',
    brand: 'Glow & Lovely',
    lineName: 'Fair & Lovely / Glow & Lovely Cream',
    phrases: ['fair n lovely', 'fair and lovely', 'fair lovely', 'glow and lovely', 'glow lovely', 'glow n lovely'],
    excludedPhrases: ['face wash', 'facewash'],
    taxonomyId: 'beauty.skin_care.face_creams',
    canonicalProductType: 'face cream',
    confidence: 0.89,
    note: 'Curated facial cream line'
  },
  {
    lineId: 'LINE_SAVLON_ANTISEPTIC',
    brand: 'Savlon',
    lineName: 'Savlon Antiseptic Liquid',
    phrases: ['savlon antiseptic liquid', 'savlon antiseptic', 'savlon'],
    excludedPhrases: ['soap', 'handwash', 'hand wash', 'sanitizer', 'sanitiser', 'wipe', 'wipes'],
    taxonomyId: 'pharmacy_wellness.otc_care.antiseptics_first_aid',
    canonicalProductType: 'antiseptic or first aid',
    confidence: 0.89,
    note: 'Curated Savlon antiseptic liquid excluding soap/handwash/sanitizer variants'
  },
  {
    lineId: 'LINE_DUREX_WELLNESS',
    brand: 'Durex',
    lineName: 'Durex Condoms',
    phrases: ['durex extra thin', 'durex extra ribbed', 'durex extra dots', 'durex real feel', 'durex air', 'durex mutual climax', 'durex'],
    excludedPhrases: ['lube', 'gel'],
    taxonomyId: 'pharmacy_wellness.medicines_care.sexual_wellness',
    canonicalProductType: 'sexual wellness',
    confidence: 0.92,
    note: 'Curated sexual wellness condom product line'
  },
  {
    lineId: 'LINE_MANFORCE_WELLNESS',
    brand: 'Manforce',
    lineName: 'Manforce Condoms',
    phrases: ['manforce cocktail', 'manforce staylong', 'manforce condom', 'manforce condoms', 'manforce'],
    excludedPhrases: ['tablet', 'gel'],
    taxonomyId: 'pharmacy_wellness.medicines_care.sexual_wellness',
    canonicalProductType: 'sexual wellness',
    confidence: 0.91,
    note: 'Curated Manforce condom product line'
  },
  {
    lineId: 'LINE_ENO_DIGESTIVE',
    brand: 'ENO',
    lineName: 'ENO Fruit Salt',
    phrases: ['eno fruit salt', 'eno lemon', 'eno regular', 'eno cola', 'eno'],
    excludedPhrases: [],
    requiredCategories: ['pharmacy', 'grocery'],
    taxonomyId: 'pharmacy_wellness.medicines_care.digestive_care',
    canonicalProductType: 'digestive care',
    confidence: 0.90,
    note: 'Curated OTC antacid formulation line'
  },
  {
    lineId: 'LINE_GLUCON_D',
    brand: 'Glucon-D',
    lineName: 'Glucon-D Glucose Energy',
    phrases: ['glucon d', 'glucon-d'],
    excludedPhrases: [],
    taxonomyId: 'pharmacy_wellness.medicines_care.nutritional_supplements',
    canonicalProductType: 'nutritional supplement',
    confidence: 0.90,
    note: 'Curated glucose powder supplement line'
  },
  {
    lineId: 'LINE_VICKS_INHALER',
    brand: 'Vicks',
    lineName: 'Vicks Inhaler / VapoRub',
    phrases: ['vicks inhaler', 'vicks vaporub', 'vicks action'],
    excludedPhrases: [],
    taxonomyId: 'pharmacy_wellness.medicines_care.respiratory_care',
    canonicalProductType: 'respiratory care',
    confidence: 0.90,
    note: 'Curated topical respiratory comfort product line (no clinical claims inferred)'
  },
  {
    lineId: 'LINE_SMARTPHONE_MODELS',
    brand: null,
    lineName: 'Smartphone Series',
    phrases: ['iphone', 'galaxy a 07', 'galaxy f 17', 'galaxy a 27', 'oppo reno', 'realme c 85', 'realme c 83', 'poco c 85', 'motorola g max', 'infinix hot'],
    regexPatterns: [
      /\bvivo\s+[ysvtxz]\s*\d+/i,
      /\boppo\s+(?:reno|find|[fak])\s*\d+/i,
      /\bgalaxy\s+[afmsz]\s*\d+/i,
      /\brealme\s+(?:\d{1,2}\s*(?:t|x|pro|plus|5g)?|c\s*\d+|narzo\s*\w+)/i,
      /\bpoco\s+[cmxf]\s*\d+/i,
      /\bmotorola\s+[ge]\s*(?:\d+|max)/i,
      /\bredmi\s+(?:note\s*)?\d+/i,
      /\binfinix\s+(?:hot|note|smart|zero|gt)\s*\d+/i,
      /\biphone\s*\d+/i
    ],
    brandByRegexMatch: [
      [/\bvivo\b/i, 'Vivo'],
      [/\boppo\b/i, 'Oppo'],
      [/\bgalaxy\b/i, 'Samsung'],
      [/\brealme\b/i, 'Realme'],
      [/\bpoco\b/i, 'Poco'],
      [/\bmotorola\b|\bmoto\b/i, 'Motorola'],
      [/\bredmi\b/i, 'Redmi'],
      [/\binfinix\b/i, 'Infinix'],
      [/\biphone\b/i, 'Apple']
    ],
    excludedPhrases: ['cover', 'case', 'tempered glass', 'screen guard', 'charger', 'cable', 'earphone'],
    taxonomyId: 'electronics.smartphones.mobile_phones',
    canonicalProductType: 'smartphone',
    confidence: 0.91,
    note: 'Curated smartphone model-series patterns across mobile manufacturers (never matches accessories or bare brand words)'
  },
  {
    lineId: 'LINE_HARPIC_LIZOL',
    brand: null,
    lineName: 'Harpic / Lizol',
    phrases: ['harpic power plus', 'harpic bathroom cleaner'],
    excludedPhrases: [],
    taxonomyId: 'household.cleaning.toilet_cleaners',
    canonicalProductType: 'toilet cleaner',
    confidence: 0.89,
    note: 'Curated toilet cleaner line'
  },
  {
    lineId: 'LINE_MAAZA_DRINK',
    brand: 'Maaza',
    lineName: 'Maaza Mango',
    phrases: ['maaza', 'maaza mango', 'maaza mango fruit drink'],
    excludedPhrases: [],
    taxonomyId: 'beverages.cold_drinks_juices.fruit_juices',
    canonicalProductType: 'fruit juice',
    confidence: 0.91,
    note: 'Curated Maaza mango fruit drink line independent of raw fruit taxonomy'
  },
  {
    lineId: 'LINE_FROOTI_DRINK',
    brand: 'Frooti',
    lineName: 'Frooti Mango',
    phrases: ['frooti', 'frooti mango', 'frooti mango sip', 'frooti sip pack'],
    excludedPhrases: [],
    taxonomyId: 'beverages.cold_drinks_juices.fruit_juices',
    canonicalProductType: 'fruit juice',
    confidence: 0.91,
    note: 'Curated Frooti mango drink line independent of raw fruit taxonomy'
  }
]);

function detectProductLine(productOrNormalized) {
  const norm = productOrNormalized && 'normName' in productOrNormalized
    ? productOrNormalized
    : normalizeProductInput(productOrNormalized);

  if (!norm.normName) {
    return { matched: false, line: null, matchedPhrase: null };
  }

  for (const entry of PRODUCT_LINE_ENTRIES) {
    const blocked = entry.excludedPhrases.some((ex) =>
      containsPhraseWithBoundary(norm.normName, normalizeSearchText(ex))
    );
    if (blocked) continue;
    if (Array.isArray(entry.excludedCategories) && entry.excludedCategories.includes(norm.normCategory)) {
      continue;
    }
    if (Array.isArray(entry.requiredCategories) && norm.normCategory && !entry.requiredCategories.some((c) => norm.normCategory.includes(c))) {
      continue;
    }

    const resolveLineBrand = (baseEntry) => {
      if (baseEntry.brand) return baseEntry.brand;
      if (Array.isArray(baseEntry.brandByRegexMatch)) {
        for (const [bRx, bName] of baseEntry.brandByRegexMatch) {
          if (bRx.test(norm.rawName) || bRx.test(norm.normName)) {
            return bName;
          }
        }
      }
      return null;
    };

    for (const rawPhrase of entry.phrases) {
      const pNorm = normalizeSearchText(rawPhrase);
      if (containsPhraseWithBoundary(norm.normName, pNorm)) {
        const resolvedBrand = resolveLineBrand(entry);
        return {
          matched: true,
          line: { ...entry, brand: resolvedBrand },
          matchedPhrase: pNorm,
          taxonomyId: entry.taxonomyId,
          canonicalProductType: entry.canonicalProductType,
          confidence: entry.confidence,
          reason: `Matched curated product line '${entry.lineId}' via phrase '${pNorm}'`
        };
      }
    }

    if (Array.isArray(entry.regexPatterns)) {
      for (const rx of entry.regexPatterns) {
        const m = norm.rawName.match(rx) || norm.normName.match(rx);
        if (m) {
          const resolvedBrand = resolveLineBrand(entry);
          return {
            matched: true,
            line: { ...entry, brand: resolvedBrand },
            matchedPhrase: normalizeSearchText(m[0]),
            taxonomyId: entry.taxonomyId,
            canonicalProductType: entry.canonicalProductType,
            confidence: entry.confidence,
            reason: `Matched curated product line '${entry.lineId}' via series pattern '${m[0]}'`
          };
        }
      }
    }
  }

  return { matched: false, line: null, matchedPhrase: null };
}

module.exports = {
  PRODUCT_LINE_ENTRIES,
  detectProductLine
};
