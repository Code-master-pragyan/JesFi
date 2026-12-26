'use strict';

/**
 * PHASE 2A.1 DETERMINISTIC SYNTHETIC MULTI-STORE CATALOG
 *
 * Strictly conforms to existing Town, Shop, Product, and User Mongoose schemas.
 * Uses deterministic 24-hex ObjectId strings, timestamps, and coordinates.
 */

const mongoose = require('mongoose');

const BaseProductModel = require('../src/models/Product');
const BaseShopModel = require('../src/models/Shop');
const BaseTownModel = require('../src/models/Town');

function makeObjectId(prefixHex, num) {
  const suffix = String(num).padStart(24 - prefixHex.length, '0');
  return new mongoose.Types.ObjectId(`${prefixHex}${suffix}`);
}

const FIXED_DATE = new Date('2026-12-01T10:00:00.000Z');

// Deterministic Town IDs
const TOWN_IDS = {
  MANGALDAI: makeObjectId('67510000000000000000', 1),
  KHARUPETIA: makeObjectId('67510000000000000000', 2),
  GHOST_INACTIVE: makeObjectId('67510000000000000000', 3)
};

// Deterministic Shop IDs
const SHOP_IDS = {
  KIRANA_MANGALDAI: makeObjectId('67520000000000000000', 1),
  PHARMACY_MANGALDAI: makeObjectId('67520000000000000000', 2),
  ELECTRONICS_MANGALDAI: makeObjectId('67520000000000000000', 3),
  PRODUCE_MANGALDAI: makeObjectId('67520000000000000000', 4),
  BAKERY_CLOSED_MANGALDAI: makeObjectId('67520000000000000000', 5), // isActive: true, isAcceptingOrders: false
  INACTIVE_SHOP_MANGALDAI: makeObjectId('67520000000000000000', 6), // isActive: false
  SUPERBAZAAR_KHARUPETIA: makeObjectId('67520000000000000000', 7),  // Second active town
  GHOST_SHOP: makeObjectId('67520000000000000000', 8)               // Active shop inside inactive town
};

// Deterministic User IDs
const USER_IDS = {
  CUSTOMER_1: makeObjectId('67530000000000000000', 1),
  MANAGER_MANGALDAI: makeObjectId('67530000000000000000', 2),
  MANAGER_KHARUPETIA: makeObjectId('67530000000000000000', 3),
  SUPER_ADMIN: makeObjectId('67530000000000000000', 4)
};

// Named Product IDs referenced by regression tests & evaluation dataset
const PRODUCT_IDS = {};
function pid(key, index) {
  const id = makeObjectId('67540000000000000000', index);
  PRODUCT_IDS[key] = id.toString();
  return id;
}

const CUSTOMER_COORDS = {
  MANGALDAI_CENTER: { lat: 26.440, lng: 92.030 },
  KHARUPETIA_CENTER: { lat: 26.520, lng: 92.140 }
};

function buildBaseEntities() {
  const towns = [
    {
      _id: TOWN_IDS.MANGALDAI,
      name: 'Mangaldai',
      district: 'Darrang',
      location: { type: 'Point', coordinates: [92.030, 26.440] },
      serviceRadiusKm: 20,
      manager: USER_IDS.MANAGER_MANGALDAI,
      isActive: true,
      createdAt: FIXED_DATE,
      updatedAt: FIXED_DATE
    },
    {
      _id: TOWN_IDS.KHARUPETIA,
      name: 'Kharupetia',
      district: 'Darrang',
      location: { type: 'Point', coordinates: [92.140, 26.520] },
      serviceRadiusKm: 20,
      manager: USER_IDS.MANAGER_KHARUPETIA,
      isActive: true,
      createdAt: FIXED_DATE,
      updatedAt: FIXED_DATE
    },
    {
      _id: TOWN_IDS.GHOST_INACTIVE,
      name: 'GhostTown',
      district: 'Darrang',
      location: { type: 'Point', coordinates: [92.250, 26.600] },
      serviceRadiusKm: 15,
      isActive: false,
      createdAt: FIXED_DATE,
      updatedAt: FIXED_DATE
    }
  ];

  const shops = [
    {
      _id: SHOP_IDS.KIRANA_MANGALDAI,
      name: 'Brahmaputra Kirana & Mart',
      town: TOWN_IDS.MANGALDAI,
      category: 'Grocery',
      address: 'Station Road, Mangaldai',
      location: { type: 'Point', coordinates: [92.031, 26.441] }, // ~0.15 km
      phone: '9876500001',
      shopkeeperName: 'Ramesh Das',
      shopkeeperEmail: 'kirana-private@example.invalid',
      shopkeeperPhone: '9876500001',
      manager: USER_IDS.MANAGER_MANGALDAI,
      commissionRate: 10,
      isActive: true,
      isAcceptingOrders: true,
      operatingHours: { opensAt: '07:30', closesAt: '21:30' }
    },
    {
      _id: SHOP_IDS.PHARMACY_MANGALDAI,
      name: 'Swasthya Pharmacy & Care',
      town: TOWN_IDS.MANGALDAI,
      category: 'Pharmacy',
      address: 'Hospital Chariali, Mangaldai',
      location: { type: 'Point', coordinates: [92.038, 26.446] }, // ~1.0 km
      phone: '9876500002',
      shopkeeperName: 'Dr. Bhaskar Kalita',
      shopkeeperEmail: 'pharmacy-private@example.invalid',
      shopkeeperPhone: '9876500002',
      manager: USER_IDS.MANAGER_MANGALDAI,
      commissionRate: 12,
      isActive: true,
      isAcceptingOrders: true,
      operatingHours: { opensAt: '08:00', closesAt: '22:00' }
    },
    {
      _id: SHOP_IDS.ELECTRONICS_MANGALDAI,
      name: 'Assam Electronics & Appliances',
      town: TOWN_IDS.MANGALDAI,
      category: 'Electronics',
      address: 'Bhebarghat Complex, Mangaldai',
      location: { type: 'Point', coordinates: [92.046, 26.452] }, // ~2.1 km
      phone: '9876500003',
      shopkeeperName: 'Pradip Sarma',
      shopkeeperEmail: 'elec-private@example.invalid',
      shopkeeperPhone: '9876500003',
      manager: USER_IDS.MANAGER_MANGALDAI,
      commissionRate: 8,
      isActive: true,
      isAcceptingOrders: true,
      operatingHours: { opensAt: '09:00', closesAt: '20:30' }
    },
    {
      _id: SHOP_IDS.PRODUCE_MANGALDAI,
      name: 'Darrang Fresh Produce & Meat',
      town: TOWN_IDS.MANGALDAI,
      category: 'Vegetables',
      address: 'Daily Bazar, Mangaldai',
      location: { type: 'Point', coordinates: [92.035, 26.443] }, // ~0.6 km
      phone: '9876500004',
      shopkeeperName: 'Biren Deka',
      shopkeeperEmail: 'produce-private@example.invalid',
      shopkeeperPhone: '9876500004',
      manager: USER_IDS.MANAGER_MANGALDAI,
      commissionRate: 10,
      isActive: true,
      isAcceptingOrders: true,
      operatingHours: { opensAt: '06:30', closesAt: '20:00' }
    },
    {
      _id: SHOP_IDS.BAKERY_CLOSED_MANGALDAI,
      name: 'Royal Bakery & Dairy Hub',
      town: TOWN_IDS.MANGALDAI,
      category: 'Bakery',
      address: 'College Road, Mangaldai',
      location: { type: 'Point', coordinates: [92.033, 26.442] }, // ~0.37 km
      phone: '9876500005',
      shopkeeperName: 'Imran Ali',
      shopkeeperEmail: 'bakery-private@example.invalid',
      shopkeeperPhone: '9876500005',
      manager: USER_IDS.MANAGER_MANGALDAI,
      commissionRate: 10,
      isActive: true,
      isAcceptingOrders: false, // Temporarily closed!
      operatingHours: { opensAt: '08:00', closesAt: '21:00' }
    },
    {
      _id: SHOP_IDS.INACTIVE_SHOP_MANGALDAI,
      name: 'Old Closed Provision Store',
      town: TOWN_IDS.MANGALDAI,
      category: 'Grocery',
      address: 'Old Market, Mangaldai',
      location: { type: 'Point', coordinates: [92.030, 26.440] },
      phone: '9876500006',
      manager: USER_IDS.MANAGER_MANGALDAI,
      commissionRate: 10,
      isActive: false, // Permanently inactive!
      isAcceptingOrders: false,
      operatingHours: { opensAt: '08:00', closesAt: '20:00' }
    },
    {
      _id: SHOP_IDS.SUPERBAZAAR_KHARUPETIA,
      name: 'Kharupetia Super Bazaar',
      town: TOWN_IDS.KHARUPETIA,
      category: 'Grocery',
      address: 'Main Bazaar, Kharupetia',
      location: { type: 'Point', coordinates: [92.141, 26.521] }, // ~14.2 km from Mangaldai
      phone: '9876500007',
      shopkeeperName: 'Suresh Agarwal',
      shopkeeperEmail: 'kharu-private@example.invalid',
      shopkeeperPhone: '9876500007',
      manager: USER_IDS.MANAGER_KHARUPETIA,
      commissionRate: 10,
      isActive: true,
      isAcceptingOrders: true,
      operatingHours: { opensAt: '08:00', closesAt: '21:00' }
    },
    {
      _id: SHOP_IDS.GHOST_SHOP,
      name: 'GhostTown General Store',
      town: TOWN_IDS.GHOST_INACTIVE,
      category: 'Grocery',
      address: 'Ghost Road',
      location: { type: 'Point', coordinates: [92.250, 26.600] },
      phone: '9876500008',
      commissionRate: 10,
      isActive: true,
      isAcceptingOrders: true,
      operatingHours: { opensAt: '08:00', closesAt: '21:00' }
    }
  ];

  const users = [
    {
      _id: USER_IDS.CUSTOMER_1,
      name: 'Test Customer',
      role: 'customer',
      town: TOWN_IDS.MANGALDAI,
      isActive: true
    },
    {
      _id: USER_IDS.MANAGER_MANGALDAI,
      name: 'Mangaldai Manager',
      role: 'shop_manager',
      shop: SHOP_IDS.KIRANA_MANGALDAI,
      town: TOWN_IDS.MANGALDAI,
      isActive: true
    },
    {
      _id: USER_IDS.MANAGER_KHARUPETIA,
      name: 'Kharupetia Manager',
      role: 'shop_manager',
      shop: SHOP_IDS.SUPERBAZAAR_KHARUPETIA,
      town: TOWN_IDS.KHARUPETIA,
      isActive: true
    },
    {
      _id: USER_IDS.SUPER_ADMIN,
      name: 'Super Admin',
      role: 'super_admin',
      isActive: true
    }
  ];

  return { towns, shops, users };
}

