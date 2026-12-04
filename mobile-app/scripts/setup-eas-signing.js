/**
 * JesFi Stage 6.2.7C - EAS Keystore Provisioning for Local Debug Builds
 *
 * Downloads the registered EAS production signing keystore for com.jesfi.grocery
 * from EAS and configures local key.properties so that debug builds match the Mappls
 * licensed SHA-256 certificate fingerprint (3D:A8:28:26:CC:A0:C8:B9:34:16:7B:C5:75:A8:CD:DA:13:14:03:CC:C4:7D:71:C6:49:32:9E:0F:EB:16:95:52).
 *
 * Credentials and keystores are saved only locally and are excluded via .gitignore.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

async function setupEasSigning() {
  const projectRoot = path.resolve(__dirname, '..');
  const credentialsDir = path.join(projectRoot, 'credentials');
  const androidAppDir = path.join(projectRoot, 'android', 'app');
  const androidDir = path.join(projectRoot, 'android');

  console.log('[setup-eas-signing] Initializing EAS Session...');
  const SessionManager = require('C:/Users/ASUS/AppData/Roaming/npm/node_modules/eas-cli/build/user/SessionManager').default;
  const { AndroidAppCredentialsQuery } = require('C:/Users/ASUS/AppData/Roaming/npm/node_modules/eas-cli/build/credentials/android/api/graphql/queries/AndroidAppCredentialsQuery');

  const sessionManager = new SessionManager();
  const authInfo = {
    accessToken: sessionManager.getAccessToken(),
    sessionSecret: sessionManager.getSessionSecret(),
  };
  const graphqlClient = sessionManager.getGraphqlClient(authInfo);

  const projectFullName = '@pragyan007/jesfi';
  const androidApplicationIdentifier = 'com.jesfi.grocery';

  console.log(`[setup-eas-signing] Fetching credentials for ${projectFullName} (${androidApplicationIdentifier})...`);
  const appCredentials = await AndroidAppCredentialsQuery.withCommonFieldsByApplicationIdentifierAsync(
    graphqlClient,
    projectFullName,
    { androidApplicationIdentifier }
  );

  const buildCred = appCredentials?.androidAppBuildCredentialsList?.[0];
  const ks = buildCred?.androidKeystore;
  if (!ks || !ks.keystore) {
    throw new Error('No EAS keystore found for ' + androidApplicationIdentifier);
  }

  // Ensure directories exist
  if (!fs.existsSync(credentialsDir)) {
    fs.mkdirSync(credentialsDir, { recursive: true });
  }

  const keystoreBuffer = Buffer.from(ks.keystore, 'base64');
  const keystoreFileName = 'eas-production.keystore';
  const credentialsKeystorePath = path.join(credentialsDir, keystoreFileName);

  fs.writeFileSync(credentialsKeystorePath, keystoreBuffer);
  console.log(`[setup-eas-signing] Keystore written to ${credentialsKeystorePath} (${keystoreBuffer.length} bytes)`);

  if (fs.existsSync(androidAppDir)) {
    const androidAppKeystorePath = path.join(androidAppDir, keystoreFileName);
    fs.writeFileSync(androidAppKeystorePath, keystoreBuffer);
    console.log(`[setup-eas-signing] Keystore copied to ${androidAppKeystorePath}`);
  }

  // Create key.properties content
  const keyPropertiesContent = [
    `# Local signing configuration generated for JesFi Mappls integration`,
    `# DO NOT COMMIT THIS FILE TO GIT`,
    `storeFile=${keystoreFileName}`,
    `storePassword=${ks.keystorePassword}`,
    `keyAlias=${ks.keyAlias}`,
    `keyPassword=${ks.keyPassword || ks.keystorePassword}`,
    ``,
  ].join('\n');

  const credentialsPropertiesPath = path.join(credentialsDir, 'key.properties');
  fs.writeFileSync(credentialsPropertiesPath, keyPropertiesContent, 'utf8');

  if (fs.existsSync(androidDir)) {
    fs.writeFileSync(path.join(androidDir, 'key.properties'), keyPropertiesContent, 'utf8');
  }
  if (fs.existsSync(androidAppDir)) {
    fs.writeFileSync(path.join(androidAppDir, 'key.properties'), keyPropertiesContent, 'utf8');
  }
  console.log('[setup-eas-signing] key.properties written to credentials/ and android/');

  // Verify fingerprint with keytool without exposing password in logs
  try {
    const output = execSync(
      `keytool -list -v -keystore "${credentialsKeystorePath}" -alias "${ks.keyAlias}" -storepass "${ks.keystorePassword}" -keypass "${ks.keyPassword || ks.keystorePassword}"`,
      { encoding: 'utf8' }
    );
    const sha256Match = output.match(/SHA256:\s*([A-F0-9:]+)/i);
    const sha1Match = output.match(/SHA1:\s*([A-F0-9:]+)/i);
    console.log('[setup-eas-signing] Fingerprint verification:');
    console.log('  SHA-1:   ', sha1Match ? sha1Match[1] : 'unknown');
    console.log('  SHA-256: ', sha256Match ? sha256Match[1] : 'unknown');

    const expectedSha256 = '3D:A8:28:26:CC:A0:C8:B9:34:16:7B:C5:75:A8:CD:DA:13:14:03:CC:C4:7D:71:C6:49:32:9E:0F:EB:16:95:52';
    if (sha256Match && sha256Match[1].toUpperCase() === expectedSha256) {
      console.log('[setup-eas-signing] SUCCESS: Keystore SHA-256 exactly matches Mappls registration!');
    } else {
      console.warn('[setup-eas-signing] WARNING: Keystore SHA-256 did not match expected value!');
    }
  } catch (err) {
    console.warn('[setup-eas-signing] Keytool verification failed:', err.message);
  }
}

if (require.main === module) {
  setupEasSigning().catch((err) => {
    console.error('[setup-eas-signing] Failed:', err.message);
    process.exit(1);
  });
}

module.exports = { setupEasSigning };
