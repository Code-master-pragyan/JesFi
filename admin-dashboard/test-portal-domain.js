import assert from 'node:assert/strict';
import {
  getRequiredRoleForHost,
  isRoleAllowedOnHost,
  getPortalInfoForRole,
} from './src/utils/portalDomain.js';

const tests = [
  ['admin.jesfi.in requires super_admin', () => {
    assert.equal(getRequiredRoleForHost('admin.jesfi.in'), 'super_admin');
    assert.equal(isRoleAllowedOnHost('super_admin', 'admin.jesfi.in'), true);
    assert.equal(isRoleAllowedOnHost('shop_manager', 'admin.jesfi.in'), false);
  }],
  ['manager.jesfi.in requires shop_manager', () => {
    assert.equal(getRequiredRoleForHost('manager.jesfi.in'), 'shop_manager');
    assert.equal(isRoleAllowedOnHost('shop_manager', 'manager.jesfi.in'), true);
    assert.equal(isRoleAllowedOnHost('super_admin', 'manager.jesfi.in'), false);
  }],
  ['localhost and 127.0.0.1 allow both roles', () => {
    for (const host of ['localhost', '127.0.0.1', '192.168.1.37']) {
      assert.equal(getRequiredRoleForHost(host), null);
      assert.equal(isRoleAllowedOnHost('super_admin', host), true);
      assert.equal(isRoleAllowedOnHost('shop_manager', host), true);
    }
  }],
  ['getPortalInfoForRole returns exact production login URLs', () => {
    assert.equal(getPortalInfoForRole('super_admin').loginUrl, 'https://admin.jesfi.in/login');
    assert.equal(getPortalInfoForRole('shop_manager').loginUrl, 'https://manager.jesfi.in/login');
  }],
];

let failed = 0;
for (const [name, fn] of tests) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}: ${err.message}`);
    failed++;
  }
}
process.exit(failed > 0 ? 1 : 0);
