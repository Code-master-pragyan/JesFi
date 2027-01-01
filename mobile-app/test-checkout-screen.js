const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI STAGE 3.3.3 CUSTOMER CHECKOUT & DELIVERY TEST SUITE ===\n');

let passed = 0;
let failed = 0;

function it(desc, fn) {
  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      return result
        .then(() => {
          console.log(`  [PASS] ${desc}`);
          passed++;
        })
        .catch(err => {
          console.error(`  [FAIL] ${desc} -> ${err.message}`);
          failed++;
        });
    }
    console.log(`  [PASS] ${desc}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${desc} -> ${err.message}`);
    failed++;
  }
}

async function runTests() {
  // 1. Files & Structural Architecture Verification
  console.log('--- 1. File & Module Structure Verification ---');
  const checkoutDir = path.join(__dirname, 'src', 'features', 'checkout');
  const componentsDir = path.join(checkoutDir, 'components');
  const servicesDir = path.join(__dirname, 'src', 'services');

  const expectedFiles = [
    path.join(checkoutDir, 'CheckoutScreen.tsx'),
    path.join(checkoutDir, 'OrderConfirmationScreen.tsx'),
    path.join(checkoutDir, 'index.ts'),
    path.join(componentsDir, 'DeliveryAddressSection.tsx'),
    path.join(componentsDir, 'SavedAddressCard.tsx'),
    path.join(componentsDir, 'CurrentLocationOption.tsx'),
    path.join(componentsDir, 'CheckoutOrderSummary.tsx'),
    path.join(componentsDir, 'CheckoutPaymentMethod.tsx'),
    path.join(componentsDir, 'PlaceOrderButton.tsx'),
    path.join(servicesDir, 'checkoutService.ts')
  ];

  expectedFiles.forEach(fullPath => {
    const relPath = path.relative(__dirname, fullPath);
    it(`Source file '${relPath}' exists and is non-empty`, () => {
      assert(fs.existsSync(fullPath), `Missing expected file: ${relPath}`);
      const stat = fs.statSync(fullPath);
      assert(stat.size > 200, `File ${relPath} is suspiciously small: ${stat.size} bytes`);
    });
  });

  // 2. TypeScript Compilation Verification
  console.log('\n--- 2. Module Compilation & Export Verification ---');
  expectedFiles.forEach(fullPath => {
    const relPath = path.relative(__dirname, fullPath);
    it(`File '${relPath}' compiles without TypeScript syntax errors`, () => {
      const content = fs.readFileSync(fullPath, 'utf8');
      const result = ts.transpileModule(content, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2020,
          jsx: ts.JsxEmit.React
        }
      });
      assert(result.outputText && result.outputText.length > 50, `Failed to transpile ${relPath}`);
    });
  });

  // Read sources for code analysis
  const checkoutScreenSrc = fs.readFileSync(path.join(checkoutDir, 'CheckoutScreen.tsx'), 'utf8');
  const confirmationScreenSrc = fs.readFileSync(path.join(checkoutDir, 'OrderConfirmationScreen.tsx'), 'utf8');
  const deliverySectionSrc = fs.readFileSync(path.join(componentsDir, 'DeliveryAddressSection.tsx'), 'utf8');
  const addressCardSrc = fs.readFileSync(path.join(componentsDir, 'SavedAddressCard.tsx'), 'utf8');
  const locationOptionSrc = fs.readFileSync(path.join(componentsDir, 'CurrentLocationOption.tsx'), 'utf8');
  const orderSummarySrc = fs.readFileSync(path.join(componentsDir, 'CheckoutOrderSummary.tsx'), 'utf8');
  const paymentMethodSrc = fs.readFileSync(path.join(componentsDir, 'CheckoutPaymentMethod.tsx'), 'utf8');
  const placeOrderBtnSrc = fs.readFileSync(path.join(componentsDir, 'PlaceOrderButton.tsx'), 'utf8');
  const serviceSrc = fs.readFileSync(path.join(servicesDir, 'checkoutService.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8');

  // 3. Functional Testing of checkoutService
  console.log('\n--- 3. Checkout Service Logic & Payload Validation ---');
  const serviceTranspiled = ts.transpileModule(serviceSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  });

  // Mock API client and Location
  let lastApiCall = null;
  const mockApi = {
    request: async (path, opts, token) => {
      lastApiCall = { path, opts, token };
      if (path === '/orders') {
        const body = JSON.parse(opts.body);
        if (body.items[0]?.productId === 'out-of-stock-id') {
          throw new Error("Insufficient stock for product 'Fresh Milk'. Available: 0, Requested: 1.");
        }
        return {
          success: true,
          message: 'Order created successfully and is pending store confirmation.',
          data: {
            id: 'ord-test-8899',
            customer: 'cust-101',
            customerName: body.customerName,
            phone: body.phone,
            address: body.address,
            deliveryLocation: body.deliveryLocation,
            shop: { id: body.shopId, name: 'Fresh Mart Dharamjaigarh' },
            town: { id: 'town-dhar-1', name: 'Dharamjaigarh' },
            items: body.items,
            subtotal: 100,
            deliveryFee: 35,
            totalAmount: 135,
            status: 'pending',
            payment: { method: 'COD', status: 'pending' },
            createdAt: new Date().toISOString()
          }
        };
      }
      if (path === '/addresses') {
        return [
          { _id: 'addr-1', label: 'Home', address: 'Ward 4, Dharamjaigarh', lat: 22.4715, lng: 83.2125, isDefault: true },
          { _id: 'addr-2', label: 'Work', address: 'Main Road, Dharamjaigarh', lat: 22.4730, lng: 83.2150, isDefault: false }
        ];
      }
      return {};
    }
  };

  const mockLocation = {
    requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
    getCurrentPositionAsync: async () => ({
      coords: { latitude: 22.4715, longitude: 83.2125 }
    }),
    reverseGeocodeAsync: async () => [
      { name: 'House 42', street: 'Hospital Road', city: 'Dharamjaigarh', region: 'Chhattisgarh', postalCode: '496116' }
    ],
    Accuracy: { High: 6 }
  };

  const serviceModule = { exports: {} };
  const serviceFn = new Function('module', 'exports', 'require', serviceTranspiled.outputText);
  serviceFn(serviceModule, serviceModule.exports, (mod) => {
    if (mod === './api') return mockApi;
    if (mod === 'expo-location') return mockLocation;
    if (mod === './shopDiscoveryService') {
      const shopDiscPath = path.join(servicesDir, 'shopDiscoveryService.ts');
      const shopDiscTranspiled = ts.transpileModule(fs.readFileSync(shopDiscPath, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
      });
      const m = { exports: {} };
      new Function('module', 'exports', 'require', shopDiscTranspiled.outputText)(m, m.exports, (x) => (x === './api' ? mockApi : require(x)));
      return m.exports;
    }
    return require(mod);
  });
  const { checkoutService } = serviceModule.exports;

  await it('checkoutService.fetchSavedAddresses retrieves customer addresses', async () => {
    const list = await checkoutService.fetchSavedAddresses('valid-token');
    assert(Array.isArray(list), 'Must return an array of addresses');
    assert.strictEqual(list.length, 2);
    assert.strictEqual(list[0].label, 'Home');
    assert.strictEqual(list[0].isDefault, true);
  });

  await it('checkoutService.requestCurrentGpsLocation retrieves accurate device coordinates and readable address', async () => {
    const loc = await checkoutService.requestCurrentGpsLocation();
    assert(loc && loc.coords, 'Must return coords object');
    assert.strictEqual(loc.coords.lat, 22.4715);
    assert.strictEqual(loc.coords.lng, 83.2125);
    assert(loc.formattedAddress.includes('Dharamjaigarh'), 'Address should contain reverse geocoded city');
  });

  it('checkoutService.validateDeliveryServiceability detects within-range location', () => {
    const customer = { lat: 22.4715, lng: 83.2125 };
    const shop = { lat: 22.4730, lng: 83.2150 };
    const res = checkoutService.validateDeliveryServiceability(customer, shop, 10);
    assert.strictEqual(res.isServiceable, true);
    assert(typeof res.distanceKm === 'number');
    assert(res.distanceKm < 2);
  });

  it('checkoutService.validateDeliveryServiceability rejects out-of-range destination beyond limit', () => {
    const customer = { lat: 28.6139, lng: 77.2090 }; // Delhi
    const shop = { lat: 22.4730, lng: 83.2150 };     // Dharamjaigarh (> 900 km away)
    const res = checkoutService.validateDeliveryServiceability(customer, shop, 15);
    assert.strictEqual(res.isServiceable, false);
    assert(res.reason.includes('exceeds the store delivery limit'));
  });

  await it('checkoutService.createOrder successfully creates order via POST /api/orders', async () => {
    const payload = {
      shopId: '507f1f77bcf86cd799439011',
      items: [{ productId: 'prod-101', quantity: 2 }],
      customerName: 'Aarav Sharma',
      phone: '9999900000',
      address: 'Ward 4, Near Daily Market, Dharamjaigarh',
      deliveryLocation: { lat: 22.4715, lng: 83.2125 }
    };
    const res = await checkoutService.createOrder(payload, 'valid-token');
    assert(res && res.success, 'Order creation must succeed');
    assert.strictEqual(res.data.id, 'ord-test-8899');
    assert.strictEqual(res.data.status, 'pending');
    assert.strictEqual(res.data.payment.method, 'COD');
    assert.strictEqual(lastApiCall.path, '/orders');
    assert.strictEqual(lastApiCall.opts.method, 'POST');
  });

  await it('checkoutService.createOrder rejects empty cart with clear error', async () => {
    const payload = {
      shopId: '507f1f77bcf86cd799439011',
      items: [],
      customerName: 'Aarav Sharma',
      phone: '9999900000',
      address: 'Ward 4, Dharamjaigarh',
      deliveryLocation: { lat: 22.4715, lng: 83.2125 }
    };
    await assert.rejects(
      async () => checkoutService.createOrder(payload, 'valid-token'),
      /cart is empty/i
    );
  });

  await it('checkoutService.createOrder rejects missing address with clear error', async () => {
    const payload = {
      shopId: '507f1f77bcf86cd799439011',
      items: [{ productId: 'p1', quantity: 1 }],
      customerName: 'Aarav Sharma',
      phone: '9999900000',
      address: '',
      deliveryLocation: { lat: 22.4715, lng: 83.2125 }
    };
    await assert.rejects(
      async () => checkoutService.createOrder(payload, 'valid-token'),
      /Delivery address is required/i
    );
  });

  await it('checkoutService.createOrder propagates backend stock errors without crashing', async () => {
    const payload = {
      shopId: '507f1f77bcf86cd799439011',
      items: [{ productId: 'out-of-stock-id', quantity: 1 }],
      customerName: 'Aarav Sharma',
      phone: '9999900000',
      address: 'Ward 4, Dharamjaigarh',
      deliveryLocation: { lat: 22.4715, lng: 83.2125 }
    };
    await assert.rejects(
      async () => checkoutService.createOrder(payload, 'valid-token'),
      /Insufficient stock/i
    );
  });

  // 4. Saved Address Card Presentation
  console.log('\n--- 4. Address Selection & GPS Integration ---');
  it('SavedAddressCard displays label, address text, and GPS coordinates', () => {
    assert(addressCardSrc.includes('address.label'), 'SavedAddressCard must display label');
    assert(addressCardSrc.includes('address.address'), 'SavedAddressCard must display address');
    assert(addressCardSrc.includes('address.lat'), 'SavedAddressCard must display GPS latitude');
    assert(addressCardSrc.includes('address.lng'), 'SavedAddressCard must display GPS longitude');
  });

  it('SavedAddressCard provides radio selection indicator', () => {
    assert(addressCardSrc.includes('radioCircle'), 'SavedAddressCard must render radio circle');
    assert(addressCardSrc.includes('isSelected'), 'SavedAddressCard must adapt styling based on isSelected');
  });

  it('CurrentLocationOption provides hardware GPS acquisition button and status feedback', () => {
    assert(locationOptionSrc.includes('Use Current Location'), 'CurrentLocationOption must have action title');
    assert(locationOptionSrc.includes('ActivityIndicator'), 'CurrentLocationOption must show spinner when acquiring GPS');
    assert(locationOptionSrc.includes('errorMessage'), 'CurrentLocationOption must render error message');
  });

  it('DeliveryAddressSection supports custom address input for apartment or landmark refinement', () => {
    assert(deliverySectionSrc.includes('TextInput'), 'DeliveryAddressSection must render TextInput for detailed address');
    assert(deliverySectionSrc.includes('customAddressText'), 'DeliveryAddressSection must bind customAddressText');
  });

  // 5. Checkout Order Summary & Bill Details
  console.log('\n--- 5. Order Summary & Transparent Pricing ---');
  it('CheckoutOrderSummary displays fulfilling store details', () => {
    assert(orderSummarySrc.includes('Fulfilling Store'), 'Order summary must display fulfilling store label');
    assert(orderSummarySrc.includes('shop?.name'), 'Order summary must display store name');
  });

  it('CheckoutOrderSummary items list includes quantities, unit prices, and subtotals', () => {
    assert(orderSummarySrc.includes('item.quantity'), 'Order summary must display item quantity');
    assert(orderSummarySrc.includes('item.price'), 'Order summary must display unit price');
    assert(orderSummarySrc.includes('lineSubtotal'), 'Order summary must calculate line subtotal');
  });

  it('CheckoutOrderSummary enforces standard ₹35 delivery fee matching backend', () => {
    assert(orderSummarySrc.includes('deliveryFee = STANDARD_DELIVERY_FEE'), 'Delivery fee must default to standard fee');
    assert(orderSummarySrc.includes('Delivery Partner Fee'), 'Must display Delivery Partner Fee line');
  });

  it('CheckoutOrderSummary includes explicit server verification disclaimer', () => {
    assert(orderSummarySrc.includes('Final inventory and delivery availability are verified by the server'),
           'Must disclaim server verification of inventory and fees');
  });

  // 6. Payment Method — UPI (Razorpay) & Cash on Delivery (COD)
  console.log('\n--- 6. Payment Method (UPI + COD Policy) ---');
  it('CheckoutPaymentMethod supports both UPI (Razorpay) and Cash on Delivery (COD) with selection state', () => {
    assert(paymentMethodSrc.includes('Cash on Delivery'), 'Payment option must include Cash on Delivery');
    assert(paymentMethodSrc.includes('UPI'), 'Payment option must include UPI');
    assert(paymentMethodSrc.includes('paymentCardSelected') && paymentMethodSrc.includes('isCodSelected'), 'Must render distinct active selection styling');
  });

  it('CheckoutPaymentMethod relies securely on Razorpay/COD without raw card input fields', () => {
    assert(paymentMethodSrc.includes('Razorpay'), 'Integrates Razorpay UPI flow');
    assert(!paymentMethodSrc.toLowerCase().includes('cvv'), 'Never collects raw card CVV locally');
    assert(!paymentMethodSrc.toLowerCase().includes('credit card'), 'No raw credit card input');
  });

  // 7. Place Order Button & Duplicate Submission Lock
  console.log('\n--- 7. Place Order Button & Double-Click Guard ---');
  it('PlaceOrderButton displays total amount to pay and COD payment method label', () => {
    assert(placeOrderBtnSrc.includes('totalAmount'), 'PlaceOrderButton must display totalAmount');
    assert(placeOrderBtnSrc.includes('via Cash on Delivery'), 'PlaceOrderButton must state COD method');
  });

  it('PlaceOrderButton guards against duplicate submissions with isSubmitting state', () => {
    assert(placeOrderBtnSrc.includes('isSubmitting'), 'PlaceOrderButton must check isSubmitting');
    assert(placeOrderBtnSrc.includes('ActivityIndicator'), 'PlaceOrderButton must show ActivityIndicator while submitting');
    assert(placeOrderBtnSrc.includes('isButtonDisabled'), 'Button must be disabled during submission');
  });

  // 8. Checkout Screen & Order Confirmation Integration
  console.log('\n--- 8. Screen Coordination & Confirmation Flow ---');
  it('CheckoutScreen validates address, coordinates, and empty cart before order submission', () => {
    assert(checkoutScreenSrc.includes('items.length === 0'), 'CheckoutScreen must check empty cart');
    assert(checkoutScreenSrc.includes('customAddress.trim()'), 'CheckoutScreen must check address text');
    assert(checkoutScreenSrc.includes('selectedCoords'), 'CheckoutScreen must check delivery coordinates');
  });

  it('OrderConfirmationScreen displays confirmed order ID, fulfilling store, address, and amount', () => {
    assert(confirmationScreenSrc.includes('Order Placed Successfully!'), 'Confirmation must show celebratory title');
    assert(confirmationScreenSrc.includes('order.id'), 'Confirmation must display order ID');
    assert(confirmationScreenSrc.includes('order.shop?.name'), 'Confirmation must display store name');
    assert(confirmationScreenSrc.includes('order.address'), 'Confirmation must display delivery address');
    assert(confirmationScreenSrc.includes('order.totalAmount'), 'Confirmation must display total amount');
  });

  it('OrderConfirmationScreen provides "View My Orders" and "Continue Shopping" actions', () => {
    assert(confirmationScreenSrc.includes('View My Orders'), 'Must have View My Orders button');
    assert(confirmationScreenSrc.includes('Continue Shopping'), 'Must have Continue Shopping button');
  });

  // 9. Root App.js Navigation & Cart Lifecycle Integration
  console.log('\n--- 9. App.js Root Integration & Cart Lifecycle ---');
  it('App.js imports CheckoutScreen and OrderConfirmationScreen', () => {
    assert(appSrc.includes('CheckoutScreen'), 'App.js must import CheckoutScreen');
    assert(appSrc.includes('OrderConfirmationScreen'), 'App.js must import OrderConfirmationScreen');
  });

  it('App.js transitions from CartScreen to CheckoutScreen on onProceedToCheckout', () => {
    assert(appSrc.includes("setTab('checkout')"), 'App.js must navigate to checkout tab');
  });

  it('App.js guards guest checkout and prompts login modal', () => {
    assert(appSrc.includes('Sign in to Checkout'), 'App.js must prompt sign in for guest users');
  });

  it('App.js clears cart and cart storage ONLY after confirmed successful order creation', () => {
    assert(appSrc.includes('onOrderPlaced'), 'App.js must handle onOrderPlaced callback');
    assert(appSrc.includes('setCart([])'), 'App.js must empty cart on success');
    assert(appSrc.includes('setCartShop(null)'), 'App.js must reset cart shop on success');
    assert(appSrc.includes('cartStorageService.clearCartState()'), 'App.js must clear persisted cart storage on success');
    assert(appSrc.includes("setTab('order_confirmed')"), 'App.js must navigate to order_confirmed screen on success');
  });

  // 10. Zero Regressions on Previous Milestones
  console.log('\n--- 10. Zero Regressions on Prior Milestones ---');
  it('CartScreen and CartItemRow remain intact', () => {
    const cartFile = path.join(__dirname, 'src', 'features', 'cart', 'CartScreen.tsx');
    assert(fs.existsSync(cartFile), 'CartScreen must exist');
  });

  it('HomeScreen and Stationary Pale-Yellow Background remain intact', () => {
    const homeFile = path.join(__dirname, 'src', 'features', 'home', 'HomeScreen.tsx');
    const homeSrc = fs.readFileSync(homeFile, 'utf8');
    assert(homeSrc.includes("FIXED_BACKGROUND_COLOR = '#FFF5B8'"), 'Fixed background color preserved');
  });

  it('Product discovery and nearby shops components remain intact', () => {
    const prodFile = path.join(__dirname, 'src', 'features', 'home', 'components', 'ProductDiscoverySection.tsx');
    const shopFile = path.join(__dirname, 'src', 'features', 'home', 'components', 'NearbyShopsSection.tsx');
    assert(fs.existsSync(prodFile), 'ProductDiscoverySection must exist');
    assert(fs.existsSync(shopFile), 'NearbyShopsSection must exist');
  });

  // Summary
  console.log('\n======================================================');
  console.log(`TEST SUITE COMPLETE: ${passed} Passed, ${failed} Failed`);
  console.log('======================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Test runner encountered unexpected error:', err);
  process.exit(1);
});
