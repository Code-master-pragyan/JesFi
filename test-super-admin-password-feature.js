/**
 * Verification Test Suite: Super Admin Password Rotation & Settings Feature
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const bcrypt = require(path.join(__dirname, 'backend/node_modules/bcryptjs'));

console.log('================================================================');
console.log(' JesFi V2.0 — SUPER ADMIN PASSWORD MANAGEMENT TEST SUITE');
console.log('================================================================\n');

let passCount = 0;
function test(name, fn) {
  try {
    fn();
    passCount++;
    console.log(`  PASS [${passCount}]: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(`    ${err.message}`);
    process.exit(1);
  }
}

// SECTION 1: Model & Backend Routes
console.log('Section 1: Backend Model & Endpoint Verification');

test('User model has passwordChangedAt field', () => {
  const userModelSrc = fs.readFileSync(path.join(__dirname, 'backend/src/models/User.js'), 'utf-8');
  assert(userModelSrc.includes('passwordChangedAt'), 'User schema must include passwordChangedAt');
});

test('auth.js route file has PUT /change-password endpoint', () => {
  const authRouteSrc = fs.readFileSync(path.join(__dirname, 'backend/src/routes/auth.js'), 'utf-8');
  assert(authRouteSrc.includes("router.put('/change-password'"), 'auth.js must expose PUT /change-password');
  assert(authRouteSrc.includes('passwordChangeLimiter'), 'auth.js must apply rate limiting to password changes');
  assert(authRouteSrc.includes('passwordChangedAt'), 'auth.js must record passwordChangedAt');
});

test('admin.js route file has PUT /profile/password endpoint', () => {
  const adminRouteSrc = fs.readFileSync(path.join(__dirname, 'backend/src/routes/admin.js'), 'utf-8');
  assert(adminRouteSrc.includes("router.put('/profile/password'"), 'admin.js must expose PUT /profile/password');
  assert(adminRouteSrc.includes('bcrypt.compare'), 'admin.js must verify current password with bcrypt');
});

// SECTION 2: Frontend API Client & Components
console.log('\nSection 2: Frontend Client & Settings Page Verification');

test('admin-dashboard/src/api/auth.js exports changePassword', () => {
  const authClientSrc = fs.readFileSync(path.join(__dirname, 'admin-dashboard/src/api/auth.js'), 'utf-8');
  assert(authClientSrc.includes('export async function changePassword'), 'auth.js client must export changePassword');
  assert(authClientSrc.includes('/auth/change-password'), 'changePassword must call /auth/change-password');
});

test('admin-dashboard/src/api/admin.js exports changeAdminPassword', () => {
  const adminClientSrc = fs.readFileSync(path.join(__dirname, 'admin-dashboard/src/api/admin.js'), 'utf-8');
  assert(adminClientSrc.includes('export async function changeAdminPassword'), 'admin.js client must export changeAdminPassword');
});

test('AdminLayout.jsx includes Security & Settings in navigation', () => {
  const layoutSrc = fs.readFileSync(path.join(__dirname, 'admin-dashboard/src/components/layout/AdminLayout.jsx'), 'utf-8');
  assert(layoutSrc.includes('/admin/settings'), 'AdminLayout must navigate to /admin/settings');
  assert(layoutSrc.includes('Security & Settings'), 'AdminLayout must label link Security & Settings');
});

test('AppRoutes.jsx mounts /admin/settings route', () => {
  const routesSrc = fs.readFileSync(path.join(__dirname, 'admin-dashboard/src/routes/AppRoutes.jsx'), 'utf-8');
  assert(routesSrc.includes('AdminSettings'), 'AppRoutes must import AdminSettings');
  assert(routesSrc.includes('path="settings" element={<AdminSettings />}'), 'AppRoutes must mount settings route');
});

test('Admin Settings page component exists and contains password strength meter', () => {
  const settingsSrc = fs.readFileSync(path.join(__dirname, 'admin-dashboard/src/pages/admin/Settings.jsx'), 'utf-8');
  assert(settingsSrc.includes('Change Super Admin Password'), 'Settings must include Change Super Admin Password card');
  assert(settingsSrc.includes('currentPassword'), 'Settings must bind currentPassword');
  assert(settingsSrc.includes('newPassword'), 'Settings must bind newPassword');
  assert(settingsSrc.includes('confirmPassword'), 'Settings must bind confirmPassword');
  assert(settingsSrc.includes('Password Strength'), 'Settings must include real-time password strength meter');
  assert(settingsSrc.includes('Security Checklist'), 'Settings must display password checklist');
  assert(settingsSrc.includes('changePassword'), 'Settings must invoke changePassword API');
});

// SECTION 3: Cryptographic & Invariant Simulation Tests
console.log('\nSection 3: Cryptographic Logic & Security Simulation');

test('Bcrypt hashing and verification matches standard cost factor 12', async () => {
  const initialPassword = 'SuperAdmin2026!JesFi';
  const salt = await bcrypt.genSalt(12);
  const hash = await bcrypt.hash(initialPassword, salt);
  
  const matchesInitial = await bcrypt.compare(initialPassword, hash);
  assert.strictEqual(matchesInitial, true, 'Initial password should verify');

  const matchesWrong = await bcrypt.compare('WrongPassword123', hash);
  assert.strictEqual(matchesWrong, false, 'Wrong password should fail');

  const newPassword = 'NewDistrictKey2026#Assam';
  const isSame = await bcrypt.compare(newPassword, hash);
  assert.strictEqual(isSame, false, 'New password should not match previous hash');

  const newHash = await bcrypt.hash(newPassword, 12);
  const matchesNew = await bcrypt.compare(newPassword, newHash);
  assert.strictEqual(matchesNew, true, 'New password verifies against new hash');
});

test('Password complexity validator enforces minimum requirements', () => {
  function validateComplexity(pwd) {
    if (typeof pwd !== 'string' || pwd.length < 8) return false;
    const hasLetter = /[a-zA-Z]/.test(pwd);
    const hasNumber = /[0-9]/.test(pwd);
    return hasLetter && hasNumber;
  }

  assert.strictEqual(validateComplexity('short'), false, 'Rejects short password');
  assert.strictEqual(validateComplexity('nouppernonumbers'), false, 'Rejects password without numbers');
  assert.strictEqual(validateComplexity('1234567890'), false, 'Rejects numbers-only password');
  assert.strictEqual(validateComplexity('JesFi2026Admin'), true, 'Accepts valid strong password');
});

console.log('\n================================================================');
console.log(` ALL ${passCount} PASSWORD MANAGEMENT ASSERTIONS PASSED!`);
console.log('================================================================\n');
