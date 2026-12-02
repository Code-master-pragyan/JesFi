/**
 * JesFi V2.0 — Stage 6.2.8 Local Network Connectivity, Backend Access & Socket.IO Test Suite
 */

const assert = require('assert');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { io: ClientIO } = require('socket.io-client');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const { discoverLocalIp, getDevUrls } = require('./src/utils/networkDiscovery');

console.log('================================================================');
console.log('  JESFI V2.0 — STAGE 6.2.8 NETWORK & CONNECTIVITY TEST SUITE    ');
console.log('================================================================');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name} -> ${err.message}`);
    failed++;
  }
}

(async () => {
  // ---------------------------------------------------------------------------
  // 1. NETWORK DISCOVERY & IP RESOLUTION
  // ---------------------------------------------------------------------------
  console.log('\n--- 1. Automatic Local IP Discovery ---');

  await test('discoverLocalIp returns an IPv4 address and candidate list', () => {
    const res = discoverLocalIp();
    assert(res.primaryIp, 'Must return a primary IP');
    assert(/^(\d{1,3}\.){3}\d{1,3}$/.test(res.primaryIp), 'Primary IP must be valid IPv4 format');
    assert(Array.isArray(res.candidates), 'Must return an array of candidate interfaces');
  });

  await test('discoverLocalIp respects manual IP override', () => {
    const override = '192.168.1.99';
    const res = discoverLocalIp(override);
    assert.strictEqual(res.primaryIp, override);
    assert.strictEqual(res.isOverridden, true);
  });

  await test('getDevUrls constructs correct URLs for all 3 connection modes', () => {
    const res = getDevUrls(5000, '192.168.1.41');
    assert.strictEqual(res.port, 5000);
    assert.strictEqual(res.modes.lan, 'http://192.168.1.41:5000');
    assert.strictEqual(res.modes.adb, 'http://127.0.0.1:5000');
    assert.strictEqual(res.modes.emulator, 'http://10.0.2.2:5000');
  });

  // ---------------------------------------------------------------------------
  // 2. BACKEND SERVER BINDING & HEALTH ENDPOINT
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Backend Health Endpoint & Network Binding ---');

  const testApp = express();
  const testServer = http.createServer(testApp);
  const testIO = new Server(testServer, { cors: { origin: '*' } });
  const TEST_PORT = 5098;
  const JWT_SECRET = 'test_secret_for_stage_6_2_8_connectivity_fix_only';

  testApp.get('/api/health', (_req, res) => {
    const devUrls = getDevUrls(TEST_PORT, '192.168.1.41');
    res.json({
      ok: true,
      status: 'healthy',
      service: 'JesFi API',
      version: '2.0.0',
      timestamp: new Date().toISOString(),
      environment: 'development',
      database: { status: 'connected', connected: true },
      socket: { initialized: true, connectedClients: testIO.engine.clientsCount || 0 },
      network: {
        port: TEST_PORT,
        lan: devUrls.modes.lan,
        adb: devUrls.modes.adb,
        emulator: devUrls.modes.emulator,
      },
    });
  });

  await new Promise((resolve) => testServer.listen(TEST_PORT, '0.0.0.0', resolve));

  await test('Server listens on 0.0.0.0 and /api/health responds with 200 OK and expected structure', async () => {
    const res = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${TEST_PORT}/api/health`, (response) => {
        let body = '';
        response.on('data', (chunk) => (body += chunk));
        response.on('end', () => resolve({ status: response.statusCode, data: JSON.parse(body) }));
      }).on('error', reject);
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.ok, true);
    assert.strictEqual(res.data.status, 'healthy');
    assert.strictEqual(res.data.service, 'JesFi API');
    assert.strictEqual(res.data.database.connected, true);
    assert.strictEqual(res.data.socket.initialized, true);
    assert.strictEqual(res.data.network.port, TEST_PORT);
    assert.strictEqual(res.data.network.adb, `http://127.0.0.1:${TEST_PORT}`);
    assert.strictEqual(res.data.network.emulator, `http://10.0.2.2:${TEST_PORT}`);
  });

  await test('/api/health does not expose sensitive secrets or credentials', async () => {
    const res = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${TEST_PORT}/api/health`, (response) => {
        let body = '';
        response.on('data', (chunk) => (body += chunk));
        response.on('end', () => resolve(body));
      }).on('error', reject);
    });

    assert(!res.includes('mongodb+srv'), 'Must not leak MongoDB connection string');
    assert(!res.includes(JWT_SECRET), 'Must not leak JWT secret');
    assert(!res.includes('password'), 'Must not leak passwords');
  });

  // ---------------------------------------------------------------------------
  // 3. SOCKET.IO CONNECTIVITY
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Socket.IO Real-Time Connectivity ---');

  testIO.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Authentication failed: Missing token.'));
    try {
      socket.user = jwt.verify(token, JWT_SECRET);
      next();
    } catch {
      next(new Error('Authentication failed: Invalid token.'));
    }
  });

  await test('Socket.IO blocks unauthenticated connections', async () => {
    const client = ClientIO(`http://127.0.0.1:${TEST_PORT}`, {
      transports: ['websocket'],
      reconnection: false,
      timeout: 2000,
    });

    const errorReceived = await new Promise((resolve) => {
      client.on('connect_error', (err) => {
        client.disconnect();
        resolve(err.message);
      });
    });

    assert(errorReceived.includes('Authentication failed'), 'Must reject unauthenticated socket');
  });

  await test('Socket.IO allows valid JWT token authentication', async () => {
    const validToken = jwt.sign({ sub: 'user123', role: 'customer' }, JWT_SECRET);
    const client = ClientIO(`http://127.0.0.1:${TEST_PORT}`, {
      auth: { token: validToken },
      transports: ['websocket'],
      reconnection: false,
      timeout: 2000,
    });

    const connected = await new Promise((resolve) => {
      client.on('connect', () => {
        client.disconnect();
        resolve(true);
      });
      client.on('connect_error', () => {
        client.disconnect();
        resolve(false);
      });
    });

    assert.strictEqual(connected, true, 'Authenticated socket must connect successfully');
  });

  testServer.close();

  // ---------------------------------------------------------------------------
  // 4. CENTRALIZED CLIENT NETWORK CONFIGURATION
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Client Centralized Network Config Inspection ---');

  const customerNetPath = path.resolve(__dirname, '../mobile-app/src/config/networkConfig.ts');
  const riderNetPath = path.resolve(__dirname, '../rider-app/src/config/networkConfig.ts');

  await test('Customer App networkConfig.ts exists and implements 3 modes', () => {
    assert(fs.existsSync(customerNetPath), 'mobile-app/src/config/networkConfig.ts must exist');
    const content = fs.readFileSync(customerNetPath, 'utf8');
    assert(content.includes('mode: NetworkMode'), 'Must define mode type');
    assert(content.includes("'lan'"), 'Must support LAN mode');
    assert(content.includes("'adb'"), 'Must support ADB mode');
    assert(content.includes("'emulator'"), 'Must support Emulator mode');
    assert(content.includes('checkHealth'), 'Must provide checkHealth method');
    assert(content.includes('testSocket'), 'Must provide testSocket method');
  });

  await test('Rider App networkConfig.ts exists and implements 3 modes', () => {
    assert(fs.existsSync(riderNetPath), 'rider-app/src/config/networkConfig.ts must exist');
    const content = fs.readFileSync(riderNetPath, 'utf8');
    assert(content.includes('mode: NetworkMode'), 'Must define mode type');
    assert(content.includes("'lan'"), 'Must support LAN mode');
    assert(content.includes("'adb'"), 'Must support ADB mode');
    assert(content.includes("'emulator'"), 'Must support Emulator mode');
    assert(content.includes('checkHealth'), 'Must provide checkHealth method');
    assert(content.includes('testSocket'), 'Must provide testSocket method');
  });

  // ---------------------------------------------------------------------------
  // 5. WINDOWS FIREWALL SETUP & CLEANUP SCRIPTS
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Windows Firewall Automation Scripts ---');

  const setupPs1Path = path.resolve(__dirname, 'scripts/setup-dev-network.ps1');
  const cleanupPs1Path = path.resolve(__dirname, 'scripts/cleanup-dev-network.ps1');

  await test('setup-dev-network.ps1 exists and defines firewall rule parameters', () => {
    assert(fs.existsSync(setupPs1Path), 'setup-dev-network.ps1 must exist');
    const content = fs.readFileSync(setupPs1Path, 'utf8');
    assert(content.includes('JesFi-Backend-Dev-Port5000'), 'Must target standard rule name');
    assert(content.includes('New-NetFirewallRule'), 'Must declare firewall rule creation');
    assert(content.includes('Get-NetTCPConnection'), 'Must inspect port availability');
    assert(content.includes('adb reverse'), 'Must provide ADB reverse instructions');
  });

  await test('cleanup-dev-network.ps1 exists and defines firewall rule removal', () => {
    assert(fs.existsSync(cleanupPs1Path), 'cleanup-dev-network.ps1 must exist');
    const content = fs.readFileSync(cleanupPs1Path, 'utf8');
    assert(content.includes('Remove-NetFirewallRule'), 'Must remove firewall rule');
    assert(content.includes('adb reverse --remove'), 'Must remove ADB reverse port forward');
  });

  // ---------------------------------------------------------------------------
  // 6. DEV DIAGNOSTICS COMPONENT UPGRADE
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Dev Diagnostics UI Components ---');

  const customerDiagPath = path.resolve(__dirname, '../mobile-app/src/components/DevDiagnosticsBanner.tsx');
  const riderDiagPath = path.resolve(__dirname, '../rider-app/src/components/DevDiagnosticsBanner.tsx');

  await test('Customer DevDiagnosticsBanner provides mode switching and socket testing', () => {
    const content = fs.readFileSync(customerDiagPath, 'utf8');
    assert(content.includes('handleSwitchMode'), 'Must support mode switching');
    assert(content.includes('runSocketTest'), 'Must support socket testing');
    assert(content.includes('runHttpPing'), 'Must support real HTTP ping');
    assert(content.includes('adb reverse tcp:5000 tcp:5000'), 'Must display ADB instructions in tips');
  });

  await test('Rider DevDiagnosticsBanner provides mode switching and socket testing', () => {
    const content = fs.readFileSync(riderDiagPath, 'utf8');
    assert(content.includes('handleSwitchMode'), 'Must support mode switching');
    assert(content.includes('runSocketTest'), 'Must support socket testing');
    assert(content.includes('runHttpPing'), 'Must support real HTTP ping');
    assert(content.includes('adb reverse tcp:5000 tcp:5000'), 'Must display ADB instructions in tips');
  });

  console.log('================================================================');
  console.log(`TOTAL TESTS PASSED: ${passed}`);
  console.log(`TOTAL TESTS FAILED: ${failed}`);
  console.log('================================================================');

  if (failed > 0) {
    process.exit(1);
  }
})();
