/**
 * JesFi Stage 6.2.7C Verification Test Suite
 * Mappls Invalid Configuration Runtime Fix & Keystore Signing Integrity
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  PASS: ${message}`);
    passed++;
  } else {
    console.error(`  FAIL: ${message}`);
    failed++;
  }
}

console.log('==============================================================================');
console.log(' JesFi V2.0 — STAGE 6.2.7C MAPPLS INVALID CONFIGURATION FIX TEST SUITE');
console.log('==============================================================================\n');

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, '..');

// 1. Package Name Integrity
const appJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'app.json'), 'utf8'));
assert(appJson.expo.android.package === 'com.jesfi.grocery', 'app.json android package is strictly com.jesfi.grocery');

// 2. Mappls Binary License Files Integrity
const mapplsDir = path.join(projectRoot, 'mappls', 'android');
const confPath = path.join(mapplsDir, 'app1795156535721i1870528295.a.conf');
const olfPath = path.join(mapplsDir, 'app1795156535721i1870528295.a.olf');
assert(fs.existsSync(confPath) && fs.statSync(confPath).size === 2080, 'Original .a.conf binary file is intact (2080 bytes)');
assert(fs.existsSync(olfPath) && fs.statSync(olfPath).size === 256, 'Original .a.olf binary file is intact (256 bytes)');

// 3. Staged License Files in android/app
const stagedConf = path.join(projectRoot, 'android', 'app', 'app1795156535721i1870528295.a.conf');
const stagedOlf = path.join(projectRoot, 'android', 'app', 'app1795156535721i1870528295.a.olf');
assert(fs.existsSync(stagedConf) && fs.statSync(stagedConf).size === 2080, 'Staged .a.conf exists in android/app/ (2080 bytes)');
assert(fs.existsSync(stagedOlf) && fs.statSync(stagedOlf).size === 256, 'Staged .a.olf exists in android/app/ (256 bytes)');

// 4. Gitignore exclusions for signing credentials
const rootGitignore = fs.readFileSync(path.join(repoRoot, '.gitignore'), 'utf8');
assert(rootGitignore.includes('*.keystore') && rootGitignore.includes('*.jks') && rootGitignore.includes('key.properties'), 'Root .gitignore strictly excludes *.keystore, *.jks, and key.properties');

const mobileGitignore = fs.readFileSync(path.join(projectRoot, '.gitignore'), 'utf8');
assert(mobileGitignore.includes('*.keystore') && mobileGitignore.includes('credentials/') && mobileGitignore.includes('key.properties'), 'mobile-app/.gitignore strictly excludes keystores, credentials, and key.properties');

// 5. Setup Script & package.json registration
const setupScriptPath = path.join(projectRoot, 'scripts', 'setup-eas-signing.js');
assert(fs.existsSync(setupScriptPath), 'scripts/setup-eas-signing.js exists');

const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
assert(packageJson.scripts['eas:setup-signing'] === 'node scripts/setup-eas-signing.js', 'package.json includes eas:setup-signing script');

// 6. Local Credentials & Keystore Presence
const credKeystore = path.join(projectRoot, 'credentials', 'eas-production.keystore');
const credProps = path.join(projectRoot, 'credentials', 'key.properties');
assert(fs.existsSync(credKeystore) && fs.statSync(credKeystore).size > 0, 'credentials/eas-production.keystore exists and is non-empty');
assert(fs.existsSync(credProps) && fs.readFileSync(credProps, 'utf8').includes('storeFile=eas-production.keystore'), 'credentials/key.properties defines storeFile=eas-production.keystore');

// 7. android/app build.gradle custom signing configuration
const appBuildGradle = fs.readFileSync(path.join(projectRoot, 'android', 'app', 'build.gradle'), 'utf8');
assert(appBuildGradle.includes('keyPropertiesFile') && appBuildGradle.includes('storeFile file(keyProperties[\'storeFile\'])'), 'android/app/build.gradle dynamically loads signingConfig from key.properties');

// 8. withMappls.js Config Plugin includes withAppBuildGradle and credential staging
const withMapplsSrc = fs.readFileSync(path.join(projectRoot, 'plugins', 'withMappls.js'), 'utf8');
assert(withMapplsSrc.includes('withAppBuildGradle') && withMapplsSrc.includes('withMapplsAppGradle'), 'withMappls.js plugin implements withAppBuildGradle for repeatable prebuild');
assert(withMapplsSrc.includes('eas-production.keystore') && withMapplsSrc.includes('key.properties'), 'withMappls.js plugin stages signing credentials in withDangerousMod');

// 9. Built APK Verification
const apkPath = path.join(projectRoot, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
assert(fs.existsSync(apkPath) && fs.statSync(apkPath).size > 100000000, 'Rebuilt debug APK exists (>100MB)');

// 10. APK Signing Fingerprint Verification via apksigner
const EXPECTED_SHA256 = '3da82826cca0c8b934167bc575a8cdda131403ccc47d71c649329e0feb169552';
const apksignerPath = 'C:\\Users\\ASUS\\AppData\\Local\\Android\\Sdk\\build-tools\\36.0.0\\apksigner.bat';

if (fs.existsSync(apksignerPath)) {
  try {
    const certOut = execSync(`"${apksignerPath}" verify --print-certs "${apkPath}"`, { encoding: 'utf8' });
    const match = certOut.match(/SHA-256 digest:\s*([a-f0-9]+)/i);
    const actualDigest = match ? match[1].toLowerCase() : '';
    assert(actualDigest === EXPECTED_SHA256, `APK signing SHA-256 matches registered EAS production fingerprint (${EXPECTED_SHA256})`);
    assert(actualDigest !== 'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c', 'APK is no longer signed with mismatched default debug keystore (fac61745...)');
  } catch (err) {
    assert(false, `apksigner verification threw error: ${err.message}`);
  }
} else {
  console.log('  SKIP: apksigner not found at path');
}

// 11. Packaged Mappls files inside APK
try {
  const jarOut = execSync(`jar tf "${apkPath}"`, { encoding: 'utf8' });
  assert(jarOut.includes('assets/mappls-conf.txt'), 'APK packages assets/mappls-conf.txt');
  assert(jarOut.includes('lib/x86_64/libmappls-gl.so'), 'APK packages native libmappls-gl.so');
  assert(jarOut.includes('lib/x86_64/libmappls-core-native-lib.so'), 'APK packages native libmappls-core-native-lib.so');
  assert(jarOut.includes('lib/x86_64/libmappls-lms-native-lib.so'), 'APK packages native libmappls-lms-native-lib.so');
} catch (err) {
  assert(false, `APK inspection threw error: ${err.message}`);
}

console.log('\n==============================================================================');
console.log(` RESULTS: ${passed} PASSED, ${failed} FAILED (Total Tests: ${passed + failed})`);
if (failed === 0) {
  console.log(' All Stage 6.2.7C Mappls Invalid Configuration Fix scenarios verified!');
} else {
  console.log(' Some tests failed. Please review the errors above.');
}
console.log('==============================================================================');

process.exit(failed === 0 ? 0 : 1);