function makeProduct(idx, key, fields) {
  const shopTownMap = {
    [SHOP_IDS.KIRANA_MANGALDAI.toString()]: TOWN_IDS.MANGALDAI,
    [SHOP_IDS.PHARMACY_MANGALDAI.toString()]: TOWN_IDS.MANGALDAI,
    [SHOP_IDS.ELECTRONICS_MANGALDAI.toString()]: TOWN_IDS.MANGALDAI,
    [SHOP_IDS.PRODUCE_MANGALDAI.toString()]: TOWN_IDS.MANGALDAI,
    [SHOP_IDS.BAKERY_CLOSED_MANGALDAI.toString()]: TOWN_IDS.MANGALDAI,
    [SHOP_IDS.INACTIVE_SHOP_MANGALDAI.toString()]: TOWN_IDS.MANGALDAI,
    [SHOP_IDS.SUPERBAZAAR_KHARUPETIA.toString()]: TOWN_IDS.KHARUPETIA,
    [SHOP_IDS.GHOST_SHOP.toString()]: TOWN_IDS.GHOST_INACTIVE
  };

  const _id = pid(key, idx);
  const price = fields.price;
  const retailPrice = fields.retailPrice !== undefined ? fields.retailPrice : price;
  const wholesalePrice = fields.wholesalePrice !== undefined ? fields.wholesalePrice : Math.max(0, Math.round(price * 0.75));
  const costPrice = fields.costPrice !== undefined ? fields.costPrice : wholesalePrice;

  return {
    _id,
    shop: fields.shop,
    town: fields.town || shopTownMap[fields.shop.toString()],
    name: fields.name,
    category: fields.category,
    description: fields.description !== undefined ? fields.description : '',
    unit: fields.unit || '1 unit',
    retailPrice,
    wholesalePrice,
    price: retailPrice,
    costPrice,
    originalPrice: fields.originalPrice !== undefined ? fields.originalPrice : Math.round(retailPrice * 1.1),
    stock: fields.stock !== undefined ? fields.stock : 20,
    image: fields.image || `https://cdn.example.invalid/products/${key}.jpg`,
    images: fields.images || [`https://cdn.example.invalid/products/${key}.jpg`],
    variants: fields.variants || [],
    defaultColorName: fields.defaultColorName || '',
    colorVariants: fields.colorVariants || [],
    isAvailable: fields.isAvailable !== undefined ? fields.isAvailable : true,
    ...(fields.catalogSource !== undefined ? { catalogSource: fields.catalogSource } : {}),
    openBoxDelivery: Boolean(fields.openBoxDelivery),
    isReturnable: Boolean(fields.isReturnable),
    rating: fields.rating !== undefined ? fields.rating : 4.8,
    ratingCount: fields.ratingCount !== undefined ? fields.ratingCount : 5,
    soldCount: fields.soldCount !== undefined ? fields.soldCount : 10,
    createdAt: FIXED_DATE,
    updatedAt: FIXED_DATE
  };
}

