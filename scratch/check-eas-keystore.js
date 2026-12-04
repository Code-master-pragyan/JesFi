const SessionManager = require('C:/Users/ASUS/AppData/Roaming/npm/node_modules/eas-cli/build/user/SessionManager').default;
const { AndroidAppCredentialsQuery } = require('C:/Users/ASUS/AppData/Roaming/npm/node_modules/eas-cli/build/credentials/android/api/graphql/queries/AndroidAppCredentialsQuery');

async function main() {
  const sessionManager = new SessionManager();
  const authInfo = {
    accessToken: sessionManager.getAccessToken(),
    sessionSecret: sessionManager.getSessionSecret(),
  };
  const graphqlClient = sessionManager.getGraphqlClient(authInfo);

  const projectFullName = '@pragyan007/jesfi';
  const androidApplicationIdentifier = 'com.jesfi.grocery';

  console.log(`Querying EAS credentials for ${projectFullName} (${androidApplicationIdentifier})...`);
  const appCredentials = await AndroidAppCredentialsQuery.withCommonFieldsByApplicationIdentifierAsync(
    graphqlClient,
    projectFullName,
    { androidApplicationIdentifier }
  );

  if (!appCredentials) {
    console.log('No Android app credentials found on EAS.');
    return;
  }

  console.log('App Credentials ID:', appCredentials.id);
  console.log('Application Identifier:', appCredentials.applicationIdentifier);

  if (appCredentials.androidAppBuildCredentialsList) {
    for (const buildCred of appCredentials.androidAppBuildCredentialsList) {
      console.log(`\n--- Build Credential: ${buildCred.name || '(unnamed)'} (isDefault: ${buildCred.isDefault}) ---`);
      if (buildCred.androidKeystore) {
        const ks = buildCred.androidKeystore;
        console.log('Keystore ID:', ks.id);
        console.log('Key Alias:', ks.keyAlias);
        console.log('Type:', ks.type);
        console.log('Created At:', ks.createdAt);
        console.log('Updated At:', ks.updatedAt);
        console.log('MD5 Fingerprint:', ks.md5CertificateFingerprint);
        console.log('SHA1 Fingerprint:', ks.sha1CertificateFingerprint);
        console.log('SHA256 Fingerprint:', ks.sha256CertificateFingerprint);
      } else {
        console.log('No Android Keystore attached to this build credential.');
      }
    }
  }
}

main().catch(err => {
  console.error('Error querying EAS credentials:', err.message);
  process.exit(1);
});
