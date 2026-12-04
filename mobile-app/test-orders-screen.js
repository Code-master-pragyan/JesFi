const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI STAGE 3.3.4 CUSTOMER ORDER HISTORY & DETAILS TEST SUITE ===\n');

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
  const ordersDir = path.join(__dirname, 'src', 'features', 'orders');
  const componentsDir = path.join(ordersDir, 'components');
  const servicesDir = path.join(__dirname, 'src', 'services');

  const expectedFiles = [
    path.join(ordersDir, 'OrdersScreen.tsx'),
    path.join(ordersDir, 'OrderDetailsScreen.tsx'),
    path.join(ordersDir, 'index.ts'),
    path.join(componentsDir, 'OrderCard.tsx'),
    path.join(componentsDir, 'OrderStatusBadge.tsx'),
    path.join(componentsDir, 'OrderItemsList.tsx'),
    path.join(componentsDir, 'OrderPriceSummary.tsx'),
    path.join(componentsDir, 'OrderEmptyState.tsx'),
    path.join(servicesDir, 'orderService.ts')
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
  const ordersScreenSrc = fs.readFileSync(path.join(ordersDir, 'OrdersScreen.tsx'), 'utf8');
  const orderDetailsSrc = fs.readFileSync(path.join(ordersDir, 'OrderDetailsScreen.tsx'), 'utf8');
  const orderCardSrc = fs.readFileSync(path.join(componentsDir, 'OrderCard.tsx'), 'utf8');
  const statusBadgeSrc = fs.readFileSync(path.join(componentsDir, 'OrderStatusBadge.tsx'), 'utf8');
  const itemsListSrc = fs.readFileSync(path.join(componentsDir, 'OrderItemsList.tsx'), 'utf8');
  const priceSummarySrc = fs.readFileSync(path.join(componentsDir, 'OrderPriceSummary.tsx'), 'utf8');
  const emptyStateSrc = fs.readFileSync(path.join(componentsDir, 'OrderEmptyState.tsx'), 'utf8');
  const serviceSrc = fs.readFileSync(path.join(servicesDir, 'orderService.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8');

  // 3. Functional Testing of orderService
  console.log('\n--- 3. Order Service Logic, Filtering & Status Lifecycle ---');
  const serviceTranspiled = ts.transpileModule(serviceSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  });

  let lastApiCall = null;
  const mockApi = {
    request: async (path, opts, token) => {
      lastApiCall = { path, opts, token };
      if (path.startsWith('/orders/my-orders')) {
        return {
          success: true,
          data: [
            {
              id: 'ord-active-1',
              status: 'pending',
              customerName: 'Aarav Sharma',
              phone: '9999900000',
              address: 'Ward 4, Dharamjaigarh',
              shop: { id: 's1', name: 'Fresh Mart' },
              items: [{ product: 'p1', name: 'Tomatoes', price: 30, quantity: 2 }],
              subtotal: 60,
              deliveryFee: 35,
              totalAmount: 95,
              payment: { method: 'COD', status: 'pending' },
              createdAt: '2026-11-18T10:00:00.000Z'
            },
            {
              id: 'ord-past-1',
              status: 'delivered',
              customerName: 'Aarav Sharma',
              phone: '9999900000',
              address: 'Ward 4, Dharamjaigarh',
              shop: { id: 's1', name: 'Fresh Mart' },
              items: [{ product: 'p2', name: 'Milk', price: 28, quantity: 1 }],
              subtotal: 28,
              deliveryFee: 35,
              totalAmount: 63,
              payment: { method: 'COD', status: 'collected' },
              createdAt: '2026-11-17T15:00:00.000Z'
            }
          ],
          pagination: { page: 1, limit: 20, total: 2, totalPages: 1 }
        };
      }
      if (path === '/orders/ord-active-1') {
        return {
          success: true,
          data: {
            id: 'ord-active-1',
            status: 'pending',
            customerName: 'Aarav Sharma',
            phone: '9999900000',
            address: 'Ward 4, Dharamjaigarh',
            shop: { id: 's1', name: 'Fresh Mart', address: 'Main Road' },
            items: [{ product: 'p1', name: 'Tomatoes', price: 30, quantity: 2, image: 'https://img.test/tomato.png' }],
            subtotal: 60,
            deliveryFee: 35,
            totalAmount: 95,
            payment: { method: 'COD', status: 'pending' },
            createdAt: '2026-11-18T10:00:00.000Z'
          }
        };
      }
      if (path === '/orders/ord-active-1/cancel') {
        return {
          success: true,
          data: {
            id: 'ord-active-1',
            status: 'cancelled',
            cancellationReason: 'Cancelled by customer',
            subtotal: 60,
            deliveryFee: 35,
            totalAmount: 95,
            payment: { method: 'COD', status: 'pending' }
          }
        };
      }
      return {};
    }
  };

  const serviceModule = { exports: {} };
  const serviceFn = new Function('module', 'exports', 'require', serviceTranspiled.outputText);
  serviceFn(serviceModule, serviceModule.exports, (mod) => {
    if (mod === './api') return mockApi;
    return require(mod);
  });
  const { orderService, getOrderStatusMeta, isOrderActive, isOrderPast } = serviceModule.exports;

  it('orderService maps all canonical statuses to customer-friendly labels', () => {
    assert.strictEqual(getOrderStatusMeta('pending').label, 'Order Placed');
    assert.strictEqual(getOrderStatusMeta('confirmed').label, 'Order Confirmed');
    assert.strictEqual(getOrderStatusMeta('preparing').label, 'Preparing Your Order');
    assert.strictEqual(getOrderStatusMeta('ready_for_pickup').label, 'Ready for Pickup');
    assert.strictEqual(getOrderStatusMeta('out_for_delivery').label, 'Out for Delivery');
    assert.strictEqual(getOrderStatusMeta('delivered').label, 'Delivered');
    assert.strictEqual(getOrderStatusMeta('cancelled').label, 'Cancelled');
  });

  it('orderService handles unknown/custom status gracefully without crashing', () => {
    const meta = getOrderStatusMeta('in_inspection_custom');
    assert(meta && typeof meta.label === 'string', 'Must return valid label for unknown status');
    assert(meta.label.includes('In Inspection Custom'), 'Should format unknown status into title case');
  });

  it('isOrderActive accurately classifies in-progress orders', () => {
    assert.strictEqual(isOrderActive('pending'), true);
    assert.strictEqual(isOrderActive('confirmed'), true);
    assert.strictEqual(isOrderActive('preparing'), true);
    assert.strictEqual(isOrderActive('ready_for_pickup'), true);
    assert.strictEqual(isOrderActive('out_for_delivery'), true);
    assert.strictEqual(isOrderActive('delivered'), false);
    assert.strictEqual(isOrderActive('cancelled'), false);
  });

  it('isOrderPast accurately classifies completed or cancelled orders', () => {
    assert.strictEqual(isOrderPast('delivered'), true);
    assert.strictEqual(isOrderPast('cancelled'), true);
    assert.strictEqual(isOrderPast('pending'), false);
    assert.strictEqual(isOrderPast('preparing'), false);
  });

  await it('orderService.fetchCustomerOrders retrieves order list from GET /api/orders/my-orders', async () => {
    const res = await orderService.fetchCustomerOrders('auth-token');
    assert(Array.isArray(res.orders), 'Orders should be an array');
    assert.strictEqual(res.orders.length, 2);
    assert.strictEqual(lastApiCall.path, '/orders/my-orders');
    assert.strictEqual(lastApiCall.opts.method, 'GET');
  });

  await it('orderService.fetchOrderDetails retrieves single order by ID from GET /api/orders/:orderId', async () => {
    const order = await orderService.fetchOrderDetails('ord-active-1', 'auth-token');
    assert(order && order.id === 'ord-active-1', 'Should retrieve correct order details');
    assert.strictEqual(order.subtotal, 60);
    assert.strictEqual(order.deliveryFee, 35);
    assert.strictEqual(lastApiCall.path, '/orders/ord-active-1');
  });

  await it('orderService.cancelPendingOrder sends PATCH /api/orders/:orderId/cancel', async () => {
    const cancelled = await orderService.cancelPendingOrder('ord-active-1', 'Changed mind', 'auth-token');
    assert.strictEqual(cancelled.status, 'cancelled');
    assert.strictEqual(lastApiCall.path, '/orders/ord-active-1/cancel');
    assert.strictEqual(lastApiCall.opts.method, 'PATCH');
  });

  // 4. UI Components Assertions
  console.log('\n--- 4. UI Components Presentation & Behavior ---');
  it('OrderStatusBadge renders status text and applies distinct theme colors', () => {
    assert(statusBadgeSrc.includes('getOrderStatusMeta(status)'), 'Must call getOrderStatusMeta');
    assert(statusBadgeSrc.includes('meta.textColor'), 'Must set dynamic textColor');
    assert(statusBadgeSrc.includes('meta.bgColor'), 'Must set dynamic bgColor');
  });

  it('OrderCard renders fulfilling shop name, formatted date, items preview, and total amount', () => {
    assert(orderCardSrc.includes('order.shop?.name'), 'Must display shop name');
    assert(orderCardSrc.includes('formatOrderDateTime'), 'Must format order creation timestamp');
    assert(orderCardSrc.includes('order.totalAmount'), 'Must display totalAmount');
    assert(orderCardSrc.includes('OrderStatusBadge'), 'Must embed OrderStatusBadge');
    assert(orderCardSrc.includes('COD'), 'Must state Cash on Delivery (COD) payment method');
  });

  it('OrderEmptyState supports both "active" and "past" filter states with action CTAs', () => {
    assert(emptyStateSrc.includes('No Active Orders'), 'Must have Active empty headline');
    assert(emptyStateSrc.includes('No Past Orders Yet'), 'Must have Past empty headline');
    assert(emptyStateSrc.includes('Start Shopping') || emptyStateSrc.includes('Browse Groceries'), 'Must have shopping CTA');
  });

  it('OrderItemsList uses historical order snapshot without recalculating against live catalog', () => {
    assert(itemsListSrc.includes('item.price'), 'Must use snapshot item.price');
    assert(itemsListSrc.includes('item.quantity'), 'Must use snapshot item.quantity');
    assert(itemsListSrc.includes('lineSubtotal'), 'Must compute row subtotal from snapshot');
    assert(itemsListSrc.includes('resizeMode="contain"'), 'Must render product image with contain styling');
  });

  it('OrderPriceSummary presents Item Total, standard delivery fee, total, and COD collection status', () => {
    assert(priceSummarySrc.includes('Item Total'), 'Must show Item Total');
    assert(priceSummarySrc.includes('Delivery Partner Fee'), 'Must show Delivery Partner Fee');
    assert(priceSummarySrc.includes('Total Amount'), 'Must show Total Amount');
    assert(priceSummarySrc.includes('Cash on Delivery'), 'Must display Cash on Delivery');
    assert(priceSummarySrc.includes('DUE ON ARRIVAL') || priceSummarySrc.includes('PAID'), 'Must indicate collection status');
  });

  // 5. OrdersScreen Filter & Refresh Logic
  console.log('\n--- 5. OrdersScreen Tabs & Refresh Logic ---');
  it('OrdersScreen defines Active Orders and Past Orders filter tabs', () => {
    assert(ordersScreenSrc.includes('Active Orders'), 'Must have Active Orders tab');
    assert(ordersScreenSrc.includes('Past Orders'), 'Must have Past Orders tab');
    assert(ordersScreenSrc.includes('isOrderActive'), 'Must filter active orders');
    assert(ordersScreenSrc.includes('isOrderPast'), 'Must filter past orders');
  });

  it('OrdersScreen implements pull-to-refresh with RefreshControl', () => {
    assert(ordersScreenSrc.includes('RefreshControl'), 'Must embed RefreshControl');
    assert(ordersScreenSrc.includes('onRefresh'), 'Must handle refresh callback');
  });

  it('OrdersScreen provides error recovery with Retry button', () => {
    assert(ordersScreenSrc.includes('Could not load orders'), 'Must show error message');
    assert(ordersScreenSrc.includes('Retry'), 'Must offer Retry button');
  });

  // 6. OrderDetailsScreen Architecture
  console.log('\n--- 6. OrderDetailsScreen Information Presentation ---');
  it('OrderDetailsScreen displays store name, full order ID, and delivery address', () => {
    assert(orderDetailsSrc.includes('order.shop?.name'), 'Must display store name');
    assert(orderDetailsSrc.includes('order.id'), 'Must display order ID');
    assert(orderDetailsSrc.includes('order.address'), 'Must display delivery address');
  });

  it('OrderDetailsScreen displays assigned rider ONLY when returned by backend', () => {
    assert(orderDetailsSrc.includes('order.rider?.name'), 'Must conditionally check rider.name');
    assert(orderDetailsSrc.includes('Assigned Delivery Partner'), 'Must label rider correctly');
  });

  it('OrderDetailsScreen provides order cancellation ONLY for pending status', () => {
    assert(orderDetailsSrc.includes("order.status === 'pending'"), 'Cancellation restricted to pending orders');
    assert(orderDetailsSrc.includes('Cancel This Order'), 'Must show Cancel action');
  });

  // 7. Root Navigation & Lifecycle Integration
  console.log('\n--- 7. App.js Root Navigation Integration ---');
  it('App.js imports OrdersScreen and OrderDetailsScreen', () => {
    assert(appSrc.includes('OrdersScreen'), 'App.js must import OrdersScreen');
    assert(appSrc.includes('OrderDetailsScreen'), 'App.js must import OrderDetailsScreen');
  });

  it('App.js handles tab === "orders" and mounts OrdersScreen for customers', () => {
    assert(appSrc.includes("tab === 'orders'"), 'App.js must handle orders tab');
    assert(appSrc.includes('<OrdersScreen'), 'App.js must render OrdersScreen');
  });

  it('App.js handles tab === "order_details" and mounts OrderDetailsScreen', () => {
    assert(appSrc.includes("tab === 'order_details'"), 'App.js must handle order_details tab');
    assert(appSrc.includes('<OrderDetailsScreen'), 'App.js must render OrderDetailsScreen');
  });

  it('App.js connects OrderConfirmationScreen "View My Orders" action to tab = "orders"', () => {
    assert(appSrc.includes("onViewOrders"), 'Must provide onViewOrders callback');
    assert(appSrc.includes("setTab('orders')"), 'Must navigate to orders tab');
  });

  it('App.js guards guest users trying to access orders with login prompt', () => {
    assert(appSrc.includes('Sign In to View Orders'), 'Must prompt guest users to log in');
  });

  // 8. Zero Regressions on Previous Milestones
  console.log('\n--- 8. Zero Regressions on Prior Milestones ---');
  it('Stage 3.3.3 CheckoutScreen and OrderConfirmationScreen remain intact', () => {
    const checkoutFile = path.join(__dirname, 'src', 'features', 'checkout', 'CheckoutScreen.tsx');
    const confirmFile = path.join(__dirname, 'src', 'features', 'checkout', 'OrderConfirmationScreen.tsx');
    assert(fs.existsSync(checkoutFile), 'CheckoutScreen must exist');
    assert(fs.existsSync(confirmFile), 'OrderConfirmationScreen must exist');
  });

  it('Stage 3.3.2D CartScreen and persistent storage remain intact', () => {
    const cartFile = path.join(__dirname, 'src', 'features', 'cart', 'CartScreen.tsx');
    const cartStorage = path.join(servicesDir, 'cartStorageService.ts');
    assert(fs.existsSync(cartFile), 'CartScreen must exist');
    assert(fs.existsSync(cartStorage), 'cartStorageService must exist');
  });

  it('HomeScreen and Stationary Pale-Yellow Background remain intact', () => {
    const homeFile = path.join(__dirname, 'src', 'features', 'home', 'HomeScreen.tsx');
    const homeSrc = fs.readFileSync(homeFile, 'utf8');
    assert(homeSrc.includes("FIXED_BACKGROUND_COLOR = '#FFF5B8'"), 'Fixed background color preserved');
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