function buildSyntheticCatalog({ validateSchemas = true } = {}) {
  const { towns, shops, users } = buildBaseEntities();

  const S_KIRANA = SHOP_IDS.KIRANA_MANGALDAI;
  const S_PHARMA = SHOP_IDS.PHARMACY_MANGALDAI;
  const S_ELEC = SHOP_IDS.ELECTRONICS_MANGALDAI;
  const S_PRODUCE = SHOP_IDS.PRODUCE_MANGALDAI;
  const S_BAKERY_CLOSED = SHOP_IDS.BAKERY_CLOSED_MANGALDAI;
  const S_INACTIVE = SHOP_IDS.INACTIVE_SHOP_MANGALDAI;
  const S_KHARU = SHOP_IDS.SUPERBAZAAR_KHARUPETIA;
  const S_GHOST = SHOP_IDS.GHOST_SHOP;

  let i = 1;
  const p = (key, fields) => makeProduct(i++, key, fields);

  const products = [
    // --- DAIRY (Milk, Curd, Paneer, Butter, Cheese + Variant Price Test + Cross-Shop/Cross-Town Dupes) ---
    p('MILK_AMUL_TAAZA_KIRANA', {
      shop: S_KIRANA,
      name: 'Amul Taaza Milk',
      category: 'Grocery', // Broad legacy category
      description: 'Pasteurized toned fresh milk pouch',
      unit: '500 ml',
      price: 35,
      soldCount: 45,
      variants: [
        { label: '500 ml', price: 35, wholesalePrice: 28, stock: 25 },
        { label: '1 L', price: 90, wholesalePrice: 74, stock: 12 } // > 80! Crucial for "milk 1L under 80"
      ]
    }),
    p('MILK_AMUL_TAAZA_BAKERY_CLOSED', {
      shop: S_BAKERY_CLOSED,
      name: 'Amul Taaza Milk',
      category: 'Dairy',
      description: 'Fresh daily toned milk',
      unit: '500 ml',
      price: 34,
      soldCount: 15
    }),
    p('MILK_AMUL_TAAZA_KHARU', {
      shop: S_KHARU,
      name: 'Amul Taaza Milk',
      category: 'Dairy',
      description: 'Toned fresh milk 500ml',
      unit: '500 ml',
      price: 33,
      soldCount: 22
    }),
    p('MILK_COW_1L_KIRANA', {
      shop: S_KIRANA,
      name: 'Mother Dairy Full Cream Milk 1L',
      category: 'Dairy',
      description: 'Fresh farm cow milk 1 liter pack',
      unit: '1 L',
      price: 72, // Eligible for "milk 1L under 80"!
      soldCount: 30
    }),
    p('MILK_TONED_250ML_PHARMA', {
      shop: S_PHARMA,
      name: 'Amul Gold UHT Milk',
      category: 'Grocery',
      description: '', // Missing description
      unit: '500 ml',
      price: 38,
      soldCount: 12
    }),
    p('DAIRY_CURD_KIRANA', {
      shop: S_KIRANA,
      name: 'Amul Masti Dahi Curd',
      category: 'Grocery',
      description: 'Thick fresh creamy yogurt',
      unit: '400 g',
      price: 35,
      soldCount: 28
    }),
    p('DAIRY_PANEER_KIRANA', {
      shop: S_KIRANA,
      name: 'Amul Fresh Malai Paneer',
      category: 'Dairy',
      description: 'Soft cottage cheese block',
      unit: '200 g',
      price: 92,
      soldCount: 33
    }),
    p('DAIRY_BUTTER_KIRANA', {
      shop: S_KIRANA,
      name: 'Amul Pasteurized Butter',
      category: 'Grocery',
      description: 'Salted dairy butter block',
      unit: '100 g',
      price: 58,
      soldCount: 40
    }),
    p('DAIRY_CHEESE_KIRANA', {
      shop: S_KIRANA,
      name: 'Amul Processed Cheese Slices',
      category: 'Dairy',
      description: '10 slice pack for sandwiches',
      unit: '200 g',
      price: 135,
      soldCount: 19
    }),
    p('BREAKFAST_EGGS_KIRANA', {
      shop: S_KIRANA,
      name: 'Farm Fresh White Eggs',
      category: 'Grocery',
      description: 'Protein rich breakfast eggs',
      unit: '6 pcs',
      price: 54,
      soldCount: 52
    }),
    p('BREAKFAST_OATS_KIRANA', {
      shop: S_KIRANA,
      name: 'Quaker Rolled Oats',
      category: 'Grocery',
      description: 'Healthy wholegrain breakfast cereal',
      unit: '400 g',
      price: 95,
      soldCount: 18
    }),
    p('BREAKFAST_CORNFLAKES_KIRANA', {
      shop: S_KIRANA,
      name: 'Kelloggs Corn Flakes Original',
      category: 'Grocery',
      description: 'Crispy morning breakfast cereal',
      unit: '250 g',
      price: 110,
      soldCount: 14
    }),
    p('BREAKFAST_JAM_KIRANA', {
      shop: S_KIRANA,
      name: 'Kissan Mixed Fruit Jam',
      category: 'Grocery',
      description: 'Sweet bread spread',
      unit: '200 g',
      price: 75,
      soldCount: 16
    }),
    p('BREAKFAST_BREAD_BAKERY_CLOSED', {
      shop: S_BAKERY_CLOSED,
      name: 'Whole Wheat Brown Bread',
      category: 'Bakery',
      description: 'Freshly baked soft slice bread',
      unit: '400 g',
      price: 45,
      soldCount: 25
    }),
    p('BREAKFAST_BREAD_KIRANA', {
      shop: S_KIRANA,
      name: 'Harvest Gold White Sandwich Bread',
      category: 'Grocery',
      description: 'Soft sliced bread loaf',
      unit: '400 g',
      price: 42,
      soldCount: 38
    }),

    // --- STAPLES (Atta, Rice, Pulses, Cooking Oils, Maggi/Noodles) ---
    p('ATTA_AASHIRVAAD_5KG', {
      shop: S_KIRANA,
      name: 'Aashirvaad Shudh Chakki Atta',
      category: 'Grocery',
      description: '100% whole wheat flour chakki atta',
      unit: '5 kg',
      price: 255,
      soldCount: 65,
      variants: [
        { label: '1 kg', price: 58, wholesalePrice: 48, stock: 20 },
        { label: '5 kg', price: 255, wholesalePrice: 220, stock: 15 }
      ]
    }),
    p('ATTA_AASHIRVAAD_1KG_KHARU', {
      shop: S_KHARU,
      name: 'Aashirvaad Shudh Chakki Atta 1kg',
      category: 'Grocery',
      description: 'Whole wheat atta',
      unit: '1 kg',
      price: 56,
      soldCount: 20
    }),
    p('ATTA_FORTUNE_5KG', {
      shop: S_KIRANA,
      name: 'Fortune Chakki Fresh Atta 5kg',
      category: 'Grocery',
      description: 'Soft roti wheat flour',
      unit: '5 kg',
      price: 245,
      soldCount: 14
    }),
    p('RICE_BASMATI_5KG_KIRANA', {
      shop: S_KIRANA,
      name: 'India Gate Basmati Rice Classic 5kg',
      category: 'Grocery',
      description: 'Long grain aromatic basmati chawal',
      unit: '5 kg',
      price: 465, // Under 500!
      soldCount: 35
    }),
    p('RICE_BASMATI_1KG_KIRANA', {
      shop: S_KIRANA,
      name: 'India Gate Basmati Rice Classic 1kg',
      category: 'Grocery',
      description: 'Long grain rice 1 kg pack',
      unit: '1 kg',
      price: 105,
      soldCount: 40
    }),
    p('RICE_SONA_5KG_PREMIUM', {
      shop: S_KIRANA,
      name: 'Daawat Rozana Basmati Rice 5kg',
      category: 'Grocery',
      description: 'Aged basmati rice 5kg bag',
      unit: '5 kg',
      price: 540, // > 500
      soldCount: 18
    }),
    p('RICE_JOHA_KHARU', {
      shop: S_KHARU,
      name: 'Assam Joha Aromatic Rice',
      category: 'Grocery',
      description: 'Traditional Assam saul rice 1 kg',
      unit: '1 kg',
      price: 120,
      soldCount: 22
    }),
    p('DAL_TOOR_KIRANA', {
      shop: S_KIRANA,
      name: 'Tata Sampann Unpolished Toor Dal',
      category: 'Grocery',
      description: 'Protein rich arhar lentils',
      unit: '1 kg',
      price: 168,
      soldCount: 27
    }),
    p('DAL_MOONG_KIRANA', {
      shop: S_KIRANA,
      name: 'Yellow Moong Dal Split',
      category: 'Grocery',
      description: 'Clean nutritious pulses',
      unit: '500 g',
      price: 78,
      soldCount: 19
    }),
    p('OIL_MUSTARD_KIRANA', {
      shop: S_KIRANA,
      name: 'Fortune Kachi Ghani Mustard Oil',
      category: 'Grocery',
      description: 'Pure cold-pressed cooking mustard oil',
      unit: '1 L',
      price: 162, // Under 200!
      soldCount: 70
    }),
    p('OIL_SUNFLOWER_KIRANA', {
      shop: S_KIRANA,
      name: 'Saffola Gold Refined Cooking Oil',
      category: 'Grocery',
      description: 'Blended edible vegetable cooking oil',
      unit: '1 L',
      price: 188,
      soldCount: 25
    }),
    p('OIL_EDIBLE_COCONUT_KIRANA', {
      shop: S_KIRANA,
      name: 'Pure Edible Coconut Cooking Oil',
      category: 'Grocery',
      description: '100% pure cold pressed coconut oil for cooking',
      unit: '500 ml',
      price: 225, // > 200
      soldCount: 10
    }),
    p('MAGGI_MASALA_KIRANA', {
      shop: S_KIRANA,
      name: 'Maggi 2-Minute Masala Noodles',
      category: 'Grocery',
      description: 'Instant masala noodles snack',
      unit: '70 g',
      price: 14,
      soldCount: 110
    }),
    p('MAGGI_PACK4_KHARU', {
      shop: S_KHARU,
      name: 'Maggi Masala Family Pack of 4',
      category: 'Food',
      description: 'Instant noodles pack',
      unit: '280 g',
      price: 56,
      soldCount: 34
    }),
    p('YIPPEE_NOODLES_KIRANA', {
      shop: S_KIRANA,
      name: 'Sunfeast YiPPee Magic Masala Noodles',
      category: 'Food',
      description: 'Long non-sticky noodles',
      unit: '70 g',
      price: 14,
      soldCount: 25
    }),
    p('SUGAR_KIRANA', {
      shop: S_KIRANA,
      name: 'Madhur Pure Sugar',
      category: 'Grocery',
      description: 'Sulphur-free crystal sugar',
      unit: '1 kg',
      price: 49,
      soldCount: 44
    }),
    p('SALT_TATA_KIRANA', {
      shop: S_KIRANA,
      name: 'Tata Salt Iodized',
      category: 'Grocery',
      description: 'Vacuum evaporated namak',
      unit: '1 kg',
      price: 28,
      soldCount: 75
    }),
    p('HALDI_EVEREST_KIRANA', {
      shop: S_KIRANA,
      name: 'Everest Turmeric Haldi Powder',
      category: 'Grocery',
      description: 'Pure aromatic haldi spice',
      unit: '100 g',
      price: 36,
      soldCount: 23
    }),

    // --- BISCUITS, COOKIES, RUSK, CHIPS, NAMKEEN ---
    p('BISCUIT_PARLE_G_KIRANA', {
      shop: S_KIRANA,
      name: 'Parle-G Gold Biscuits',
      category: 'Grocery',
      description: 'Classic glucose tea biscuits',
      unit: '250 g',
      price: 25,
      soldCount: 90
    }),
    p('BISCUIT_PARLE_G_KHARU', {
      shop: S_KHARU,
      name: 'Parle-G Gold Biscuits',
      category: 'Snacks',
      description: 'Glucose biscuit pack',
      unit: '250 g',
      price: 25,
      soldCount: 30
    }),
    p('BISCUIT_BRITANNIA_MARIE_KIRANA', {
      shop: S_KIRANA,
      name: 'Britannia Vita Marie Gold Biscuits',
      category: 'Grocery',
      description: 'Light crispy tea biscuits',
      unit: '250 g',
      price: 40,
      soldCount: 55
    }),
    p('BISCUIT_GOOD_DAY_GIFT_PACK', {
      shop: S_KIRANA,
      name: 'Britannia Good Day Cashew Cookies Tin',
      category: 'Snacks',
      description: 'Assorted butter cookies tin',
      unit: '400 g',
      price: 120, // > 100! Must fail "under 100" and "under 50"
      soldCount: 20
    }),
    p('BISCUIT_SUGAR_FREE_MARIE', {
      shop: S_KIRANA,
      name: 'Diabex Sugar Free Digestive Biscuits',
      category: 'Grocery',
      description: 'No added sugar high fiber wheat biscuits',
      unit: '150 g',
      price: 48,
      soldCount: 16
    }),
    p('BISCUIT_UNRELATED_OREO_EXPENSIVE', {
      shop: S_KIRANA,
      name: 'Cadbury Oreo Family Cream Cookies',
      category: 'Snacks',
      description: 'Chocolate creme cookies',
      unit: '300 g',
      price: 85, // > 50, <= 100
      soldCount: 41
    }),
    p('RUSK_MILK_TOAST_KIRANA', {
      shop: S_KIRANA,
      name: 'Britannia Toastea Milk Rusk',
      category: 'Grocery',
      description: 'Crispy cardamom baked toast rusk for tea',
      unit: '200 g',
      price: 38,
      soldCount: 33
    }),
    p('CHIPS_BANANA_KIRANA', {
      shop: S_KIRANA,
      name: 'Assam Crispy Banana Chips Salted',
      category: 'Snacks',
      description: 'Thin salted banana wafers',
      unit: '150 g',
      price: 55,
      soldCount: 29
    }),
    p('CHIPS_LAYS_KIRANA', {
      shop: S_KIRANA,
      name: 'Lays Classic Salted Potato Wafers',
      category: 'Snacks',
      description: 'Crispy potato chips',
      unit: '50 g',
      price: 20,
      soldCount: 105
    }),
    p('CHIPS_KURKURE_KIRANA', {
      shop: S_KIRANA,
      name: 'Kurkure Masala Munch Snack',
      category: 'Snacks',
      description: 'Spicy crunchy corn puff',
      unit: '75 g',
      price: 20,
      soldCount: 92
    }),
    p('NAMKEEN_BHUJIA_KIRANA', {
      shop: S_KIRANA,
      name: 'Haldiram Aloo Bhujia Namkeen',
      category: 'Snacks',
      description: 'Savory crispy sev mixture',
      unit: '200 g',
      price: 52,
      soldCount: 47
    }),
    p('CAKE_FRUIT_BAR_BAKERY_CLOSED', {
      shop: S_BAKERY_CLOSED,
      name: 'Rich Butter Fruit Cake Bar',
      category: 'Bakery',
      description: 'Soft sliced cake',
      unit: '150 g',
      price: 65,
      soldCount: 18
    }),
    p('CAKE_DES_SPAM_TRAP', {
      shop: S_KIRANA,
      name: 'Royal Almond Pound Cake',
      category: 'Gift & Cake',
      description: 'Serve with evening tea or dessert', // Adversarial description keyword
      unit: '300 g',
      price: 160, // > 100
      soldCount: 12
    }),

    // --- BEVERAGES (Tea, Coffee, Cold Drinks, Juices) ---
    p('TEA_TATA_GOLD_KIRANA', {
      shop: S_KIRANA,
      name: 'Tata Tea Gold Black Tea',
      category: 'Grocery',
      description: 'Rich Assam chai leaves',
      unit: '500 g',
      price: 145,
      soldCount: 62
    }),
    p('TEA_TAJ_MAHAL_KIRANA', {
      shop: S_KIRANA,
      name: 'Brooke Bond Taj Mahal Tea',
      category: 'Beverages',
      description: 'Aromatic Assam tea powder',
      unit: '250 g',
      price: 135,
      soldCount: 38
    }),
    p('COFFEE_NESCAFE_KIRANA', {
      shop: S_KIRANA,
      name: 'Nescafe Classic Instant Coffee',
      category: 'Beverages',
      description: '100% pure instant coffee jar',
      unit: '90 g',
      price: 295,
      soldCount: 24
    }),
    p('DRINK_COCA_COLA_KIRANA', {
      shop: S_KIRANA,
      name: 'Coca Cola Soft Drink 750ml',
      category: 'Beverages',
      description: 'Sparkling chilled cola',
      unit: '750 ml',
      price: 45,
      soldCount: 78
    }),
    p('DRINK_SPRITE_KIRANA', {
      shop: S_KIRANA,
      name: 'Sprite Lemon Lime Cold Drink',
      category: 'Grocery',
      description: 'Refreshing lime soda',
      unit: '750 ml',
      price: 45,
      soldCount: 66
    }),
    p('DRINK_PEPSI_KIRANA', {
      shop: S_KIRANA,
      name: 'Pepsi Black Zero Sugar Cola',
      category: 'Beverages',
      description: 'Zero calorie cold drink',
      unit: '500 ml',
      price: 40,
      soldCount: 31
    }),
    p('DRINK_MAAZA_KIRANA', {
      shop: S_KIRANA,
      name: 'Maaza Mango Fruit Drink',
      category: 'Grocery',
      description: 'Sweet mango juice drink',
      unit: '600 ml',
      price: 42,
      soldCount: 54
    }),
    p('DRINK_TROPICANA_ORANGE', {
      shop: S_KIRANA,
      name: 'Tropicana 100% Orange Juice',
      category: 'Beverages',
      description: 'Natural fruit juice carton',
      unit: '1 L',
      price: 130,
      soldCount: 15
    }),

    // --- BEAUTY & PERSONAL CARE: SKIN CARE (across Pharmacy & Grocery & Beauty shops!) ---
    p('SKIN_NIVEA_SOFT_MOISTURIZER', {
      shop: S_PHARMA,
      name: 'Nivea Soft Light Moisturizer Cream',
      category: 'Pharmacy', // Broad legacy category
      description: 'Hydrating cream for dry skin and daily face care',
      unit: '200 ml',
      price: 265,
      soldCount: 44
    }),
    p('SKIN_NIVEA_FACE_WASH', {
      shop: S_KIRANA,
      name: 'Nivea Milk Delights Moisturizing Face Wash',
      category: 'Grocery', // Sold in Grocery store!
      description: 'Gentle daily facial cleanser',
      unit: '100 ml',
      price: 165, // Under 200!
      soldCount: 37
    }),
    p('SKIN_NIVEA_BODY_LOTION', {
      shop: S_PHARMA,
      name: 'Nivea Nourishing Body Milk Lotion',
      category: 'Beauty & Fashion',
      description: 'Deep moisture body lotion for very dry skin',
      unit: '400 ml',
      price: 340,
      soldCount: 29
    }),
    p('SKIN_HIMALAYA_FACE_WASH', {
      shop: S_PHARMA,
      name: 'Himalaya Purifying Neem Face Wash',
      category: 'Pharmacy',
      description: 'Soap-free herbal facial cleanser',
      unit: '150 ml',
      price: 155, // Under 200!
      soldCount: 58
    }),
    p('SKIN_MAMAEARTH_TEA_TREE_TRAP', {
      shop: S_PHARMA,
      name: 'Mamaearth Tea Tree Face Wash',
      category: 'Beauty & Fashion',
      description: 'Tea tree oil and neem face wash', // Adversarial trap for drinking "tea"!
      unit: '100 ml',
      price: 235, // > 200
      soldCount: 26
    }),
    p('SKIN_NEUTROGENA_SUNSCREEN', {
      shop: S_PHARMA,
      name: 'Neutrogena Ultra Sheer Sunscreen SPF 50',
      category: 'Pharmacy',
      description: 'Broad spectrum sunblock lotion',
      unit: '88 ml',
      price: 580,
      soldCount: 22
    }),
    p('SKIN_GARNIER_SERUM', {
      shop: S_PHARMA,
      name: 'Garnier Vitamin C Brightening Face Serum',
      category: 'Beauty & Fashion',
      description: 'Concentrated facial serum',
      unit: '30 ml',
      price: 499,
      soldCount: 18
    }),
    p('SKIN_VASELINE_DRY_SKIN', {
      shop: S_KIRANA,
      name: 'Vaseline Intensive Care Deep Moisture Lotion',
      category: 'Grocery',
      description: 'Healing body lotion for dry skin',
      unit: '200 ml',
      price: 195,
      soldCount: 32
    }),
    p('SKIN_BIOTIQUE_EXFOLIATING_SCRUB_TRAP', {
      shop: S_PHARMA,
      name: 'Biotique Bio Walnut Exfoliating Face Scrub',
      category: 'Beauty & Fashion',
      description: 'Coarse pore exfoliating scrub', // Should NOT be recommended for "dry skin"!
      unit: '100 g',
      price: 199,
      soldCount: 11
    }),
    p('SKIN_ACNE_GEL_TRAP', {
      shop: S_PHARMA,
      name: 'Clean & Clear Oil Control Acne Gel',
      category: 'Pharmacy',
      description: 'Drying salicylic spot gel for oily skin', // NOT for "dry skin"!
      unit: '50 g',
      price: 185,
      soldCount: 15
    }),
    p('SKIN_CHARCOAL_MASK', {
      shop: S_PHARMA,
      name: 'Pond\'s Pure Detox Clay Face Mask',
      category: 'Beauty & Fashion',
      description: 'Charcoal peel face pack mask',
      unit: '50 g',
      price: 190,
      soldCount: 9
    }),
    p('BABY_INFANT_LOTION_FAN_TRAP', {
      shop: S_PHARMA,
      name: 'Infant Baby Mild Lotion 200ml',
      category: 'Pharmacy',
      description: 'Gentle moisturizer for infants', // Adversarial substring trap for "fan"!
      unit: '200 ml',
      price: 210,
      soldCount: 60
    }),

    // --- BEAUTY & PERSONAL CARE: HAIR CARE & BATH/ORAL ---
    p('HAIR_SHAMPOO_HS', {
      shop: S_KIRANA,
      name: 'Head & Shoulders Cool Menthol Shampoo',
      category: 'Grocery',
      description: 'Anti-dandruff hair shampoo',
      unit: '340 ml',
      price: 320,
      soldCount: 41
    }),
    p('HAIR_CONDITIONER_DOVE', {
      shop: S_PHARMA,
      name: 'Dove Intense Repair Hair Conditioner',
      category: 'Beauty & Fashion',
      description: 'Nourishing hair conditioner',
      unit: '180 ml',
      price: 210,
      soldCount: 19
    }),
    p('HAIR_OIL_PARACHUTE_TRAP', {
      shop: S_KIRANA,
      name: 'Parachute Coconut Hair Oil',
      category: 'Grocery',
      description: 'Pure coconut hair oil for scalp nourishment', // Trap for "cooking oil"!
      unit: '200 ml',
      price: 92,
      soldCount: 73
    }),
    p('HAIR_OIL_DABUR_AMLA', {
      shop: S_KIRANA,
      name: 'Dabur Amla Hair Oil',
      category: 'Grocery',
      description: 'Strong hair growth oil',
      unit: '180 ml',
      price: 98,
      soldCount: 48
    }),
    p('BATH_DETTOL_SOAP', {
      shop: S_KIRANA,
      name: 'Dettol Original Germ Protection Bath Soap',
      category: 'Daily Essentials',
      description: 'Antibacterial bathing soap pack of 3',
      unit: '3x75g',
      price: 105,
      soldCount: 84
    }),
    p('ORAL_COLGATE_PASTE', {
      shop: S_KIRANA,
      name: 'Colgate Strong Teeth Toothpaste',
      category: 'Daily Essentials',
      description: 'Anticavity calcium boost toothpaste',
      unit: '200 g',
      price: 118,
      soldCount: 64
    }),

    // --- CHOCOLATES & SWEETS (Milk Trap & Dessert Occasion) ---
    p('CHOC_DAIRY_MILK_SILK_TRAP', {
      shop: S_KIRANA,
      name: 'Cadbury Dairy Milk Silk Chocolate',
      category: 'Snacks',
      description: 'Rich creamy milk chocolate bar', // Trap for plain "milk"!
      unit: '150 g',
      price: 175,
      soldCount: 88
    }),
    p('CHOC_KITKAT', {
      shop: S_KIRANA,
      name: 'Nestle KitKat Crispy Wafer Chocolate',
      category: 'Snacks',
      description: 'Sweet wafer chocolate bar',
      unit: '38 g',
      price: 25,
      soldCount: 76
    }),
    p('SWEET_GULAB_JAMUN_TIN', {
      shop: S_KIRANA,
      name: 'Haldiram Gulab Jamun Dessert Tin',
      category: 'Food',
      description: 'Traditional Indian sweet mithai',
      unit: '500 g',
      price: 145,
      soldCount: 22
    }),

    // --- HOUSEHOLD & CLEANING ---
    p('HOME_SURF_EXCEL_POPULAR_TRAP', {
      shop: S_KIRANA,
      name: 'Surf Excel Easy Wash Detergent',
      category: 'Daily Essentials',
      description: 'Washing powder detergent for clothes',
      unit: '1 kg',
      price: 140,
      soldCount: 999, // High popularity trap! Must NOT beat actual matches
      rating: 5.0
    }),
    p('HOME_VIM_DISHWASH', {
      shop: S_KIRANA,
      name: 'Vim Lemon Dishwash Gel',
      category: 'Daily Essentials',
      description: 'Grease cutting utensil cleaner',
      unit: '500 ml',
      price: 115,
      soldCount: 53
    }),
    p('HOME_HARPIC_CLEANER', {
      shop: S_KIRANA,
      name: 'Harpic Power Plus Toilet Cleaner',
      category: 'Daily Essentials',
      description: 'Disinfectant bathroom cleaner',
      unit: '500 ml',
      price: 99,
      soldCount: 47
    }),
    p('HOME_LIZOL_PHENYL', {
      shop: S_KIRANA,
      name: 'Lizol Disinfectant Floor Cleaner',
      category: 'Daily Essentials',
      description: 'Citrus surface phenyl cleaner',
      unit: '500 ml',
      price: 112,
      soldCount: 39
    }),
    p('HOME_GOODKNIGHT_REPELLENT', {
      shop: S_KIRANA,
      name: 'Good Knight Gold Flash Mosquito Repellent',
      category: 'Daily Essentials',
      description: 'Mosquito liquid refill',
      unit: '45 ml',
      price: 78,
      soldCount: 42
    }),

    // --- ELECTRONICS & APPLIANCES ---
    p('ELEC_USHA_CEILING_FAN', {
      shop: S_ELEC,
      name: 'Usha Mist Air Ceiling Fan',
      category: 'Electronics',
      description: 'High speed 1200mm copper motor fan',
      unit: '1 unit',
      price: 2150,
      soldCount: 16,
      defaultColorName: 'Pearl White',
      colorVariants: [
        {
          colorName: 'Smoked Brown',
          price: 2250,
          wholesalePrice: 1750,
          costPrice: 1750,
          stock: 6,
          variants: [
            { label: '1200 mm', price: 2250, wholesalePrice: 1750, stock: 6 }
          ]
        }
      ]
    }),
    p('ELEC_CROMPTON_TABLE_FAN', {
      shop: S_ELEC,
      name: 'Crompton High Breeze Table Fan',
      category: 'Electronics',
      description: 'Portable desk cooling pankha',
      unit: '1 unit',
      price: 1650,
      soldCount: 12
    }),
    p('ELEC_BAJAJ_PEDESTAL_FAN', {
      shop: S_ELEC,
      name: 'Bajaj Frore Pedestal Stand Fan',
      category: 'Electronics',
      description: 'Oscillating stand fan',
      unit: '1 unit',
      price: 2450,
      soldCount: 8
    }),
    p('ELEC_ORIENT_EXHAUST_FAN', {
      shop: S_ELEC,
      name: 'Orient Electric Exhaust Fans Pack',
      category: 'Electronics',
      description: 'Ventilation kitchen exhaust fan',
      unit: '1 unit',
      price: 1250,
      soldCount: 9
    }),
    p('ELEC_BAJAJ_AIR_COOLER', {
      shop: S_ELEC,
      name: 'Bajaj Desert Air Cooler 36L',
      category: 'Electronics',
      description: 'Summer room air cooler',
      unit: '1 unit',
      price: 6999,
      soldCount: 5
    }),
    p('ELEC_PHILIPS_LED_BULB', {
      shop: S_ELEC,
      name: 'Philips 9W LED Bulb Pack of 2',
      category: 'Electronics',
      description: 'Cool daylight B22 LED lamp',
      unit: '2 pcs',
      price: 199,
      soldCount: 35
    }),
    p('ELEC_BOAT_CHARGER', {
      shop: S_ELEC,
      name: 'boAt 20W Type-C Fast Charger Adapter',
      category: 'Electronics',
      description: 'USB-C mobile power adapter',
      unit: '1 unit',
      price: 499,
      soldCount: 21
    }),
    p('ELEC_PRESTIGE_KETTLE', {
      shop: S_ELEC,
      name: 'Prestige Electric Kettle 1.5L',
      category: 'Electronics',
      description: 'Stainless steel water kettle',
      unit: '1 unit',
      price: 799,
      soldCount: 14
    }),

    // --- FRUITS, VEGETABLES, MEAT & FISH ---
    p('VEG_TOMATO_PRODUCE', {
      shop: S_PRODUCE,
      name: 'Fresh Farm Tomatoes (Tamatar)',
      category: 'Vegetables',
      description: 'Juicy red local bilahi tomatoes',
      unit: '1 kg',
      price: 38,
      soldCount: 68
    }),
    p('VEG_POTATO_PRODUCE', {
      shop: S_PRODUCE,
      name: 'Fresh Farm Potatoes (Aloo)',
      category: 'Vegetables',
      description: 'Cleaned cooking potatoes',
      unit: '1 kg',
      price: 30,
      soldCount: 82
    }),
    p('VEG_ONION_PRODUCE', {
      shop: S_PRODUCE,
      name: 'Fresh Red Onions (Pyaz)',
      category: 'Vegetables',
      description: 'Crisp kitchen pyaz',
      unit: '1 kg',
      price: 42,
      soldCount: 74
    }),
    p('VEG_SPINACH_PRODUCE', {
      shop: S_PRODUCE,
      name: 'Fresh Palak Spinach Bunch',
      category: 'Vegetables',
      description: 'Leafy green vegetable',
      unit: '250 g',
      price: 25,
      soldCount: 24
    }),
    p('FRUIT_APPLE_PRODUCE', {
      shop: S_PRODUCE,
      name: 'Kashmiri Royal Delicious Apples',
      category: 'Fruits',
      description: 'Crisp sweet red apples',
      unit: '1 kg',
      price: 170,
      soldCount: 44
    }),
    p('FRUIT_BANANA_PRODUCE', {
      shop: S_PRODUCE,
      name: 'Fresh Ripe Malbhog Bananas',
      category: 'Fruits',
      description: 'Assam local kela bananas',
      unit: '1 dozen',
      price: 55,
      soldCount: 51
    }),
    p('FRUIT_MANGO_PRODUCE', {
      shop: S_PRODUCE,
      name: 'Alphonso Fresh Mangoes',
      category: 'Fruits',
      description: 'Sweet seasonal aam',
      unit: '1 kg',
      price: 210,
      soldCount: 19
    }),
    p('MEAT_CHICKEN_PRODUCE', {
      shop: S_PRODUCE,
      name: 'Fresh Broiler Chicken Curry Cut',
      category: 'Fish And Meat',
      description: 'Skinless cleaned poultry chicken',
      unit: '1 kg',
      price: 240,
      soldCount: 57
    }),
    p('FISH_ROHU_PRODUCE', {
      shop: S_PRODUCE,
      name: 'Fresh Local Rohu Fish Steaks',
      category: 'Fish And Meat',
      description: 'River maas rohu fish cut pieces',
      unit: '500 g',
      price: 180,
      soldCount: 31
    }),

    // --- PHARMACY & HYGIENE ---
    p('PHARMA_PARACETAMOL', {
      shop: S_PHARMA,
      name: 'Dolo 650 Paracetamol Tablets',
      category: 'Pharmacy',
      description: 'Fever and mild pain relief strip of 15 tablets',
      unit: '1 strip',
      price: 34,
      soldCount: 95
    }),
    p('PHARMA_DETTOL_LIQUID', {
      shop: S_PHARMA,
      name: 'Dettol Antiseptic Disinfectant Liquid',
      category: 'Pharmacy',
      description: 'First aid antiseptic liquid',
      unit: '250 ml',
      price: 138,
      soldCount: 52
    }),
    p('PHARMA_ELECTRAL_ORS', {
      shop: S_PHARMA,
      name: 'Electral ORS Hydration Powder',
      category: 'Pharmacy',
      description: 'Oral rehydration salts sachet',
      unit: '21.8 g',
      price: 22,
      soldCount: 41
    }),
    p('PHARMA_PAMPERS_DIAPER', {
      shop: S_PHARMA,
      name: 'Pampers Active Baby Pants Diapers L',
      category: 'Pharmacy',
      description: 'Soft absorbent baby diapers',
      unit: '34 pcs',
      price: 499,
      soldCount: 28
    }),

    // --- INELIGIBLE / EDGE / INTERNAL / ADVERSARIAL FIXTURES ---
    p('OUT_OF_STOCK_MILK', {
      shop: S_KIRANA,
      name: 'Amul Full Cream Milk Out of Stock',
      category: 'Dairy',
      description: 'Milk pack currently empty',
      unit: '1 L',
      price: 68,
      stock: 0, // Must NEVER return!
      isAvailable: true
    }),
    p('UNAVAILABLE_BISCUIT', {
      shop: S_KIRANA,
      name: 'Britannia Bourbon Biscuit Disabled',
      category: 'Snacks',
      description: 'Chocolate cream biscuit',
      unit: '150 g',
      price: 35,
      stock: 50,
      isAvailable: false // Must NEVER return!
    }),
    p('INACTIVE_SHOP_PRODUCT', {
      shop: S_INACTIVE,
      name: 'Amul Taaza Milk Inactive Shop',
      category: 'Dairy',
      description: 'From deactivated shop',
      unit: '500 ml',
      price: 28,
      stock: 20,
      isAvailable: true // Must NEVER return!
    }),
    p('INACTIVE_TOWN_PRODUCT', {
      shop: S_GHOST,
      name: 'Amul Taaza Milk Inactive Town',
      category: 'Dairy',
      description: 'From deactivated town',
      unit: '500 ml',
      price: 28,
      stock: 20,
      isAvailable: true // Must NEVER return!
    }),
    p('SLIP_PLACEHOLDER', {
      shop: S_KIRANA,
      name: 'Shopping Slip Order',
      category: 'Grocery',
      description: 'Handwritten slip order',
      unit: '1 slip',
      price: 150,
      stock: 999,
      isAvailable: true // Internal slip placeholder! Known defect if returned publicly!
    }),
    p('LEGIT_ORDER_NAMED_PRODUCT', {
      shop: S_KIRANA,
      name: 'Custom Gift Order Chocolate Box',
      category: 'Gift & Cake',
      description: 'Legitimate boxed gift chocolate assortment for festivals',
      unit: '1 box',
      price: 299,
      stock: 15,
      isAvailable: true
    }),

    // --- EXTRA CATALOG DEPTH TO REACH > 105 REALISTIC SKUs ---
    p('EXTRA_BESAN_KIRANA', { shop: S_KIRANA, name: 'Fortune Chakki Besan Gram Flour', category: 'Grocery', description: 'Fine chana besan flour', unit: '500 g', price: 62 }),
    p('EXTRA_SOOJI_KIRANA', { shop: S_KIRANA, name: 'Rajdhani Fine Sooji Rava', category: 'Grocery', description: 'Semolina for halwa and upma', unit: '500 g', price: 40 }),
    p('EXTRA_POHA_KIRANA', { shop: S_KIRANA, name: 'Classic Flattened Rice Poha', category: 'Grocery', description: 'Light chira poha for breakfast', unit: '500 g', price: 45 }),
    p('EXTRA_HONEY_KIRANA', { shop: S_KIRANA, name: 'Dabur Pure Natural Honey', category: 'Grocery', description: 'Golden honey jar', unit: '250 g', price: 118 }),
    p('EXTRA_PEANUT_BUTTER', { shop: S_KIRANA, name: 'Pintola Creamy Peanut Butter', category: 'Grocery', description: 'High protein breakfast spread', unit: '350 g', price: 165 }),
    p('EXTRA_KETCHUP_KISSAN', { shop: S_KIRANA, name: 'Kissan Fresh Tomato Ketchup', category: 'Grocery', description: 'Rich tangy tomato sauce', unit: '500 g', price: 95 }),
    p('EXTRA_GARAM_MASALA', { shop: S_KIRANA, name: 'MDH Garam Masala Spice Mix', category: 'Grocery', description: 'Traditional aromatic spice blend', unit: '100 g', price: 82 }),
    p('EXTRA_CUMIN_JEERA', { shop: S_KIRANA, name: 'Whole Cumin Seeds Jeera', category: 'Grocery', description: 'Whole kitchen cumin spice', unit: '100 g', price: 68 }),
    p('EXTRA_CHOCOLATE_PERK', { shop: S_KIRANA, name: 'Cadbury Perk Glucose Wafer', category: 'Snacks', description: 'Crunchy chocolate coated wafer', unit: '28 g', price: 10 }),
    p('EXTRA_CHOCOLATE_MUNCH', { shop: S_KIRANA, name: 'Nestle Munch Maha Chocolate', category: 'Snacks', description: 'Crispy wafer bar', unit: '32 g', price: 20 }),
    p('EXTRA_PRINGLES', { shop: S_KIRANA, name: 'Pringles Original Potato Crisps', category: 'Snacks', description: 'Salted stackable potato chips', unit: '107 g', price: 110 }),
    p('EXTRA_MAKHANA', { shop: S_KIRANA, name: 'Roasted Himalayan Salt Makhana', category: 'Snacks', description: 'Crunchy foxnut tea-time snack', unit: '70 g', price: 95 }),
    p('EXTRA_FROOTI', { shop: S_KIRANA, name: 'Frooti Mango Sip Pack', category: 'Beverages', description: 'Juicy mango tetra drink', unit: '200 ml', price: 20 }),
    p('EXTRA_LIMCA', { shop: S_KIRANA, name: 'Limca Lime n Lemoni Bottle', category: 'Beverages', description: 'Fizzy lime cold drink', unit: '750 ml', price: 45 }),
    p('EXTRA_BRU_COFFEE', { shop: S_KIRANA, name: 'Bru Instant Coffee Pouch', category: 'Beverages', description: 'Roast & ground instant coffee', unit: '50 g', price: 115 }),
    p('EXTRA_NIVEA_MEN_FACEWASH', { shop: S_PHARMA, name: 'Nivea Men Oil Control Face Wash', category: 'Beauty & Fashion', description: 'Deep clean cooling face wash', unit: '100 ml', price: 195 }),
    p('EXTRA_CETAPHIL_CLEANSER', { shop: S_PHARMA, name: 'Cetaphil Gentle Skin Cleanser', category: 'Pharmacy', description: 'Hydrating mild cleanser for dry sensitive skin', unit: '125 ml', price: 335 }),
    p('EXTRA_PONDS_LIGHT_GEL', { shop: S_PHARMA, name: 'Pond\'s Super Light Gel Moisturizer', category: 'Beauty & Fashion', description: 'Hyaluronic hydrating face gel', unit: '100 g', price: 299 }),
    p('EXTRA_DOVE_BODY_WASH', { shop: S_PHARMA, name: 'Dove Deeply Nourishing Body Wash', category: 'Beauty & Fashion', description: 'Mild moisturizing shower gel', unit: '250 ml', price: 215 }),
    p('EXTRA_SUNSILK_SHAMPOO', { shop: S_KIRANA, name: 'Sunsilk Black Shine Hair Shampoo', category: 'Grocery', description: 'Amla pearl protein shampoo', unit: '180 ml', price: 160 }),
    p('EXTRA_VIM_BAR', { shop: S_KIRANA, name: 'Vim Dishwash Tub Pack', category: 'Daily Essentials', description: 'Lemon power utensil soap', unit: '300 g', price: 30 }),
    p('EXTRA_SAVLON_SANITIZER', { shop: S_PHARMA, name: 'Savlon Hexa Hand Sanitizer Gel', category: 'Pharmacy', description: 'Alcohol germ kill gel', unit: '200 ml', price: 99 }),
    p('EXTRA_BANDAGE', { shop: S_PHARMA, name: 'Hansaplast Cotton Washproof Bandage Pack', category: 'Pharmacy', description: 'First aid adhesive strips', unit: '20 pcs', price: 45 }),
    p('EXTRA_GARLIC_PRODUCE', { shop: S_PRODUCE, name: 'Fresh Local Garlic (Lahsun)', category: 'Vegetables', description: 'Aromatic whole garlic pods', unit: '250 g', price: 55 }),
    p('EXTRA_GINGER_PRODUCE', { shop: S_PRODUCE, name: 'Fresh Organic Ginger (Adrak)', category: 'Vegetables', description: 'Fresh spicy adrak', unit: '250 g', price: 40 }),
    p('EXTRA_ORANGE_PRODUCE', { shop: S_PRODUCE, name: 'Nagpur Sweet Oranges (Santra)', category: 'Fruits', description: 'Juicy vitamin C citrus oranges', unit: '1 kg', price: 90 }),
    p('EXTRA_COCONUT_PRODUCE', { shop: S_PRODUCE, name: 'Fresh Tender Coconut (Nariyal)', category: 'Fruits', description: 'Natural hydrating coconut water', unit: '1 pc', price: 55 }),
    p('EXTRA_CABLE_USB', { shop: S_ELEC, name: 'boAt Braided Type-C USB Cable', category: 'Electronics', description: 'Fast charging data cable', unit: '1.5 m', price: 249 }),
    p('EXTRA_IRON_BAJAJ', { shop: S_ELEC, name: 'Bajaj Majesty Dry Electric Iron', category: 'Electronics', description: '1000W non-stick clothes press iron', unit: '1 unit', price: 799 }),
    p('EXTRA_KHARU_CHIPS', { shop: S_KHARU, name: 'Lays India Magic Masala Chips', category: 'Snacks', description: 'Spicy masala potato chips', unit: '50 g', price: 20 }),
    p('EXTRA_KHARU_TEA', { shop: S_KHARU, name: 'Assam Orthodox Loose Leaf Tea', category: 'Beverages', description: 'Fresh local Assam chai', unit: '250 g', price: 110 }),
    p('EXTRA_KHARU_PANEER', { shop: S_KHARU, name: 'Mother Dairy Fresh Paneer', category: 'Dairy', description: 'Soft cottage cheese block', unit: '200 g', price: 88 }),
    p('EXTRA_KHARU_FAN', { shop: S_KHARU, name: 'Usha Striker Table Fan', category: 'Electronics', description: 'Portable cooling table fan', unit: '1 unit', price: 1850 }),
    p('EXTRA_MUTTON_PRODUCE', { shop: S_PRODUCE, name: 'Fresh Goat Mutton Curry Cut', category: 'Fish And Meat', description: 'Tender fresh local mutton', unit: '500 g', price: 420 }),
    p('EXTRA_CARROT_PRODUCE', { shop: S_PRODUCE, name: 'Fresh Red Carrots (Gajar)', category: 'Vegetables', description: 'Sweet crunchy farm carrots', unit: '500 g', price: 32 }),
    p('EXTRA_EXTENSION_BOARD', { shop: S_ELEC, name: 'GM 4-Socket Spike Guard Extension Board', category: 'Electronics', description: 'Surge protector power socket strip', unit: '1 unit', price: 449 }),

    // --- PHASE 2A.2A PROVENANCE & SAFETY TEST FIXTURES (indices 144-146; preserves 1..143 IDs) ---
    p('SLIP_INTERNAL_MARKED', {
      shop: S_KIRANA,
      name: 'Slip Internal Placeholder Record',
      category: 'Grocery',
      description: 'Marked internal via catalogSource=shopping_slip_internal',
      unit: '1 slip',
      price: 210,
      stock: 999,
      isAvailable: true,
      catalogSource: 'shopping_slip_internal'
    }),
    p('GENUINE_SLIP_NAMED_MERCHANT', {
      shop: S_ELEC,
      name: 'Shopping Slip Order',
      category: 'Others',
      description: 'Genuine merchant printed bill pad book',
      unit: '1 book',
      price: 120,
      stock: 15,
      isAvailable: true,
      catalogSource: 'merchant_catalog'
    }),
    p('ORDINARY_LEGACY_NO_PROVENANCE', {
      shop: S_KIRANA,
      name: 'Heritage Mustard Oil Legacy SKU',
      category: 'Grocery',
      description: 'Legacy product created before catalogSource field existed',
      unit: '1 L',
      price: 175,
      stock: 12,
      isAvailable: true
    })
  ];

  if (validateSchemas) {
    for (const t of towns) {
      const err = new BaseTownModel(t).validateSync();
      if (err) throw new Error(`Town fixture invalid (${t.name}): ${err.message}`);
    }
    for (const s of shops) {
      const err = new BaseShopModel(s).validateSync();
      if (err) throw new Error(`Shop fixture invalid (${s.name}): ${err.message}`);
    }
    for (const prod of products) {
      const err = new BaseProductModel(prod).validateSync();
      if (err) throw new Error(`Product fixture invalid (${prod.name}): ${err.message}`);
    }
  }

  return { towns, shops, users, products, reviews: [] };
}

