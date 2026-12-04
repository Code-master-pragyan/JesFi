/**
 * JesFi - Mappls Routing API HTTP 401 Diagnostic Audit Script
 *
 * Safe diagnostic script to inspect Mappls Advanced Routing API integration.
 * NEVER prints secret keys or full credential URLs.
 */

const path = require('path');
require(path.resolve(__dirname, '../backend/node_modules/dotenv')).config({ path: path.resolve(__dirname, '../backend/.env') });

function sanitizeBody(bodyText) {
  try {
    const parsed = JSON.parse(bodyText);
    return JSON.stringify(parsed, null, 2);
  } catch {
    return bodyText.slice(0, 500);
  }
}

async function runDiagnostics() {
  console.log('==============================================================================');
  console.log(' JesFi — MAPPLS ROUTING API HTTP 401 DIAGNOSTIC AUDIT');
  console.log('==============================================================================\n');

  // Task 2: Verify environment variable loading and precedence
  const restKey = process.env.MAPPLS_REST_API_KEY;
  const clientId = process.env.MAPPLS_CLIENT_ID;
  const clientSecret = process.env.MAPPLS_CLIENT_SECRET;
  const customUrl = process.env.MAPPLS_ROUTING_SERVICE_URL;

  console.log('--- 1. Environment Variable Audit ---');
  console.log('MAPPLS_REST_API_KEY:       ', restKey ? `EXISTS (length: ${restKey.length})` : 'MISSING');
  console.log('MAPPLS_CLIENT_ID:          ', clientId ? `EXISTS (length: ${clientId.length})` : 'MISSING');
  console.log('MAPPLS_CLIENT_SECRET:      ', clientSecret ? `EXISTS (length: ${clientSecret.length})` : 'MISSING');
  console.log('MAPPLS_ROUTING_SERVICE_URL:', customUrl ? `EXISTS (length: ${customUrl.length})` : 'NOT SET');

  // Precedence in existing deliveryPricingService.js:
  // 1. customServiceUrl
  // 2. restKey
  // 3. clientId + clientSecret (OAuth)
  let selectedMethod = 'NONE';
  if (customUrl) selectedMethod = 'CUSTOM_SERVICE_URL';
  else if (restKey) selectedMethod = 'REST_API_KEY';
  else if (clientId && clientSecret) selectedMethod = 'OAUTH2_CLIENT_CREDENTIALS';
  console.log('Active Precedence Selection:', selectedMethod);

  // Sample coordinates: Guwahati shop and customer
  const origin = { lat: 26.1445, lng: 91.7362 };
  const dest = { lat: 26.1550, lng: 91.7450 };
  const coordsStr = `${origin.lng},${origin.lat};${dest.lng},${dest.lat}`;

  console.log('\n--- 2. Request Matrix Testing ---');

  // Test Pattern A: Current backend implementation (restKey in URL path)
  if (restKey) {
    console.log('\n[Pattern A] Current Implementation: REST Key in URL Path');
    const hostname = 'apis.mappls.com';
    const endpoint = `/advancedmaps/v1/<REST_KEY>/route_adv/driving/${coordsStr}`;
    const query = '?geometries=polyline&overview=full&rtype=1';
    console.log(`  Target: https://${hostname}${endpoint}${query}`);

    const actualUrl = `https://${hostname}/advancedmaps/v1/${restKey}/route_adv/driving/${coordsStr}?geometries=polyline&overview=full&rtype=1`;
    try {
      const res = await fetch(actualUrl, { method: 'GET' });
      const text = await res.text();
      console.log(`  HTTP Status: ${res.status} ${res.statusText}`);
      console.log(`  Response Headers:`, {
        'content-type': res.headers.get('content-type'),
        'server': res.headers.get('server')
      });
      console.log(`  Response Body:\n${sanitizeBody(text)}`);
    } catch (err) {
      console.log(`  Fetch Error: ${err.message}`);
    }
  }

  // Test Pattern B: REST Key as access_token query parameter on apis.mappls.com
  if (restKey) {
    console.log('\n[Pattern B] REST Key as access_token query parameter on apis.mappls.com');
    const hostname = 'apis.mappls.com';
    const endpoint = `/advancedmaps/v1/route_adv/driving/${coordsStr}`;
    const query = '?access_token=<REST_KEY>&geometries=polyline&overview=full&rtype=1';
    console.log(`  Target: https://${hostname}${endpoint}${query}`);

    const actualUrl = `https://${hostname}/advancedmaps/v1/route_adv/driving/${coordsStr}?access_token=${encodeURIComponent(restKey)}&geometries=polyline&overview=full&rtype=1`;
    try {
      const res = await fetch(actualUrl, { method: 'GET' });
      const text = await res.text();
      console.log(`  HTTP Status: ${res.status} ${res.statusText}`);
      console.log(`  Response Headers:`, {
        'content-type': res.headers.get('content-type'),
        'server': res.headers.get('server')
      });
      console.log(`  Response Body:\n${sanitizeBody(text)}`);
    } catch (err) {
      console.log(`  Fetch Error: ${err.message}`);
    }
  }

  // Test Pattern C: REST Key as access_token query parameter on route.mappls.com
  if (restKey) {
    console.log('\n[Pattern C] REST Key as access_token query parameter on route.mappls.com (v2 route_adv)');
    const hostname = 'route.mappls.com';
    const endpoint = `/route/direction/route_adv/driving/${coordsStr}`;
    const query = '?access_token=<REST_KEY>&geometries=polyline&overview=full&rtype=1';
    console.log(`  Target: https://${hostname}${endpoint}${query}`);

    const actualUrl = `https://${hostname}/route/direction/route_adv/driving/${coordsStr}?access_token=${encodeURIComponent(restKey)}&geometries=polyline&overview=full&rtype=1`;
    try {
      const res = await fetch(actualUrl, { method: 'GET' });
      const text = await res.text();
      console.log(`  HTTP Status: ${res.status} ${res.statusText}`);
      console.log(`  Response Headers:`, {
        'content-type': res.headers.get('content-type'),
        'server': res.headers.get('server')
      });
      console.log(`  Response Body:\n${sanitizeBody(text)}`);
    } catch (err) {
      console.log(`  Fetch Error: ${err.message}`);
    }
  }

  // Test Pattern D: OAuth2 Outpost Token Request with Client ID & Secret
  if (clientId && clientSecret) {
    console.log('\n[Pattern D] OAuth2 Outpost Token Request');
    console.log('  Target: https://outpost.mappls.com/api/security/oauth/token');
    const params = new URLSearchParams();
    params.append('grant_type', 'client_credentials');
    params.append('client_id', clientId);
    params.append('client_secret', clientSecret);

    try {
      const res = await fetch('https://outpost.mappls.com/api/security/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString()
      });
      const text = await res.text();
      console.log(`  HTTP Status: ${res.status} ${res.statusText}`);
      const data = JSON.parse(text);
      if (data.access_token) {
        console.log(`  OAuth Token Received: YES (token length: ${data.access_token.length}, expires_in: ${data.expires_in})`);

        // Now test using this OAuth Bearer token against routing endpoint
        console.log('\n[Pattern D.2] Querying Routing API with obtained OAuth Bearer token');
        const routeUrl = `https://apis.mappls.com/advancedmaps/v1/route_adv/driving/${coordsStr}?geometries=polyline&overview=full&rtype=1`;
        const routeRes = await fetch(routeUrl, {
          method: 'GET',
          headers: { 'Authorization': `Bearer ${data.access_token}` }
        });
        const routeText = await routeRes.text();
        console.log(`  HTTP Status: ${routeRes.status} ${routeRes.statusText}`);
        console.log(`  Response Body:\n${sanitizeBody(routeText)}`);
      } else {
        console.log(`  Response Body:\n${sanitizeBody(text)}`);
      }
    } catch (err) {
      console.log(`  OAuth Fetch Error: ${err.message}`);
    }
  }

  console.log('\n==============================================================================');
  console.log(' DIAGNOSTIC AUDIT COMPLETED');
  console.log('==============================================================================');
}

runDiagnostics().catch(err => {
  console.error('Fatal diagnostic error:', err.message);
  process.exit(1);
});
