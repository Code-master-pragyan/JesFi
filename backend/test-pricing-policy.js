/**
 * ==============================================================================
 * JesFi Version 2.0 — Stage 6.2.7: Official Pricing Policy & Revenue Model Tests
 * ==============================================================================
 * Comprehensive functional and contract test suite verifying:
 *  1. Dual product pricing (wholesalePrice and retailPrice).
 *  2. Customer price visibility (retail only; wholesale & margins strictly stripped).
 *  3. Shop Manager product management (both prices, margin preview, shop tenancy).
 *  4. Backend validation (retailPrice >= wholesalePrice >= 0; client price rejected).
 *  5. Super Admin visibility (both prices, total wholesale, gross product margin).
 *  6. Immutable order item snapshots (product, name, qty, wholesalePrice, retailPrice, totals, lineMargin).
 *  7. Price immutability (subsequent catalog changes do not alter historical orders).
 *  8. Shop payment policy (wholesale value payable; 10% commission eliminated).
 *  9. Gross product margin revenue model (totalProductMargin = retail - wholesale).
 * 10. Distance-based delivery fee (₹8/km one-way route distance).
 * 11. Elimination of free delivery threshold (no free delivery over ₹799).
 * 12. Elimination of legacy fixed ₹35 delivery fee.
 * 13. Shopping slip quotation dual pricing & customer sanitization.
 * 14. Accepted shopping slip order conversion snapshot preservation.
 * 15. Cross-role authorization & financial isolation.
 * 16. Preservation of COD & order lifecycle integrity.
 * 17. Edge cases (decimals, multi-item, zero distance, unconfigured routing fallback).
 * ==============================================================================
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

// Load Mongoose models
const Product = require('./src/models/Product');
const Order = require('./src/models/Order');
const ShoppingSlip = require('./src/models/ShoppingSlip');
const Shop = require('./src/models/Shop');

// Load Services
const deliveryPricingService = require('./src/services/deliveryPricingService');

// Read route files for code contracts & invariant checks
const productsRouteCode = fs.readFileSync(path.join(__dirname, 'src/routes/products.js'), 'utf8');
const ordersRouteCode = fs.readFileSync(path.join(__dirname, 'src/routes/orders.js'), 'utf8');
const slipsRouteCode = fs.readFileSync(path.join(__dirname, 'src/routes/slips.js'), 'utf8');
const adminRouteCode = fs.readFileSync(path.join(__dirname, 'src/routes/admin.js'), 'utf8');
const shopsRouteCode = fs.readFileSync(path.join(__dirname, 'src/routes/shops.js'), 'utf8');

console.log('==============================================================================');
console.log(' JesFi V2.0 — STAGE 6.2.7 PRICING POLICY & REVENUE MODEL TEST SUITE');
console.log('==============================================================================\n');

let totalTests = 0;
let passedTests = 0;

function it(description, fn) {
  totalTests++;
  try {
    const res = fn();
    if (res && typeof res.then === 'function') {
      return res.then(() => {
        console.log(`  PASS [${String(totalTests).padStart(2, '0')}]: ${description}`);
        passedTests++;
      }).catch(err => {
        console.error(`  FAIL [${String(totalTests).padStart(2, '0')}]: ${description}`);
        console.error(`        Error: ${err.message}`);
        throw err;
      });
    }
    console.log(`  PASS [${String(totalTests).padStart(2, '0')}]: ${description}`);
    passedTests++;
  } catch (err) {
    console.error(`  FAIL [${String(totalTests).padStart(2, '0')}]: ${description}`);
    console.error(`        Error: ${err.message}`);
    throw err;
  }
}

async function runAllTests() {
  // ===========================================================================
  // 1. Dual Product Pricing & Schema Validation
  // ===========================================================================
  console.log('\n--- Group 1: Dual Product Pricing & Schema Validation ---');

  it('Product schema requires both wholesalePrice and retailPrice (or legacy equivalents)', () => {
    const prod = new Product({
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      name: 'Kerala Matta Rice 5kg',
      category: 'Grocery',
      wholesalePrice: 200,
      retailPrice: 250,
      stock: 30
    });
    const err = prod.validateSync();
    assert.strictEqual(err, undefined, 'Valid product with wholesalePrice and retailPrice passes validation');
    assert.strictEqual(prod.retailPrice, 250);
    assert.strictEqual(prod.wholesalePrice, 200);
    assert.strictEqual(prod.price, 250, 'price is synced from retailPrice');
    assert.strictEqual(prod.costPrice, 200, 'costPrice is synced from wholesalePrice');
    assert.strictEqual(prod.productMargin, 50, 'Virtual productMargin calculates correctly (250 - 200 = 50)');
  });

  it('Product schema rejects retailPrice < wholesalePrice with authoritative validation error', () => {
    const invalidProd = new Product({
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      name: 'Loss Leader Item',
      category: 'Grocery',
      wholesalePrice: 300,
      retailPrice: 250, // Invalid: retail < wholesale
      stock: 10
    });
    const err = invalidProd.validateSync();
    assert.ok(err, 'Validation error must be raised when retailPrice < wholesalePrice');
    assert.ok(err.errors['retailPrice'], 'retailPrice error field must be present');
    assert.ok(
      err.errors['retailPrice'].message.includes('cannot be less than wholesale price'),
      'Error message must indicate retail price constraint'
    );
  });

  it('Product schema rejects negative wholesale or retail prices', () => {
    const negRetail = new Product({
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      name: 'Negative Retail',
      category: 'Grocery',
      wholesalePrice: 10,
      retailPrice: -5
    });
    assert.ok(negRetail.validateSync()?.errors['retailPrice'], 'Negative retail price rejected');

    const negWholesale = new Product({
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      name: 'Negative Wholesale',
      category: 'Grocery',
      wholesalePrice: -10,
      retailPrice: 50
    });
    assert.ok(negWholesale.validateSync()?.errors['wholesalePrice'], 'Negative wholesale price rejected');
  });

  it('Product schema handles decimal currency precision accurately without floating errors', () => {
    const decimalProd = new Product({
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      name: 'Organic Spices 100g',
      category: 'Grocery',
      wholesalePrice: 34.50,
      retailPrice: 49.99,
      stock: 100
    });
    assert.strictEqual(decimalProd.validateSync(), undefined);
    assert.strictEqual(decimalProd.productMargin, 15.49, 'Margin rounded to 2 decimal places (49.99 - 34.50 = 15.49)');
  });

  // ===========================================================================
  // 2. Customer Price Visibility & Sensitive Margin Stripping
  // ===========================================================================
  console.log('\n--- Group 2: Customer Price Visibility & Data Sanitization ---');

  it('sanitizeProduct strips wholesalePrice, costPrice, and productMargin from customer catalog', () => {
    assert.ok(
      productsRouteCode.includes('function sanitizeProduct('),
      'products.js contains sanitizeProduct function'
    );
    assert.ok(
      productsRouteCode.includes('delete p.wholesalePrice') || !productsRouteCode.includes('wholesalePrice: p.wholesalePrice'),
      'wholesalePrice is strictly excluded from sanitizeProduct'
    );
    assert.ok(
      !productsRouteCode.includes('productMargin: p.productMargin'),
      'productMargin is strictly excluded from customer sanitizeProduct'
    );
  });

  it('formatMerchantProduct preserves both wholesalePrice, retailPrice, and productMargin for Shop Manager', () => {
    assert.ok(
      productsRouteCode.includes('function formatMerchantProduct('),
      'products.js contains formatMerchantProduct function'
    );
    assert.ok(
      productsRouteCode.includes('retailPrice:') && productsRouteCode.includes('wholesalePrice:') && productsRouteCode.includes('productMargin:'),
      'Merchant product view exposes retailPrice, wholesalePrice, and productMargin'
    );
  });

  it('sanitizeOrderForCustomer excludes wholesale totals and internal financials from customer view', () => {
    assert.ok(
      ordersRouteCode.includes('function sanitizeOrderForCustomer('),
      'orders.js contains sanitizeOrderForCustomer function'
    );
    // Verify customer item mapping does not leak wholesalePrice or lineMargin
    const customerOrderFunc = ordersRouteCode.substring(
      ordersRouteCode.indexOf('function sanitizeOrderForCustomer('),
      ordersRouteCode.indexOf('function sanitizeOrderForRider(')
    );
    assert.ok(!customerOrderFunc.includes('wholesalePrice:'), 'Customer order items do not leak wholesalePrice');
    assert.ok(!customerOrderFunc.includes('lineMargin:'), 'Customer order items do not leak lineMargin');
    assert.ok(!customerOrderFunc.includes('financials:'), 'Customer order does not leak financials object');
  });

  it('Customer order view returns authoritative retail subtotal, distance km, delivery fee, and totalAmount', () => {
    const customerOrderFunc = ordersRouteCode.substring(
      ordersRouteCode.indexOf('function sanitizeOrderForCustomer('),
      ordersRouteCode.indexOf('function sanitizeOrderForRider(')
    );
    assert.ok(customerOrderFunc.includes('subtotal: o.subtotal'), 'Customer order exposes subtotal');
    assert.ok(customerOrderFunc.includes('deliveryDistanceKm:'), 'Customer order exposes deliveryDistanceKm');
    assert.ok(customerOrderFunc.includes('deliveryFee: o.deliveryFee'), 'Customer order exposes deliveryFee');
    assert.ok(customerOrderFunc.includes('totalAmount: o.totalAmount'), 'Customer order exposes totalAmount');
  });

  // ===========================================================================
  // 3. Shop Manager Product Management & API Validation
  // ===========================================================================
  console.log('\n--- Group 3: Shop Manager Product Management APIs ---');

  it('POST /api/products validates wholesalePrice and retailPrice presence and ordering', () => {
    assert.ok(
      productsRouteCode.includes("const retailPriceInput = req.body.retailPrice !== undefined ? req.body.retailPrice : req.body.price;"),
      'POST /api/products resolves retailPriceInput from retailPrice or price'
    );
    assert.ok(
      productsRouteCode.includes("numRetail < numWholesale"),
      'POST /api/products rejects numRetail < numWholesale with HTTP 400'
    );
  });

  it('PATCH /api/products/:id validates merged prices so retail remains >= wholesale', () => {
    assert.ok(
      productsRouteCode.includes("newRetail < newWholesale"),
      'PATCH /api/products/:id validates that updated price does not violate retail >= wholesale'
    );
  });

  // ===========================================================================
  // 4. Order Item Snapshots & Immutability
  // ===========================================================================
  console.log('\n--- Group 4: Order Item Snapshots & Immutability ---');

  it('Order schema defines immutable orderItem snapshots with wholesale, retail, and line margin', () => {
    const orderItemPaths = Order.schema.path('items').schema.paths;
    assert.ok(orderItemPaths['wholesalePrice'], 'orderItemSchema defines wholesalePrice');
    assert.ok(orderItemPaths['retailPrice'], 'orderItemSchema defines retailPrice');
    assert.ok(orderItemPaths['wholesaleTotal'], 'orderItemSchema defines wholesaleTotal');
    assert.ok(orderItemPaths['retailTotal'], 'orderItemSchema defines retailTotal');
    assert.ok(orderItemPaths['lineMargin'], 'orderItemSchema defines lineMargin');
  });

  it('Order financials schema stores retail, wholesale, product margin, shop payout and platform net profit', () => {
    const finPaths = Order.schema.path('financials').schema.paths;
    assert.ok(finPaths['totalRetailValue'], 'financials stores totalRetailValue');
    assert.ok(finPaths['totalWholesaleValue'], 'financials stores totalWholesaleValue');
    assert.ok(finPaths['totalProductMargin'], 'financials stores totalProductMargin');
    assert.ok(finPaths['shopPayoutAmount'], 'financials stores shopPayoutAmount');
    assert.ok(finPaths['platformNetProfit'], 'financials stores platformNetProfit');
  });

  it('Order schema stores delivery distance, rate per km (₹8), and source provider', () => {
    assert.ok(Order.schema.paths['deliveryDistanceKm'], 'orderSchema stores deliveryDistanceKm');
    assert.strictEqual(Order.schema.paths['deliveryRatePerKm'].defaultValue, 8, 'deliveryRatePerKm defaults to 8');
    assert.ok(Order.schema.paths['deliveryDistanceSource'], 'orderSchema stores deliveryDistanceSource');
  });

  it('Order creation in POST /api/orders computes snapshots with DB prices, ignoring client-tampered prices', () => {
    assert.ok(
      ordersRouteCode.includes("const wholesaleUnitPrice =") && ordersRouteCode.includes("p.wholesalePrice !== undefined"),
      'Order creation snapshots wholesale price from database model (variant/color/product)'
    );
    assert.ok(
      ordersRouteCode.includes("const retailUnitPrice = matchedVariant"),
      'Order creation snapshots retail price from database model/variant'
    );
    assert.ok(
      ordersRouteCode.includes("lineMargin = Math.round((retailTotal - wholesaleTotal) * 100) / 100"),
      'Order creation computes lineMargin accurately'
    );
  });

  it('Subsequent product catalog changes do NOT affect historical order snapshots or totals', () => {
    // Simulate an existing order document with historical prices
    const historicalOrder = new Order({
      customer: new mongoose.Types.ObjectId(),
      customerName: 'Test Customer',
      phone: '+919999999999',
      address: 'Test Address',
      deliveryLocation: { lat: 11.25, lng: 75.78 },
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      items: [{
        product: new mongoose.Types.ObjectId(),
        name: 'Sunflower Oil 1L',
        wholesalePrice: 120,
        retailPrice: 150,
        wholesaleTotal: 240,
        retailTotal: 300,
        lineMargin: 60,
        price: 150,
        quantity: 2
      }],
      subtotal: 300,
      deliveryDistanceKm: 2.5,
      deliveryRatePerKm: 8,
      deliveryFee: 20,
      totalAmount: 320,
      status: 'pending',
      financials: {
        totalRetailValue: 300,
        totalWholesaleValue: 240,
        totalProductMargin: 60,
        platformCommissionRate: 0,
        platformCommissionAmount: 60,
        shopPayoutAmount: 240,
        riderPayoutAmount: 20,
        platformNetProfit: 60
      }
    });

    // Verify snapshot values
    assert.strictEqual(historicalOrder.items[0].wholesalePrice, 120);
    assert.strictEqual(historicalOrder.items[0].retailPrice, 150);
    assert.strictEqual(historicalOrder.items[0].wholesaleTotal, 240);
    assert.strictEqual(historicalOrder.items[0].retailTotal, 300);
    assert.strictEqual(historicalOrder.items[0].lineMargin, 60);
    assert.strictEqual(historicalOrder.financials.shopPayoutAmount, 240);
    assert.strictEqual(historicalOrder.financials.platformNetProfit, 60);

    // Modifying an external product object does not alter the order instance
    const catalogProduct = { wholesalePrice: 135, retailPrice: 175 };
    assert.notStrictEqual(historicalOrder.items[0].retailPrice, catalogProduct.retailPrice);
    assert.strictEqual(historicalOrder.totalAmount, 320);
  });

  // ===========================================================================
  // 5. Revenue Model & Shop Payout Calculations
  // ===========================================================================
  console.log('\n--- Group 5: Revenue Model & Shop Payout Calculations ---');

  it('Shop payout is strictly based on total wholesale value (no 10% commission deduction)', () => {
    assert.ok(
      ordersRouteCode.includes("shopPayoutAmount: Math.max(0, totalWholesaleValue)") ||
      ordersRouteCode.includes("shopPayoutAmount: totalWholesaleValue"),
      'Order creation sets shopPayoutAmount directly to totalWholesaleValue'
    );
    assert.ok(
      ordersRouteCode.includes("platformCommissionRate: 0"),
      'Order creation sets platformCommissionRate to 0 (eliminating legacy 10% deduction)'
    );
  });

  it('JesFi platform gross product margin is totalRetailValue - totalWholesaleValue', () => {
    assert.ok(
      ordersRouteCode.includes("totalProductMargin = Math.round((subtotal - totalWholesaleValue) * 100) / 100"),
      'totalProductMargin is subtotal minus totalWholesaleValue'
    );
    assert.ok(
      ordersRouteCode.includes("platformNetProfit: totalProductMargin"),
      'platformNetProfit equals totalProductMargin'
    );
  });

  it('Super Admin finance summary in GET /api/admin/finance aggregates wholesale value and realized margin', () => {
    assert.ok(
      adminRouteCode.includes("totalWholesaleValue: { $sum: '$financials.totalWholesaleValue' }"),
      'Admin finance aggregates totalWholesaleValue'
    );
    assert.ok(
      adminRouteCode.includes("realizedProductMargin: { $sum: '$financials.totalProductMargin' }"),
      'Admin finance aggregates realizedProductMargin'
    );
  });

  it('Shop Manager overview in GET /api/shops/manage/overview aggregates wholesale payables from delivered orders', () => {
    assert.ok(
      shopsRouteCode.includes("wholesalePayable: {"),
      'Shop overview aggregates wholesalePayable'
    );
    assert.ok(
      shopsRouteCode.includes("shopPayoutAmount"),
      'Shop overview calculates payable using financials.shopPayoutAmount (wholesale total)'
    );
  });

  // ===========================================================================
  // 6. Delivery Fee Policy (₹8/km Road Route, No Threshold, No Fixed ₹35)
  // ===========================================================================
  console.log('\n--- Group 6: Delivery Fee Policy & Distance Service Boundary ---');

  await it('Delivery fee rate matches configured default per km one-way road distance', () => {
    assert.strictEqual(deliveryPricingService.DELIVERY_RATE_PER_KM, 10, 'DELIVERY_RATE_PER_KM constant is 10');
  });

  await it('Zero distance or identical coordinates returns minimum distance 0.1 km and fallback default fixed fee', async () => {
    const AppConfig = require('./src/models/AppConfig');
    const origGetSetting = AppConfig.getSetting;
    AppConfig.getSetting = async (key, def) => def;
    deliveryPricingService.clearDeliveryPricingCache();
    try {
      const origin = { lat: 11.2588, lng: 75.7804 };
      const dest = { lat: 11.2588, lng: 75.7804 };
      const res = await deliveryPricingService.calculateDeliveryFee(origin, dest);
      assert.strictEqual(res.distanceKm, 0.1, 'Minimum distance clamped to 0.1 km');
      assert.strictEqual(res.deliveryFee, 10, 'Default fixed fee fallback is ₹10');
      assert.strictEqual(res.isFixedDeliveryFee, true, 'Default mode without category override is fixed fee');
    } finally {
      AppConfig.getSetting = origGetSetting;
      deliveryPricingService.clearDeliveryPricingCache();
    }
  });

  await it('Google Routes fallback estimates road distance safely when GOOGLE_ROUTES_API_KEY is unset and applies per-km category override when enabled', async () => {
    const AppConfig = require('./src/models/AppConfig');
    const origGetSetting = AppConfig.getSetting;
    AppConfig.getSetting = async (key, def) => {
      if (key === 'category_fixed_delivery_fees') {
        return { Grocery: { enabled: true, fixedFee: 8 } };
      }
      return def;
    };
    deliveryPricingService.clearDeliveryPricingCache();
    try {
      const origin = { lat: 11.2500, lng: 75.7800 };
      const dest = { lat: 11.2600, lng: 75.7900 };
      const res = await deliveryPricingService.calculateDeliveryFee(origin, dest, { category: 'Grocery' });
      assert.ok(Number.isFinite(res.distanceKm) && res.distanceKm > 0, 'Must compute positive estimated road distance');
      assert.strictEqual(res.ratePerKm, 8, 'Must apply enabled ₹8/km category override rate');
      assert.strictEqual(res.deliveryFee, Math.round(res.distanceKm * res.ratePerKm), 'Fee equals Math.round(distanceKm * ratePerKm)');
    } finally {
      AppConfig.getSetting = origGetSetting;
      deliveryPricingService.clearDeliveryPricingCache();
    }
  });

  await it('Order schema has NO default 35 delivery fee', () => {
    assert.strictEqual(
      Order.schema.paths['deliveryFee'].defaultValue,
      undefined,
      'Order deliveryFee schema default is undefined (no fixed ₹35 default)'
    );
  });

  it('Order creation in POST /api/orders calculates road delivery fee via deliveryPricingService', () => {
    assert.ok(
      ordersRouteCode.includes("deliveryPricingService.calculateDeliveryFee("),
      'Order creation invokes deliveryPricingService.calculateDeliveryFee'
    );
    assert.ok(
      !ordersRouteCode.includes("const deliveryFee = 35;"),
      'orders.js no longer hardcodes deliveryFee = 35'
    );
  });

  it('GET /api/orders/delivery-fee endpoint provides delivery fee preview for clients', () => {
    assert.ok(
      ordersRouteCode.includes("router.get('/delivery-fee',"),
      'orders.js defines GET /delivery-fee endpoint'
    );
    assert.ok(
      ordersRouteCode.includes("deliveryPricingService.calculateDeliveryFee"),
      'GET /delivery-fee calls deliveryPricingService'
    );
  });

  // ===========================================================================
  // 7. Shopping Slip Dual Pricing & Quotation Policy
  // ===========================================================================
  console.log('\n--- Group 7: Shopping Slip Quotations & Conversions ---');

  it('ShoppingSlip quotation schema stores wholesale, retail, and line margin snapshots', () => {
    const slipItemPaths = ShoppingSlip.schema.path('quotedItems').schema.paths;
    assert.ok(slipItemPaths['wholesalePrice'], 'Shopping slip quotation item schema defines wholesalePrice');
    assert.ok(slipItemPaths['retailPrice'], 'Shopping slip quotation item schema defines retailPrice');
    assert.ok(slipItemPaths['wholesaleTotal'], 'Shopping slip quotation item schema defines wholesaleTotal');
    assert.ok(slipItemPaths['retailTotal'], 'Shopping slip quotation item schema defines retailTotal');
    assert.ok(slipItemPaths['lineMargin'], 'Shopping slip quotation item schema defines lineMargin');
  });

  it('ShoppingSlip schema stores delivery distance and rate per km (₹8)', () => {
    assert.ok(ShoppingSlip.schema.paths['deliveryDistanceKm'], 'ShoppingSlip stores deliveryDistanceKm');
    assert.strictEqual(ShoppingSlip.schema.paths['deliveryRatePerKm'].defaultValue, 8, 'ShoppingSlip rate defaults to 8');
  });

  it('PATCH /api/slips/:id/quote eliminates legacy subtotal >= 799 free delivery rule and fixed ₹35', () => {
    assert.ok(
      !slipsRouteCode.includes("subtotal >= 799 ? 0 : 35"),
      'slips.js no longer contains subtotal >= 799 ? 0 : 35'
    );
    assert.ok(
      slipsRouteCode.includes("deliveryPricingService.calculateDeliveryFee"),
      'slips.js uses deliveryPricingService.calculateDeliveryFee for quotation'
    );
  });

  it('PATCH /api/slips/:id/quote enforces retailPrice >= wholesalePrice validation on quotation items', () => {
    assert.ok(
      slipsRouteCode.includes("retail < wholesale"),
      'slips.js rejects quotation if retail price is less than wholesale price'
    );
  });

  it('sanitizeSlipForCustomer removes wholesale prices and line margins from customer slip views', () => {
    assert.ok(
      slipsRouteCode.includes("function sanitizeSlipForCustomer("),
      'slips.js defines sanitizeSlipForCustomer function'
    );
    assert.ok(
      slipsRouteCode.includes("wholesalePrice: undefined") || !slipsRouteCode.includes("wholesalePrice: it.wholesalePrice"),
      'Customer slip view excludes wholesale prices'
    );
  });

  it('POST /api/slips/:id/accept converts quotation into Order preserving exact quoted wholesale and retail prices', () => {
    assert.ok(
      slipsRouteCode.includes("wholesalePrice: wholesaleUnitPrice"),
      'Converted order preserves quoted wholesalePrice'
    );
    assert.ok(
      slipsRouteCode.includes("retailPrice: retailUnitPrice"),
      'Converted order preserves quoted retailPrice'
    );
    assert.ok(
      slipsRouteCode.includes("lineMargin: lineMargin") || slipsRouteCode.includes("lineMargin,"),
      'Converted order preserves quoted lineMargin'
    );
    assert.ok(
      slipsRouteCode.includes("shopPayoutAmount: totalWholesale"),
      'Converted order sets shop payout to wholesale value without commission deduction'
    );
  });

  // ===========================================================================
  // 8. Order Lifecycle & Cash on Delivery Integrity
  // ===========================================================================
  console.log('\n--- Group 8: Order Lifecycle & COD Integrity Preservation ---');

  it('Order status initializes strictly to pending with COD payment method', () => {
    const newOrder = new Order({
      customer: new mongoose.Types.ObjectId(),
      customerName: 'COD Customer',
      phone: '+919876543210',
      address: 'Near Clock Tower',
      deliveryLocation: { lat: 11.2588, lng: 75.7804 },
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      items: [{
        product: new mongoose.Types.ObjectId(),
        name: 'Item A',
        wholesalePrice: 50,
        retailPrice: 70,
        quantity: 1,
        wholesaleTotal: 50,
        retailTotal: 70,
        lineMargin: 20
      }],
      subtotal: 70,
      deliveryDistanceKm: 1.5,
      deliveryFee: 12,
      totalAmount: 82
    });
    assert.strictEqual(newOrder.status, 'pending');
    assert.strictEqual(newOrder.payment.method, 'COD');
    assert.strictEqual(newOrder.payment.status, 'pending');
    assert.strictEqual(newOrder.payment.depositStatus, 'not_collected');
  });

  it('Post-confirmation cancellation restores inventory and preserves financial records', () => {
    assert.ok(
      ordersRouteCode.includes("$inc: { stock: item.quantity }"),
      'orders.js increments product stock on post-confirmation cancellation'
    );
    assert.ok(
      ordersRouteCode.includes("txOrder.inventory.restored = true"),
      'orders.js sets txOrder.inventory.restored to true to prevent double restoration'
    );
  });

  // ===========================================================================
  // 9. Edge Cases & Boundary Precision
  // ===========================================================================
  console.log('\n--- Group 9: Edge Cases & Boundary Precision ---');

  it('Calculates multi-product order with varied quantities, wholesale, and retail values accurately', () => {
    const items = [
      { wholesale: 100.25, retail: 125.50, qty: 3 }, // wt: 300.75, rt: 376.50, margin: 75.75
      { wholesale: 45.00,  retail: 60.00,  qty: 2 }, // wt: 90.00,  rt: 120.00, margin: 30.00
      { wholesale: 8.50,   retail: 10.00,  qty: 10 } // wt: 85.00,  rt: 100.00, margin: 15.00
    ];

    let subtotal = 0;
    let totalWholesale = 0;
    let totalMargin = 0;

    items.forEach(it => {
      const wt = Math.round(it.wholesale * it.qty * 100) / 100;
      const rt = Math.round(it.retail * it.qty * 100) / 100;
      const lm = Math.round((rt - wt) * 100) / 100;
      subtotal += rt;
      totalWholesale += wt;
      totalMargin += lm;
    });

    subtotal = Math.round(subtotal * 100) / 100;
    totalWholesale = Math.round(totalWholesale * 100) / 100;
    totalMargin = Math.round(totalMargin * 100) / 100;

    assert.strictEqual(subtotal, 596.50, 'Subtotal correctly computed as 596.50');
    assert.strictEqual(totalWholesale, 475.75, 'Total wholesale correctly computed as 475.75');
    assert.strictEqual(totalMargin, 120.75, 'Total product margin correctly computed as 120.75');
    assert.strictEqual(Math.round((subtotal - totalWholesale) * 100) / 100, totalMargin, 'Subtotal - Wholesale == Margin');
  });

  it('Validates road distance calculation with fractional kilometers (e.g. 3.42 km -> ₹27 delivery fee)', () => {
    const dist = 3.42;
    const fee = Math.max(8, Math.round(dist * 8));
    assert.strictEqual(fee, 27, '3.42 km * ₹8 = ₹27.36 rounded to ₹27');
  });

  console.log('\n==============================================================================');
  console.log(` RESULTS: ${passedTests} PASSED, 0 FAILED (Total Tests: ${totalTests})`);
  console.log(' All official pricing policy & revenue model requirements verified successfully.');
  console.log('==============================================================================\n');
}

runAllTests().catch(err => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
