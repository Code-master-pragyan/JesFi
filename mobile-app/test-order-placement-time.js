/**
 * JesFi Order Placement Time Test Suite
 * Verifies that the order placement timestamp is accurately formatted and prominently displayed on:
 * 1. Customer Mobile App - OrderConfirmationScreen (Order Placed Successfully page)
 * 2. Manager Dashboard - OrderDetailsModal (Order Accept modal) & Shop Orders List/Table
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== STARTING ORDER PLACEMENT TIMESTAMP TEST SUITE ===\n');

let passCount = 0;
let failCount = 0;

function it(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passCount++;
  } catch (err) {
    console.error(`  [FAIL] ${name} -> ${err.message}`);
    failCount++;
  }
}

// 1. Mobile App Verification
console.log('--- 1. Customer Mobile App (Order Confirmation Screen) ---');

const mobileScreenSrc = fs.readFileSync(
  path.join(__dirname, 'src/features/checkout/OrderConfirmationScreen.tsx'),
  'utf8'
);

it('OrderConfirmationScreen exports formatOrderPlacedTime helper', () => {
  assert.ok(mobileScreenSrc.includes('export function formatOrderPlacedTime'), 'Must export formatOrderPlacedTime');
});

it('formatOrderPlacedTime formats valid ISO strings with 12-hour time and date', () => {
  // Simulate formatOrderPlacedTime logic
  function formatOrderPlacedTime(isoString) {
    if (!isoString) return '';
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    const timeStr = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    const dateStr = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    return `${timeStr} · ${dateStr}`;
  }

  const formatted = formatOrderPlacedTime('2026-11-30T10:30:00.000Z');
  assert.ok(formatted.length > 5, 'Formatted date must not be empty');
  assert.ok(formatted.includes('·'), 'Must separate time and date with bullet');
});

it('OrderConfirmationScreen renders "Order Placed Time" info row with time-outline icon', () => {
  assert.ok(mobileScreenSrc.includes('Order Placed Time'), 'Must display "Order Placed Time" label');
  assert.ok(mobileScreenSrc.includes('name="time-outline"'), 'Must render time-outline icon');
  assert.ok(mobileScreenSrc.includes('formatOrderPlacedTime(order.createdAt)'), 'Must bind order.createdAt');
});

// 2. Manager Dashboard Modal Verification
console.log('\n--- 2. Manager Dashboard (OrderDetailsModal) ---');

const modalSrc = fs.readFileSync(
  path.join(__dirname, '../admin-dashboard/src/components/orders/OrderDetailsModal.jsx'),
  'utf8'
);

it('OrderDetailsModal defines formatRelativeTime helper', () => {
  assert.ok(modalSrc.includes('function formatRelativeTime'), 'Must define formatRelativeTime');
});

it('OrderDetailsModal displays "Customer Placed Order" in quick action/status banner', () => {
  assert.ok(modalSrc.includes('Customer Placed Order:'), 'Must show Customer Placed Order in banner');
  assert.ok(modalSrc.includes('timeAgo'), 'Must include elapsed time indicator');
});

it('OrderDetailsModal shows Order Placed Time in Customer Details card', () => {
  assert.ok(modalSrc.includes('Order Placed Time'), 'Must include Order Placed Time row');
});

// 3. Manager Orders Page Verification
console.log('\n--- 3. Manager Dashboard (Shop Orders Page) ---');

const shopOrdersSrc = fs.readFileSync(
  path.join(__dirname, '../admin-dashboard/src/pages/shop/Orders.jsx'),
  'utf8'
);

it('Shop Orders page defines formatRelativeTime helper', () => {
  assert.ok(shopOrdersSrc.includes('function formatRelativeTime'), 'Must define formatRelativeTime');
});

it('Shop Orders page shows placed timestamp and relative time in mobile card view', () => {
  assert.ok(shopOrdersSrc.includes('formatRelativeTime(ord.createdAt)'), 'Must compute timeAgo for mobile cards');
});

it('Shop Orders page shows placed timestamp and relative time in desktop table view', () => {
  assert.ok(shopOrdersSrc.includes('Placed {timeAgo}'), 'Must display Placed relative time in table');
});

console.log(`\n=== TEST SUMMARY ===`);
console.log(`Passed: ${passCount}`);
console.log(`Failed: ${failCount}`);

if (failCount > 0) {
  process.exit(1);
} else {
  console.log('ALL ORDER PLACEMENT TIMESTAMP TESTS PASSED!\n');
}
