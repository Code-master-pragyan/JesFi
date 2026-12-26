'use strict';

/**
 * JesFi Independent Product Discovery Taxonomy (Phase 2B.1)
 *
 * Source-controlled, immutable, versioned hierarchy decoupled from mutable
 * operational `Product.category` and `Shop.category` storefront labels.
 *
 * Conventions:
 * - Stable dot-separated lowercase machine IDs: ^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$
 * - Max hierarchy depth: 3 (root -> category -> leaf)
 * - Node types: 'root' | 'category' | 'leaf'
 */

const TAXONOMY_VERSION = '2026-12.2';
const SUPPORTED_NODE_TYPES = Object.freeze(['root', 'category', 'leaf']);

function defineNode(id, label, parentId, nodeType, aliases = [], description = '') {
  return Object.freeze({
    id,
    label,
    parentId,
    nodeType,
    aliases: Object.freeze([...aliases]),
    description,
    taxonomyVersion: TAXONOMY_VERSION
  });
}

const RAW_TAXONOMY_NODES = Object.freeze([
  // =========================================================================
  // 1. GROCERY & FOOD
  // =========================================================================
  defineNode('grocery', 'Grocery & Food', null, 'root', ['grocery', 'groceries', 'daily essentials', 'food items'], 'Pantry staples, dairy, packaged snacks, and everyday kitchen items'),

  defineNode('grocery.staples', 'Staples & Grains', 'grocery', 'category', ['staples', 'kirana staples', 'cooking essentials'], 'Dry grains, flours, pulses, cooking oils, spices, and basic condiments'),
  defineNode('grocery.staples.rice_grains', 'Rice & Grains', 'grocery.staples', 'leaf', ['rice', 'basmati rice', 'poha', 'flattened rice', 'grains'], 'Whole grains, parboiled rice, basmati, and flattened rice'),
  defineNode('grocery.staples.flour_atta', 'Flour & Atta', 'grocery.staples', 'leaf', ['atta', 'wheat flour', 'maida', 'besan', 'suji', 'rava', 'flour'], 'Wheat flour, gram flour, semolina, and refined flour'),
  defineNode('grocery.staples.pulses_legumes', 'Pulses & Legumes', 'grocery.staples', 'leaf', ['dal', 'pulses', 'lentils', 'chana', 'rajma', 'moong', 'masoor', 'toor'], 'Dried lentils, split pulses, chickpeas, and kidney beans'),
  defineNode('grocery.staples.cooking_oils', 'Cooking Oils', 'grocery.staples', 'leaf', ['cooking oil', 'mustard oil', 'refined oil', 'sunflower oil', 'soybean oil', 'edible coconut oil'], 'Edible plant oils used strictly for cooking'),
  defineNode('grocery.staples.ghee', 'Ghee', 'grocery.staples', 'leaf', ['ghee', 'desi ghee', 'clarified butter'], 'Clarified butter used in Indian cooking'),
  defineNode('grocery.staples.spices_masala', 'Spices & Masala', 'grocery.staples', 'leaf', ['spices', 'masala', 'turmeric', 'haldi', 'cumin', 'jeera', 'chilli powder'], 'Whole spices, spice powders, and blended masalas'),
  defineNode('grocery.staples.salt_sugar', 'Salt & Sugar', 'grocery.staples', 'leaf', ['salt', 'namak', 'sugar', 'cheeni', 'jaggery', 'gur'], 'Culinary salt, sugar, and jaggery'),

  defineNode('grocery.dairy', 'Dairy Products', 'grocery', 'category', ['dairy', 'dairy products', 'milk products'], 'Fresh and refrigerated milk-derived food products'),
  defineNode('grocery.dairy.milk', 'Milk', 'grocery.dairy', 'leaf', ['milk', 'toned milk', 'full cream milk', 'cow milk'], 'Plain liquid dairy milk and UHT milk'),
  defineNode('grocery.dairy.curd_yogurt', 'Curd & Yogurt', 'grocery.dairy', 'leaf', ['curd', 'dahi', 'yogurt', 'yoghurt', 'doi'], 'Plain curd, fermented dahi, and packaged yogurt'),
  defineNode('grocery.dairy.paneer', 'Paneer', 'grocery.dairy', 'leaf', ['paneer', 'cottage cheese', 'chhena'], 'Fresh or vacuum-packed Indian cottage cheese'),
  defineNode('grocery.dairy.butter', 'Butter', 'grocery.dairy', 'leaf', ['butter', 'makkhan', 'table butter'], 'Salted and unsalted dairy butter'),
  defineNode('grocery.dairy.cheese', 'Cheese', 'grocery.dairy', 'leaf', ['cheese', 'cheese slices', 'mozzarella', 'cheddar', 'processed cheese'], 'Processed cheese blocks, slices, spreads, and shredded cheese'),

  defineNode('grocery.snacks_bakery', 'Snacks, Biscuits & Sweets', 'grocery', 'category', ['snacks', 'munchies', 'bakery snacks', 'confectionery'], 'Biscuits, baked breads, chips, savory namkeen, chocolates, and sweets'),
  defineNode('grocery.snacks_bakery.biscuits_cookies', 'Biscuits & Cookies', 'grocery.snacks_bakery', 'leaf', ['biscuits', 'cookies', 'cream biscuits', 'digestive biscuits'], 'Packaged sweet, savory, and digestive biscuits and cookies'),
  defineNode('grocery.snacks_bakery.rusk', 'Rusk', 'grocery.snacks_bakery', 'leaf', ['rusk', 'toast rusk', 'suji rusk'], 'Twice-baked crisp bread slices and suji rusks'),
  defineNode('grocery.snacks_bakery.chips', 'Chips & Crisps', 'grocery.snacks_bakery', 'leaf', ['chips', 'potato chips', 'wafers', 'nachos', 'crisps'], 'Fried or baked savory potato/corn crisps and wafers'),
  defineNode('grocery.snacks_bakery.namkeen', 'Namkeen & Mixtures', 'grocery.snacks_bakery', 'leaf', ['namkeen', 'bhujia', 'mixture', 'chanachur', 'sev'], 'Savory Indian snack mixtures, bhujia, and roasted snacks'),
  defineNode('grocery.snacks_bakery.chocolates_sweets', 'Chocolates & Sweets', 'grocery.snacks_bakery', 'leaf', ['chocolate', 'chocolates', 'candy', 'mithai', 'sweets', 'milk chocolate'], 'Chocolate bars, candies, confectionery, and boxed sweets'),
  defineNode('grocery.snacks_bakery.bakery_bread', 'Bread & Bakery', 'grocery.snacks_bakery', 'leaf', ['bread', 'brown bread', 'pav', 'bun', 'bakery cakes'], 'Loaves, buns, pav, and baked loaves'),

  defineNode('grocery.breakfast_packaged', 'Breakfast & Packaged Food', 'grocery', 'category', ['breakfast', 'breakfast items', 'packaged food', 'instant food'], 'Cereals, oats, noodles, pasta, sauces, spreads, and packaged meals'),
  defineNode('grocery.breakfast_packaged.cereals', 'Breakfast Cereals', 'grocery.breakfast_packaged', 'leaf', ['breakfast cereals', 'cornflakes', 'chocos', 'cereal'], 'Ready-to-eat cold breakfast cereals'),
  defineNode('grocery.breakfast_packaged.oats', 'Oats & Muesli', 'grocery.breakfast_packaged', 'leaf', ['oats', 'rolled oats', 'masala oats', 'muesli'], 'Oats, instant oats, and multigrain muesli'),
  defineNode('grocery.breakfast_packaged.instant_noodles', 'Instant Noodles', 'grocery.breakfast_packaged', 'leaf', ['instant noodles', 'noodles', 'cup noodles'], 'Quick-cook packaged noodles and cup noodles'),
  defineNode('grocery.breakfast_packaged.pasta', 'Pasta & Vermicelli', 'grocery.breakfast_packaged', 'leaf', ['pasta', 'macaroni', 'vermicelli', 'sewai'], 'Dry wheat/semolina pasta, macaroni, and vermicelli'),
  defineNode('grocery.breakfast_packaged.ready_to_cook', 'Ready-to-Cook Food', 'grocery.breakfast_packaged', 'leaf', ['ready to cook', 'instant mix', 'batter'], 'Ready-to-cook mixes, batters, and heat-and-eat food'),
  defineNode('grocery.breakfast_packaged.sauces_spreads', 'Sauces, Jams & Spreads', 'grocery.breakfast_packaged', 'leaf', ['sauce', 'tomato ketchup', 'jam', 'peanut butter', 'pickle', 'honey'], 'Ketchup, culinary sauces, pickles, honey, jams, and nut spreads'),
  defineNode('grocery.breakfast_packaged.packaged_food', 'Packaged Food', 'grocery.breakfast_packaged', 'leaf', ['packaged food', 'canned food', 'papad'], 'General sealed packaged food products'),

  defineNode('grocery.meat_poultry', 'Meat, Fish & Eggs', 'grocery', 'category', ['meat', 'fish', 'poultry', 'eggs', 'non veg'], 'Fresh meat, poultry, fish, seafood, and table eggs'),
  defineNode('grocery.meat_poultry.fresh_meat_fish', 'Meat & Fish', 'grocery.meat_poultry', 'leaf', ['chicken', 'mutton', 'fish', 'poultry', 'seafood'], 'Raw dressed chicken, goat meat, freshwater fish, and prawns'),
  defineNode('grocery.meat_poultry.eggs', 'Eggs', 'grocery.meat_poultry', 'leaf', ['eggs', 'egg', 'hen eggs'], 'Fresh poultry eggs'),

  // =========================================================================
  // 2. FRUITS & VEGETABLES
  // =========================================================================
  defineNode('fresh_produce', 'Fruits & Vegetables', null, 'root', ['produce', 'fruits and vegetables', 'fresh produce'], 'Farm-fresh fruits, vegetables, and culinary herbs'),
  defineNode('fresh_produce.fruits', 'Fruits', 'fresh_produce', 'category', ['fruits', 'fresh fruit'], 'Fresh whole and seasonal fruits'),
  defineNode('fresh_produce.fruits.fresh_fruits', 'Fresh Fruits', 'fresh_produce.fruits', 'leaf', ['fresh fruits', 'apple', 'banana', 'mango', 'orange', 'grapes'], 'Unprocessed fresh fruits'),
  defineNode('fresh_produce.vegetables', 'Vegetables & Herbs', 'fresh_produce', 'category', ['vegetables', 'veggies', 'greens'], 'Fresh culinary vegetables, greens, roots, and herbs'),
  defineNode('fresh_produce.vegetables.fresh_vegetables', 'Fresh Vegetables', 'fresh_produce.vegetables', 'leaf', ['fresh vegetables', 'tomato', 'brinjal', 'okra', 'cucumber'], 'Fruiting and general culinary vegetables'),
  defineNode('fresh_produce.vegetables.leafy_vegetables', 'Leafy Vegetables', 'fresh_produce.vegetables', 'leaf', ['leafy vegetables', 'spinach', 'palak', 'greens', 'saag'], 'Edible leafy greens'),
  defineNode('fresh_produce.vegetables.root_vegetables', 'Root Vegetables', 'fresh_produce.vegetables', 'leaf', ['root vegetables', 'potato', 'onion', 'ginger', 'garlic', 'carrot'], 'Tubers, bulbs, and edible roots'),
  defineNode('fresh_produce.vegetables.herbs', 'Fresh Herbs', 'fresh_produce.vegetables', 'leaf', ['herbs', 'coriander leaves', 'mint', 'curry leaves'], 'Fresh culinary herbs'),

  // =========================================================================
  // 3. BEVERAGES
  // =========================================================================
  defineNode('beverages', 'Beverages', null, 'root', ['beverages', 'drinks'], 'Drinkable hot and cold non-alcoholic beverages'),
  defineNode('beverages.hot_beverages', 'Tea & Coffee', 'beverages', 'category', ['tea and coffee', 'hot beverages'], 'Brewable dry tea leaves, tea bags, and coffee'),
  defineNode('beverages.hot_beverages.tea', 'Tea', 'beverages.hot_beverages', 'leaf', ['tea leaves', 'black tea', 'green tea', 'masala chai'], 'Drinkable loose-leaf and bagged teas (excludes tea tree cosmetics)'),
  defineNode('beverages.hot_beverages.coffee', 'Coffee', 'beverages.hot_beverages', 'leaf', ['coffee', 'instant coffee', 'filter coffee'], 'Instant and roast-and-ground coffee'),
  defineNode('beverages.cold_drinks_juices', 'Cold Drinks, Juices & Water', 'beverages', 'category', ['cold drinks', 'soft drinks', 'juices', 'packaged drinks'], 'Ready-to-drink cold beverages and packaged water'),
  defineNode('beverages.cold_drinks_juices.soft_drinks', 'Soft Drinks & Soda', 'beverages.cold_drinks_juices', 'leaf', ['soft drinks', 'carbonated drinks', 'cola', 'soda'], 'Carbonated soft drinks and sparkling mixers'),
  defineNode('beverages.cold_drinks_juices.fruit_juices', 'Fruit Juices', 'beverages.cold_drinks_juices', 'leaf', ['fruit juice', 'fruit juices', 'mango drink'], 'Packaged fruit juices and nectars'),
  defineNode('beverages.cold_drinks_juices.drinking_water', 'Drinking Water', 'beverages.cold_drinks_juices', 'leaf', ['drinking water', 'mineral water', 'bottled water'], 'Packaged potable and mineral water'),
  defineNode('beverages.cold_drinks_juices.energy_drinks', 'Energy Drinks', 'beverages.cold_drinks_juices', 'leaf', ['energy drink', 'energy drinks', 'sports drink'], 'Caffeinated energy drinks and hydration beverages'),
  defineNode('beverages.cold_drinks_juices.dairy_drinks', 'Lassi, Chaas & Milk Drinks', 'beverages.cold_drinks_juices', 'leaf', ['lassi', 'chaas', 'buttermilk', 'flavored milk'], 'Ready-to-drink dairy beverages'),
  defineNode('beverages.cafe_shakes', 'Shakes, Mojitos & Prepared Cafe Drinks', 'beverages', 'category', ['shakes and mocktails', 'cafe drinks', 'prepared drinks'], 'Prepared milkshakes, mojitos, and brewed cafe tea/coffee cups'),
  defineNode('beverages.cafe_shakes.shakes_smoothies', 'Milkshakes & Smoothies', 'beverages.cafe_shakes', 'leaf', ['milkshake', 'shakes', 'thick shake'], 'Prepared dessert shakes and smoothies'),
  defineNode('beverages.cafe_shakes.mojitos_mocktails', 'Mojitos & Mocktails', 'beverages.cafe_shakes', 'leaf', ['mojito', 'mocktail', 'virgin mojito'], 'Prepared mojitos and sparkling cafe mocktails'),
  defineNode('beverages.cafe_shakes.prepared_tea_coffee', 'Prepared Tea & Coffee Cups', 'beverages.cafe_shakes', 'leaf', ['milk tea', 'milk coffee', 'prepared tea', 'masala special tea'], 'Freshly brewed cup tea and coffee distinct from packaged dry tea/coffee'),

  // =========================================================================
  // 4. BEAUTY & PERSONAL CARE
  // =========================================================================
  defineNode('beauty', 'Beauty & Personal Care', null, 'root', ['beauty', 'personal care', 'grooming', 'toiletries'], 'Topical skin care, hair care, bath, oral care, and personal hygiene products'),

  defineNode('beauty.skin_care', 'Skin Care', 'beauty', 'category', ['skin care', 'skincare', 'face care'], 'Topical cleansers, moisturizers, sunscreens, serums, and lotions'),
  defineNode('beauty.skin_care.face_wash', 'Face Wash', 'beauty.skin_care', 'leaf', ['face wash', 'facewash', 'facial wash'], 'Foaming or gel face washes including botanical extracts like tea tree'),
  defineNode('beauty.skin_care.facial_cleansers', 'Facial Cleansers', 'beauty.skin_care', 'leaf', ['facial cleanser', 'face cleanser', 'micellar water'], 'Gentle non-foaming or lotion facial cleansers'),
  defineNode('beauty.skin_care.moisturizers', 'Moisturizers', 'beauty.skin_care', 'leaf', ['moisturizer', 'moisturisers', 'hydrating cream', 'hydrating gel'], 'Daily facial and skin moisturizers'),
  defineNode('beauty.skin_care.sunscreens', 'Sunscreens', 'beauty.skin_care', 'leaf', ['sunscreen', 'sunblock', 'spf lotion'], 'UV protection sunscreens'),
  defineNode('beauty.skin_care.face_serums', 'Face Serums', 'beauty.skin_care', 'leaf', ['face serum', 'facial serum', 'vitamin c serum', 'niacinamide serum'], 'Targeted leave-on facial serums'),
  defineNode('beauty.skin_care.face_creams', 'Face Creams', 'beauty.skin_care', 'leaf', ['face cream', 'day cream', 'night cream'], 'Facial creams'),
  defineNode('beauty.skin_care.face_masks', 'Face Masks', 'beauty.skin_care', 'leaf', ['face mask', 'sheet mask', 'clay mask'], 'Wash-off and sheet face masks'),
  defineNode('beauty.skin_care.scrubs', 'Face & Body Scrubs', 'beauty.skin_care', 'leaf', ['face scrub', 'exfoliating scrub', 'body scrub'], 'Physical or exfoliating skin scrubs'),
  defineNode('beauty.skin_care.body_lotions', 'Body Lotions', 'beauty.skin_care', 'leaf', ['body lotion', 'moisturizing body lotion'], 'Body moisturizing lotions and body creams'),

  defineNode('beauty.hair_care', 'Hair Care', 'beauty', 'category', ['hair care', 'haircare'], 'Shampoos, conditioners, hair oils, serums, and hair masks'),
  defineNode('beauty.hair_care.shampoo', 'Shampoo', 'beauty.hair_care', 'leaf', ['shampoo', 'anti dandruff shampoo'], 'Hair cleansing shampoos'),
  defineNode('beauty.hair_care.conditioner', 'Conditioner', 'beauty.hair_care', 'leaf', ['conditioner', 'hair conditioner'], 'Rinse-out and leave-in hair conditioners'),
  defineNode('beauty.hair_care.hair_oil', 'Hair Oil', 'beauty.hair_care', 'leaf', ['hair oil', 'coconut hair oil', 'amla hair oil'], 'Non-edible topical oils formulated for scalp and hair'),
  defineNode('beauty.hair_care.hair_serum', 'Hair Serum', 'beauty.hair_care', 'leaf', ['hair serum', 'anti frizz serum'], 'Silicone or oil-based hair styling serums'),
  defineNode('beauty.hair_care.hair_masks', 'Hair Masks', 'beauty.hair_care', 'leaf', ['hair mask', 'hair spa cream'], 'Deep conditioning hair masks'),

  defineNode('beauty.personal_care', 'Bath, Oral & Hygiene Care', 'beauty', 'category', ['bath and body', 'hygiene', 'grooming'], 'Daily bath, oral, deodorant, shaving, and feminine hygiene products'),
  defineNode('beauty.personal_care.bath_body', 'Bath & Body', 'beauty.personal_care', 'leaf', ['bath and body', 'talcum powder'], 'General bath and body toiletries'),
  defineNode('beauty.personal_care.soap', 'Bath Soap', 'beauty.personal_care', 'leaf', ['bath soap', 'bathing bar', 'soap'], 'Solid bathing soap bars'),
  defineNode('beauty.personal_care.body_wash', 'Body Wash & Handwash', 'beauty.personal_care', 'leaf', ['body wash', 'shower gel', 'hand wash', 'handwash'], 'Liquid shower gels and hand washes'),
  defineNode('beauty.personal_care.oral_care', 'Oral Care', 'beauty.personal_care', 'leaf', ['oral care', 'mouthwash', 'dental floss'], 'General oral hygiene products excluding paste and brushes'),
  defineNode('beauty.personal_care.toothpaste', 'Toothpaste', 'beauty.personal_care', 'leaf', ['toothpaste', 'tooth powder', 'dental gel'], 'Toothpaste and dental powders'),
  defineNode('beauty.personal_care.toothbrush', 'Toothbrush', 'beauty.personal_care', 'leaf', ['toothbrush', 'toothbrushes'], 'Manual and electric toothbrushes'),
  defineNode('beauty.personal_care.deodorants', 'Deodorants & Perfumes', 'beauty.personal_care', 'leaf', ['deodorant', 'body spray', 'perfume', 'roll on'], 'Deodorants, anti-perspirants, and fragrances'),
  defineNode('beauty.personal_care.shaving_grooming', 'Shaving & Grooming', 'beauty.personal_care', 'leaf', ['shaving foam', 'razor', 'aftershave', 'beard oil'], 'Shaving blades, foams, and facial grooming items'),
  defineNode('beauty.personal_care.feminine_hygiene', 'Feminine Hygiene', 'beauty.personal_care', 'leaf', ['feminine hygiene', 'sanitary pads', 'sanitary napkins', 'pantyliners'], 'Sanitary pads and feminine hygiene essentials'),

  // =========================================================================
  // 5. HOUSEHOLD ESSENTIALS
  // =========================================================================
  defineNode('household', 'Household Essentials', null, 'root', ['household', 'household essentials', 'home care'], 'Cleaning liquids, detergents, paper goods, and home utility supplies'),
  defineNode('household.cleaning', 'Cleaning & Laundry', 'household', 'category', ['home cleaning', 'detergents and cleaners'], 'Laundry, dish, surface, floor, and toilet cleaning products'),
  defineNode('household.cleaning.laundry_detergent', 'Laundry Detergent', 'household.cleaning', 'leaf', ['laundry detergent', 'washing powder', 'liquid detergent'], 'Fabric washing powders, bars, and liquids'),
  defineNode('household.cleaning.dishwashing', 'Dishwashing Products', 'household.cleaning', 'leaf', ['dishwash gel', 'dishwashing liquid', 'dishwash bar'], 'Utensil and cookware cleaning gels, liquids, and bars'),
  defineNode('household.cleaning.floor_cleaners', 'Floor Cleaners', 'household.cleaning', 'leaf', ['floor cleaner', 'phenyl', 'disinfectant floor cleaner'], 'Floor mopping disinfectants and cleaners'),
  defineNode('household.cleaning.toilet_cleaners', 'Toilet Cleaners', 'household.cleaning', 'leaf', ['toilet cleaner', 'lavatory cleaner'], 'Toilet bowl cleaners and rim blocks'),
  defineNode('household.cleaning.surface_cleaners', 'Surface Cleaners', 'household.cleaning', 'leaf', ['surface cleaner', 'glass cleaner', 'kitchen cleaner'], 'Glass, counter, and multi-surface spray cleaners'),
  defineNode('household.cleaning.cleaning_tools', 'Cleaning Tools', 'household.cleaning', 'leaf', ['cleaning tools', 'broom', 'mop', 'scrubber', 'sponge'], 'Brooms, mops, scrub pads, and cleaning brushes'),
  defineNode('household.supplies', 'Home Paper & Utility Supplies', 'household', 'category', ['home supplies', 'disposables'], 'Paper products, waste bags, and home pest repellents'),
  defineNode('household.supplies.tissue_paper', 'Tissue & Paper Products', 'household.supplies', 'leaf', ['tissue paper', 'toilet paper', 'kitchen roll', 'napkins'], 'Facial tissues, toilet rolls, and paper napkins'),
  defineNode('household.supplies.garbage_bags', 'Garbage Bags', 'household.supplies', 'leaf', ['garbage bags', 'trash bags'], 'Disposable waste and bin liner bags'),
  defineNode('household.supplies.pest_repellents', 'Pest & Mosquito Repellents', 'household.supplies', 'leaf', ['mosquito repellent', 'mosquito coil', 'liquid vaporizer'], 'Household insect and mosquito repellents'),
  defineNode('household.supplies.room_fresheners', 'Room & Air Fresheners', 'household.supplies', 'leaf', ['room freshener', 'room freshner', 'air freshener'], 'Aerosol and gel home fragrance fresheners'),
  defineNode('household.kitchen_gas', 'Kitchen & LPG Accessories', 'household', 'category', ['lpg accessories', 'gas accessories', 'kitchen fittings'], 'Domestic LPG stove burners and gas pressure regulators'),
  defineNode('household.kitchen_gas.lpg_accessories', 'LPG Burners & Regulators', 'household.kitchen_gas', 'leaf', ['lpg burner', 'lpg regulator', 'gas regulator'], 'Domestic LPG stove parts and gas regulators'),

  // =========================================================================
  // 6. BABY CARE
  // =========================================================================
  defineNode('baby_care', 'Baby Care', null, 'root', ['baby care', 'infant care'], 'Diapers, wipes, and baby bath/skin essentials'),
  defineNode('baby_care.essentials', 'Baby Essentials', 'baby_care', 'category', ['baby essentials', 'infant essentials'], 'Everyday baby diapering and gentle care essentials'),
  defineNode('baby_care.essentials.diapers', 'Diapers', 'baby_care.essentials', 'leaf', ['diapers', 'baby diapers', 'diaper pants'], 'Disposable baby diapers and pants'),
  defineNode('baby_care.essentials.baby_wipes', 'Baby Wipes', 'baby_care.essentials', 'leaf', ['baby wipes', 'infant wipes'], 'Gentle wet wipes for infants'),
  defineNode('baby_care.essentials.baby_skincare', 'Baby Skincare', 'baby_care.essentials', 'leaf', ['baby lotion', 'infant lotion', 'baby oil', 'baby powder', 'rash cream'], 'Lotions, oils, and powders formulated for babies'),
  defineNode('baby_care.essentials.baby_bath', 'Baby Bath Products', 'baby_care.essentials', 'leaf', ['baby wash', 'baby shampoo', 'baby soap'], 'Mild baby bath washes and soaps'),

  // =========================================================================
  // 7. ELECTRONICS & APPLIANCES
  // =========================================================================
  defineNode('electronics', 'Electronics & Appliances', null, 'root', ['electronics', 'home electronics', 'electricals'], 'Electric household appliances, lighting, power accessories, and cables'),
  defineNode('electronics.appliances', 'Home Appliances & Fans', 'electronics', 'category', ['appliances', 'home appliances', 'electrical appliances'], 'Cooling fans, irons, and small electrical kitchen/home appliances'),
  defineNode('electronics.appliances.fans', 'Fans', 'electronics.appliances', 'leaf', ['electric fan', 'ceiling fan', 'table fan', 'pedestal fan', 'exhaust fan'], 'Electric cooling and ventilation fans (excludes unrelated substrings)'),
  defineNode('electronics.appliances.electric_irons', 'Electric Irons', 'electronics.appliances', 'leaf', ['electric iron', 'dry iron', 'steam iron'], 'Garment pressing electric irons'),
  defineNode('electronics.appliances.small_appliances', 'Small Household Appliances', 'electronics.appliances', 'leaf', ['electric kettle', 'mixer grinder', 'induction cooktop', 'room heater'], 'Small domestic electric kitchen and home appliances'),
  defineNode('electronics.lighting_accessories', 'Lighting & Power Accessories', 'electronics', 'category', ['lighting and accessories', 'mobile accessories'], 'Bulbs, chargers, data cables, extension cords, and batteries'),
  defineNode('electronics.lighting_accessories.lighting', 'Lighting & Bulbs', 'electronics.lighting_accessories', 'leaf', ['led bulb', 'tube light', 'emergency light', 'flashlight'], 'LED bulbs, battens, torches, and lamps'),
  defineNode('electronics.lighting_accessories.chargers', 'Chargers & Adapters', 'electronics.lighting_accessories', 'leaf', ['mobile charger', 'usb charger', 'power adapter'], 'Wall chargers and USB power adapters'),
  defineNode('electronics.lighting_accessories.cables', 'Cables & Wires', 'electronics.lighting_accessories', 'leaf', ['usb cable', 'charging cable', 'data cable', 'extension board'], 'USB/charging cables and extension cords'),
  defineNode('electronics.lighting_accessories.batteries', 'Batteries', 'electronics.lighting_accessories', 'leaf', ['batteries', 'aa battery', 'aaa battery', 'alkaline cell'], 'Primary and rechargeable consumer cells'),
  defineNode('electronics.lighting_accessories.bulb_holders', 'Bulb Holders', 'electronics.lighting_accessories', 'leaf', ['bulb holder', 'lamp holder'], 'Ceiling and batten electrical bulb holders'),
  defineNode('electronics.lighting_accessories.extension_boards', 'Extension Boards & Cords', 'electronics.lighting_accessories', 'leaf', ['extension board', 'power strip', 'extension cord'], 'Multi-socket electrical power extension boards'),
  defineNode('electronics.smartphones', 'Smartphones & Mobile Devices', 'electronics', 'category', ['smartphones', 'mobile phones', 'mobiles', 'phones'], 'Mobile handsets and 4G/5G smartphones'),
  defineNode('electronics.smartphones.mobile_phones', 'Smartphones', 'electronics.smartphones', 'leaf', ['smartphone', 'mobile phone', 'android phone'], 'Mobile smartphones with RAM and storage configurations'),
  defineNode('electronics.audio', 'Audio & Headphones', 'electronics', 'category', ['audio accessories', 'headphones and earphones'], 'Wired and wireless headphones, earphones, and earbuds'),
  defineNode('electronics.audio.headphones_earphones', 'Headphones & Earphones', 'electronics.audio', 'leaf', ['headphone', 'headphones', 'earphones', 'earbuds', 'headset'], 'Headsets, wired earphones, and wireless audio'),
  defineNode('electronics.electrical_fittings', 'Switches, Sockets, Wiring & MCBs', 'electronics', 'category', ['electrical accessories', 'electrical fittings', 'wiring and switches'], 'Modular switchboards, plugs, sockets, MCBs, copper wires, and insulating tape'),
  defineNode('electronics.electrical_fittings.switches_boards', 'Switches & Switchboards', 'electronics.electrical_fittings', 'leaf', ['switchboard', 'switch board', 'modular switch', 'electrical switch'], 'Electrical switches and modular switchboards'),
  defineNode('electronics.electrical_fittings.plugs_sockets', 'Plugs & Sockets', 'electronics.electrical_fittings', 'leaf', ['electrical plug', '3 pin plug', '3 pin socket', 'power socket'], 'Electrical plugs, power tops, and sockets'),
  defineNode('electronics.electrical_fittings.wiring_cables', 'Electrical Wiring', 'electronics.electrical_fittings', 'leaf', ['copper wire', 'electrical wire', 'house wire'], 'Insulated electrical copper wires'),
  defineNode('electronics.electrical_fittings.electrical_tape', 'Electrical Tape', 'electronics.electrical_fittings', 'leaf', ['electrical tape', 'electric tape', 'insulation tape'], 'PVC electrical insulating tapes'),
  defineNode('electronics.electrical_fittings.circuit_breakers_mcb', 'Circuit Breakers & MCBs', 'electronics.electrical_fittings', 'leaf', ['mcb', 'circuit breaker', 'miniature circuit breaker'], 'Protective MCB electrical switches'),

  // =========================================================================
  // 8. PHARMACY & WELLNESS (Broad Non-Diagnostic Categories Only)
  // =========================================================================
  defineNode('pharmacy_wellness', 'Pharmacy & Wellness', null, 'root', ['pharmacy', 'wellness', 'health care'], 'Broad OTC wellness, first-aid, and hygiene supplies without clinical diagnosis'),
  defineNode('pharmacy_wellness.otc_care', 'First Aid & General Wellness', 'pharmacy_wellness', 'category', ['first aid', 'otc wellness'], 'Non-diagnostic OTC antiseptics, bandages, hydration salts, and daily wellness'),
  defineNode('pharmacy_wellness.otc_care.antiseptics_first_aid', 'Antiseptics & First Aid', 'pharmacy_wellness.otc_care', 'leaf', ['antiseptic liquid', 'bandages', 'cotton wool', 'first aid'], 'Topical antiseptic liquids, dressings, and first-aid supplies'),
  defineNode('pharmacy_wellness.otc_care.hygiene_sanitizers', 'Sanitizers & Masks', 'pharmacy_wellness.otc_care', 'leaf', ['hand sanitizer', 'face mask', 'thermometer'], 'Alcohol hand sanitizers, protective masks, and thermometers'),
  defineNode('pharmacy_wellness.otc_care.general_wellness', 'Vitamins, Hydration & Wellness', 'pharmacy_wellness.otc_care', 'leaf', ['oral rehydration salts', 'ors', 'multivitamin', 'digestive salts'], 'Broad non-prescription OTC wellness and hydration products'),
  defineNode('pharmacy_wellness.medicines_care', 'Pharmacy Medicines & Wellness Categories', 'pharmacy_wellness', 'category', ['pharmacy care', 'wellness products', 'pharmacy products'], 'Scoped non-diagnostic product families without clinical indication or prescription claims'),
  defineNode('pharmacy_wellness.medicines_care.digestive_care', 'Digestive Care & Antacids', 'pharmacy_wellness.medicines_care', 'leaf', ['digestive care', 'antacid', 'digestive syrup'], 'Antacids, digestive enzymes, and stomach-care formulations (no clinical diagnosis inferred)'),
  defineNode('pharmacy_wellness.medicines_care.nutritional_supplements', 'Nutritional & Vitamin Supplements', 'pharmacy_wellness.medicines_care', 'leaf', ['nutritional supplements', 'vitamin capsules', 'glucose powder'], 'Vitamin capsules, electrolyte powders, and nutrition supplements'),
  defineNode('pharmacy_wellness.medicines_care.respiratory_care', 'Respiratory & Cold Relief Products', 'pharmacy_wellness.medicines_care', 'leaf', ['nasal inhaler', 'respiratory care', 'cough care'], 'Topical inhalers and respiratory comfort products'),
  defineNode('pharmacy_wellness.medicines_care.sexual_wellness', 'Sexual Wellness', 'pharmacy_wellness.medicines_care', 'leaf', ['sexual wellness', 'condoms'], 'Condoms and personal wellness packs'),
  defineNode('pharmacy_wellness.medicines_care.general_medicines', 'Medicines & Pharmaceutical Formulations', 'pharmacy_wellness.medicines_care', 'leaf', ['medicines', 'pharmacy tablets', 'pharmacy syrup'], 'Catalogued medicine packs without inferred therapeutic suitability or dosage guidance'),

  // =========================================================================
  // 9. PREPARED FOOD & RESTAURANT MEALS
  // =========================================================================
  defineNode('prepared_food', 'Prepared Food & Restaurant Meals', null, 'root', ['prepared food', 'restaurant meals', 'fast food', 'cooked food', 'dishes'], 'Ready-to-eat cooked meals, curries, rolls, momos, biryani, and restaurant dishes'),
  defineNode('prepared_food.rice_meals', 'Biryani, Fried Rice & Thalis', 'prepared_food', 'category', ['rice dishes', 'biryani and pulao', 'complete meals'], 'Cooked rice dishes, biryanis, pulaos, and complete thalis'),
  defineNode('prepared_food.rice_meals.biryani_pulao', 'Biryani & Pulao', 'prepared_food.rice_meals', 'leaf', ['biryani', 'pulao', 'dum biryani'], 'Cooked spiced rice meals with meat, eggs, or vegetables'),
  defineNode('prepared_food.rice_meals.fried_rice', 'Fried Rice', 'prepared_food.rice_meals', 'leaf', ['fried rice', 'egg fried rice', 'paneer fried rice'], 'Wok-tossed cooked fried rice dishes'),
  defineNode('prepared_food.rice_meals.thali_meals', 'Thali & Complete Meals', 'prepared_food.rice_meals', 'leaf', ['thali', 'meal combo', 'roti sabji', 'puri sabji'], 'Plated complete Indian restaurant meals'),
  defineNode('prepared_food.curries_breads', 'Curries, Gravies & Indian Breads', 'prepared_food', 'category', ['curries and gravies', 'indian breads'], 'Cooked curries, masalas, rotis, parathas, and kulchas'),
  defineNode('prepared_food.curries_breads.curries_gravies', 'Curries & Gravies', 'prepared_food.curries_breads', 'leaf', ['curry', 'butter masala', 'kadai curry', 'do pyaza'], 'Cooked vegetable, paneer, egg, fish, or meat curries and gravies'),
  defineNode('prepared_food.curries_breads.roti_paratha', 'Roti, Paratha & Breads', 'prepared_food.curries_breads', 'leaf', ['paratha', 'tawa roti', 'roti', 'kulcha'], 'Prepared flatbreads, stuffed parathas, and kulchas'),
  defineNode('prepared_food.fast_food_noodles', 'Momos, Rolls, Noodles & Fast Food', 'prepared_food', 'category', ['noodles and momos', 'rolls and burgers'], 'Momos, wraps, shawarma, chowmein, cooked Maggi/pasta, burgers, and pizza'),
  defineNode('prepared_food.fast_food_noodles.momos_dumplings', 'Momos & Dumplings', 'prepared_food.fast_food_noodles', 'leaf', ['momo', 'momos', 'dumplings', 'fried momo'], 'Steamed, pan-fried, kurkure, and gravy momos'),
  defineNode('prepared_food.fast_food_noodles.rolls_wraps_shawarma', 'Rolls, Wraps & Shawarma', 'prepared_food.fast_food_noodles', 'leaf', ['kathi roll', 'veg roll', 'chicken roll', 'shawarma', 'food wrap'], 'Prepared kathi rolls, shawarmas, and stuffed wraps'),
  defineNode('prepared_food.fast_food_noodles.chowmein_noodles', 'Prepared Chowmein & Noodles', 'prepared_food.fast_food_noodles', 'leaf', ['chowmein', 'chow mein', 'hakka chowmein'], 'Stir-fried restaurant chowmein dishes'),
  defineNode('prepared_food.fast_food_noodles.prepared_pasta_maggi', 'Prepared Pasta & Maggi', 'prepared_food.fast_food_noodles', 'leaf', ['prepared maggi', 'cooked pasta', 'egg pasta'], 'Cooked plated Maggi and restaurant pasta dishes'),
  defineNode('prepared_food.fast_food_noodles.burgers_sandwiches', 'Burgers & Sandwiches', 'prepared_food.fast_food_noodles', 'leaf', ['burger', 'burgers', 'sandwich', 'grilled sandwich'], 'Prepared burgers and grilled/cold sandwiches'),
  defineNode('prepared_food.fast_food_noodles.pizza', 'Pizza', 'prepared_food.fast_food_noodles', 'leaf', ['pizza', 'pizzas', 'cheese pizza'], 'Freshly baked pizzas'),
  defineNode('prepared_food.starters_snacks', 'Chicken Starters, Snacks, Eggs & Soups', 'prepared_food', 'category', ['starters and snacks', 'chicken dishes', 'soups'], 'Fried snacks, chicken starters, cooked egg dishes, and hot soups/thukpa'),
  defineNode('prepared_food.starters_snacks.chicken_starters', 'Chicken Starters & Tandoori', 'prepared_food.starters_snacks', 'leaf', ['chicken starters', 'chicken lollipop', 'chicken 65', 'crispy chicken', 'chicken dry fry'], 'Cooked crispy, dry-fry, lolipop, wings, and tandoori chicken starters'),
  defineNode('prepared_food.starters_snacks.fried_snacks', 'Fried Fast-Food Snacks', 'prepared_food.starters_snacks', 'leaf', ['french fries', 'samosa', 'pakoda', 'pakora', 'nuggets'], 'Prepared fries, samosas, pakodas, nuggets, and savory street snacks'),
  defineNode('prepared_food.starters_snacks.egg_breakfast_dishes', 'Egg & Breakfast Dishes', 'prepared_food.starters_snacks', 'leaf', ['omelette', 'poached egg', 'egg bhurji'], 'Cooked omelette, bhurji, poached eggs, and breakfast plates'),
  defineNode('prepared_food.starters_snacks.soups_thukpa', 'Soups & Thukpa', 'prepared_food.starters_snacks', 'leaf', ['soup', 'thukpa', 'manchow soup'], 'Hot restaurant soups and noodle thukpa bowls'),
  defineNode('prepared_food.desserts', 'Prepared Desserts', 'prepared_food', 'category', ['prepared desserts', 'ice desserts'], 'Prepared bingsu, cakes, pastries, and sweet dishes'),
  defineNode('prepared_food.desserts.prepared_desserts', 'Cakes, Bingsu & Prepared Sweets', 'prepared_food.desserts', 'leaf', ['bingsu', 'dry cake', 'pastry'], 'Prepared plated desserts, dry cakes, and shaved-ice bowls'),

  // =========================================================================
  // 9. OTHER & UNCLASSIFIED
  // =========================================================================
  defineNode('unclassified', 'Other & Unclassified', null, 'root', ['other', 'unclassified'], 'Safe fallback container for items not yet confidently classified'),
  defineNode('unclassified.unknown', 'Unclassified / Review Needed', 'unclassified', 'leaf', [], 'Products lacking confident classification signals remain compatible with lexical search')
]);

module.exports = {
  TAXONOMY_VERSION,
  SUPPORTED_NODE_TYPES,
  RAW_TAXONOMY_NODES
};
