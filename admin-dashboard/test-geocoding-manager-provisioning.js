/**
 * Geocoding & Town Manager Provisioning Verification Suite
 *
 * Verifies:
 * 1. Geocoding service landmark matching and fallback logic.
 * 2. Reverse geocoding logic.
 * 3. Town creation route with auto-geocoding and manager assignment.
 * 4. Shop creation route with auto-geocoding.
 * 5. Frontend geocoding integration in Towns.jsx, Shops.jsx, Overview.jsx.
 */

import fs from 'fs';
import path from 'path';
import assert from 'assert';

console.log('================================================================');
console.log(' JesFi V2.0 — GEOCODING & TOWN MANAGER PROVISIONING TEST SUITE');
console.log('================================================================\n');

let passedAssertions = 0;
let totalAssertions = 0;

function assertTest(condition, message) {
  totalAssertions++;
  if (!condition) {
    console.error(`  FAIL [${totalAssertions}]: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  passedAssertions++;
  console.log(`  PASS [${totalAssertions}]: ${message}`);
}

// -----------------------------------------------------------------------------
// 1. Backend Service & Route Verification
// -----------------------------------------------------------------------------
console.log('Section 1: Backend Geocoding & Admin Provisioning Verification');

const rootDir = process.cwd().endsWith('admin-dashboard') ? path.resolve('..') : process.cwd();

const geocodingServicePath = path.resolve(rootDir, 'backend/src/services/geocodingService.js');
assertTest(fs.existsSync(geocodingServicePath), 'geocodingService.js exists in backend/src/services');

const geocodingServiceContent = fs.readFileSync(geocodingServicePath, 'utf8');
assertTest(geocodingServiceContent.includes('geocodeAddress'), 'geocodingService exports geocodeAddress');
assertTest(geocodingServiceContent.includes('reverseGeocode'), 'geocodingService exports reverseGeocode');
assertTest(geocodingServiceContent.includes('FALLBACK_TOWNS'), 'geocodingService contains regional landmark dictionary');
assertTest(geocodingServiceContent.includes('darrang'), 'geocodingService includes Darrang regional coordinates');
assertTest(geocodingServiceContent.includes('mangaldai'), 'geocodingService includes Mangaldai regional coordinates');
assertTest(geocodingServiceContent.includes('kharupetia'), 'geocodingService includes Kharupetia regional coordinates');
assertTest(geocodingServiceContent.includes('sipajhar'), 'geocodingService includes Sipajhar regional coordinates');

const geocodingRoutePath = path.resolve(rootDir, 'backend/src/routes/geocoding.js');
assertTest(fs.existsSync(geocodingRoutePath), 'geocoding.js route exists in backend/src/routes');

const serverJsPath = path.resolve(rootDir, 'backend/src/server.js');
const serverJsContent = fs.readFileSync(serverJsPath, 'utf8');
assertTest(serverJsContent.includes('/api/geocoding'), 'server.js mounts /api/geocoding endpoint');

const adminRoutesPath = path.resolve(rootDir, 'backend/src/routes/admin.js');
const adminRoutesContent = fs.readFileSync(adminRoutesPath, 'utf8');
assertTest(adminRoutesContent.includes('geocodeAddress'), 'admin.js imports geocodeAddress');
assertTest(adminRoutesContent.includes('manager.email') || adminRoutesContent.includes('managerId'), 'admin.js supports manager provisioning in town creation');
assertTest(adminRoutesContent.includes('bcrypt.hash'), 'admin.js hashes manager password with bcrypt');

const shopRoutesPath = path.resolve(rootDir, 'backend/src/routes/shops.js');
const shopRoutesContent = fs.readFileSync(shopRoutesPath, 'utf8');
assertTest(shopRoutesContent.includes('geocodeAddress'), 'shops.js imports geocodeAddress for shop auto-geocoding');
assertTest(shopRoutesContent.includes('Auto-geocode from address'), 'shops.js has fallback auto-geocoding when coordinates are omitted');

// -----------------------------------------------------------------------------
// 2. Frontend Geocoding API Client & Integration Verification
// -----------------------------------------------------------------------------
console.log('\nSection 2: Frontend Geocoding Integration Verification');

const frontendApiClientPath = path.resolve(rootDir, 'admin-dashboard/src/api/geocoding.js');
assertTest(fs.existsSync(frontendApiClientPath), 'frontend src/api/geocoding.js exists');

const frontendApiClientContent = fs.readFileSync(frontendApiClientPath, 'utf8');
assertTest(frontendApiClientContent.includes('geocodeAddress'), 'frontend client exports geocodeAddress');
assertTest(frontendApiClientContent.includes('reverseGeocode'), 'frontend client exports reverseGeocode');

const townsPagePath = path.resolve(rootDir, 'admin-dashboard/src/pages/admin/Towns.jsx');
const townsPageContent = fs.readFileSync(townsPagePath, 'utf8');
assertTest(townsPageContent.includes('geocodeAddress'), 'Towns.jsx imports geocodeAddress');
assertTest(townsPageContent.includes('handleCalculateLocation'), 'Towns.jsx defines handleCalculateLocation');
assertTest(townsPageContent.includes('registerManagerWithTown'), 'Towns.jsx supports manager provisioning');
assertTest(townsPageContent.includes('createManagerForm'), 'Towns.jsx binds manager registration credentials');
assertTest(!townsPageContent.includes('placeholder="e.g. 75.7804"'), 'Towns.jsx has NO manual longitude input in create modal');
assertTest(!townsPageContent.includes('placeholder="e.g. 11.2588"'), 'Towns.jsx has NO manual latitude input in create modal');

const shopsPagePath = path.resolve(rootDir, 'admin-dashboard/src/pages/shop/Shops.jsx');
const shopsPageContent = fs.readFileSync(shopsPagePath, 'utf8');
assertTest(shopsPageContent.includes('geocodeAddress'), 'Shops.jsx imports geocodeAddress');
assertTest(shopsPageContent.includes('handleGeocodeShopAddress'), 'Shops.jsx defines handleGeocodeShopAddress');
assertTest(shopsPageContent.includes('Verify GPS'), 'Shops.jsx has Verify GPS button');
assertTest(shopsPageContent.includes('Storefront GPS Calibrated'), 'Shops.jsx displays GPS Calibrated badge');

const overviewPagePath = path.resolve(rootDir, 'admin-dashboard/src/pages/shop/Overview.jsx');
const overviewPageContent = fs.readFileSync(overviewPagePath, 'utf8');
assertTest(overviewPageContent.includes('geocodeAddress'), 'Overview.jsx imports geocodeAddress');
assertTest(overviewPageContent.includes('handleGeocodeOverviewShop'), 'Overview.jsx defines handleGeocodeOverviewShop');
assertTest(overviewPageContent.includes('Verify GPS'), 'Overview.jsx has Verify GPS button');

import { pathToFileURL } from 'url';

// -----------------------------------------------------------------------------
// 3. Functional Geocoding Service Execution
// -----------------------------------------------------------------------------
console.log('\nSection 3: Functional Geocoding Service Tests');

const serviceUrl = pathToFileURL(path.resolve(rootDir, 'backend/src/services/geocodingService.js')).href;
const { geocodeAddress, reverseGeocode } = await import(serviceUrl);

const mangaldaiResult = await geocodeAddress('Mangaldai Town Center, Darrang', 'Darrang');
assertTest(mangaldaiResult.success, 'Geocoding Mangaldai succeeds');
assertTest(Number.isFinite(mangaldaiResult.lat) && Number.isFinite(mangaldaiResult.lng), 'Mangaldai returns valid coordinates');
assertTest(mangaldaiResult.lat > 26.0 && mangaldaiResult.lng > 91.0, 'Mangaldai coordinates are within Assam bounds');
console.log(`    Result: ${mangaldaiResult.lat}, ${mangaldaiResult.lng} (${mangaldaiResult.displayName})`);

const kharupetiaResult = await geocodeAddress('Kharupetia Daily Market', 'Darrang');
assertTest(kharupetiaResult.success, 'Geocoding Kharupetia succeeds');
assertTest(kharupetiaResult.lat > 26.0 && kharupetiaResult.lng > 91.0, 'Kharupetia coordinates are within Assam bounds');
console.log(`    Result: ${kharupetiaResult.lat}, ${kharupetiaResult.lng} (${kharupetiaResult.displayName})`);

const reverseResult = await reverseGeocode(26.4385, 92.0354);
assertTest(reverseResult.success, 'Reverse geocoding Darrang coordinates succeeds');
console.log(`    Reverse geocoded: ${reverseResult.displayName}`);

console.log('\n================================================================');
console.log(` ALL ${passedAssertions}/${totalAssertions} VERIFICATION ASSERTIONS PASSED!`);
console.log('================================================================\n');
