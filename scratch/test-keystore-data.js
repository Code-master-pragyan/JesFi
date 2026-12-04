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

  const appCredentials = await AndroidAppCredentialsQuery.withCommonFieldsByApplicationIdentifierAsync(
    graphqlClient,
    projectFullName,
    { androidApplicationIdentifier }
  );

  const buildCred = appCredentials?.androidAppBuildCredentialsList?.[0];
  const ks = buildCred?.androidKeystore;
  if (!ks) {
    console.log('No keystore found');
    return;
  }

  console.log('Keystore base64 length:', ks.keystore ? ks.keystore.length : 0);
  console.log('Keystore type:', ks.type);
  console.log('Key Alias:', ks.keyAlias);
  console.log('Has keystorePassword:', !!ks.keystorePassword);
  console.log('Has keyPassword:', !!ks.keyPassword);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