/**
 * Generates an expanded stress catalog with >250 eligible products in Mangaldai
 * (preserving all base fixtures plus numbered Grocery items, plus a target item at index >255)
 * to evaluate bounded candidate/fuzzy limits like Mongo limit(250).
 */
function buildStressCatalog(extraCount = 265) {
  const base = buildSyntheticCatalog({ validateSchemas: false });
  const extraProducts = [];
  for (let n = 1; n <= extraCount; n++) {
    const _id = makeObjectId('67550000000000000000', n);
    const isTargetTail = n === extraCount;
    extraProducts.push({
      _id,
      shop: SHOP_IDS.KIRANA_MANGALDAI,
      town: TOWN_IDS.MANGALDAI,
      name: isTargetTail ? 'Nivea Tail-End Soft Cream Stress SKU' : `Generic Pantry Essential Item #${n}`,
      category: 'Grocery',
      description: isTargetTail ? 'Moisturizing skin cream beyond 250th document' : `Everyday grocery item batch ${n}`,
      unit: '1 unit',
      retailPrice: 40 + (n % 50),
      wholesalePrice: 30,
      price: 40 + (n % 50),
      costPrice: 30,
      stock: 15,
      image: `https://cdn.example.invalid/stress/${n}.jpg`,
      images: [`https://cdn.example.invalid/stress/${n}.jpg`],
      variants: [],
      defaultColorName: '',
      colorVariants: [],
      isAvailable: true,
      rating: 4.5,
      ratingCount: 1,
      soldCount: 1,
      createdAt: FIXED_DATE,
      updatedAt: FIXED_DATE
    });
  }
  return {
    ...base,
    // Place extraProducts BEFORE the key tail targets so natural order puts tail SKU past 250
    products: [...extraProducts, ...base.products],
    stressTailTargetId: makeObjectId('67550000000000000000', extraCount).toString()
  };
}

module.exports = {
  TOWN_IDS,
  SHOP_IDS,
  USER_IDS,
  PRODUCT_IDS,
  CUSTOMER_COORDS,
  buildSyntheticCatalog,
  buildStressCatalog
};
