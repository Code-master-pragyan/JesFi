const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const SessionManager = require('C:/Users/ASUS/AppData/Roaming/npm/node_modules/eas-cli/build/user/SessionManager').default;
const { AndroidAppCredentialsQuery } = require('C:/Users/ASUS/AppData/Roaming/npm/node_modules/eas-cli/build/credentials/android/api/graphql/queries/AndroidAppCredentialsQuery');

async function main() {
  const sessionManager = new SessionManager();
  const authInfo = {
    accessToken: sessionManager.getAccessToken(),
    sessionSecret: sessionManager.getSessionSecret(),
  };
  const graphqlClient = sessionManager.getGraphqlClient(authInfo);

  const appCredentials = await AndroidAppCredentialsQuery.withCommonFieldsByApplicationIdentifierAsync(
    graphqlClient,
    '@pragyan007/jesfi',
    { androidApplicationIdentifier: 'com.jesfi.grocery' }
  );

  const buildCred = appCredentials?.androidAppBuildCredentialsList?.[0];
  const ks = buildCred?.androidKeystore;
  if (!ks) throw new Error('No keystore');

  const buf = Buffer.from(ks.keystore, 'base64');
  const tempPath = path.join(__dirname, 'temp-eas.keystore');
  fs.writeFileSync(tempPath, buf);

  console.log('Saved temp-eas.keystore. Size:', buf.length);

  // Run keytool to verify fingerprint without echoing passwords to console
  const out = execSync(`keytool -list -v -keystore "${tempPath}" -alias "${ks.keyAlias}" -storepass "${ks.keystorePassword}" -keypass "${ks.keyPassword}"`, { encoding: 'utf8' });
  const sha256Line = out.split('\n').find(l => l.includes('SHA256:'));
  console.log('Verified local decoded keystore fingerprint:', sha256Line ? sha256Line.trim() : 'Not found');
  
  // Clean up temp file
  fs.unlinkSync(tempPath);
  console.log('Temporary verification file deleted.');
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
