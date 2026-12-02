/**
 * JesFi Hyperlocal Delivery Platform
 * Automatic Local Network Discovery & Connection Mode Resolver (Stage 6.2.8)
 */

const os = require('os');

// Subnets reserved for private local area networks
const PRIVATE_IPV4_PATTERNS = [
  /^192\.168\./,
  /^10\./,
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
];

// Adapter name patterns that represent virtual, VPN, or bridge interfaces
const IGNORED_ADAPTER_PATTERNS = [
  /loopback/i,
  /docker/i,
  /vethernet/i,
  /wsl/i,
  /vmware/i,
  /virtualbox/i,
  /vbox/i,
  /local area connection\*/i,
  /wi-fi direct/i,
  /teredo/i,
  /isatap/i,
  /bluetooth/i,
];

/**
 * Discovers the active physical local IPv4 address of the host machine.
 *
 * @param {string} [overrideIp] - Optional manual override IP (e.g. from process.env.DEV_HOST_IP)
 * @returns {{
 *   primaryIp: string,
 *   candidates: Array<{ name: string, address: string, netmask: string, isPrivate: boolean }>,
 *   isOverridden: boolean
 * }}
 */
function discoverLocalIp(overrideIp) {
  if (overrideIp && typeof overrideIp === 'string' && overrideIp.trim()) {
    const cleanOverride = overrideIp.trim();
    return {
      primaryIp: cleanOverride,
      candidates: [{ name: 'manual_override', address: cleanOverride, netmask: '255.255.255.255', isPrivate: true }],
      isOverridden: true,
    };
  }

  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;

    // Check if adapter name matches virtual/ignored list
    const isIgnoredAdapter = IGNORED_ADAPTER_PATTERNS.some((p) => p.test(name));
    if (isIgnoredAdapter) continue;

    for (const addr of addrs) {
      // Must be IPv4, non-internal, and not a link-local (169.254.x.x) address
      if (
        (addr.family === 'IPv4' || addr.family === 4) &&
        !addr.internal &&
        !addr.address.startsWith('169.254.') &&
        addr.address !== '0.0.0.0'
      ) {
        const isPrivate = PRIVATE_IPV4_PATTERNS.some((p) => p.test(addr.address));
        candidates.push({
          name,
          address: addr.address,
          netmask: addr.netmask,
          isPrivate,
        });
      }
    }
  }

  // Prioritize adapters named Wi-Fi or Ethernet on private subnets
  const priorityAdapter = candidates.find(
    (c) => /wi-fi|wifi|wireless|wlan|ethernet|eth/i.test(c.name) && c.isPrivate
  );

  const fallbackPrivate = candidates.find((c) => c.isPrivate);
  const primaryIp = priorityAdapter?.address || fallbackPrivate?.address || candidates[0]?.address || '127.0.0.1';

  return {
    primaryIp,
    candidates,
    isOverridden: false,
  };
}

/**
 * Resolves standard development connection URLs for all three supported modes.
 *
 * @param {number|string} port
 * @param {string} [overrideIp]
 */
function getDevUrls(port = 5000, overrideIp) {
  const { primaryIp, isOverridden, candidates } = discoverLocalIp(overrideIp);

  return {
    primaryIp,
    isOverridden,
    candidates,
    port: Number(port),
    modes: {
      lan: `http://${primaryIp}:${port}`,
      adb: `http://127.0.0.1:${port}`,
      emulator: `http://10.0.2.2:${port}`,
    },
  };
}

/**
 * Prints a clean, actionable networking banner on server startup.
 *
 * @param {number|string} port
 * @param {string} [overrideIp]
 */
function printNetworkBanner(port = 5000, overrideIp) {
  const { primaryIp, isOverridden, modes } = getDevUrls(port, overrideIp);

  console.log('================================================================');
  console.log('              JESFI V2.0 — LOCAL NETWORK CONFIGURATION          ');
  console.log('================================================================');
  console.log(`[JesFi Network] Primary LAN IP : ${primaryIp}${isOverridden ? ' (Manual Override)' : ''}`);
  console.log(`[JesFi Network] MODE A (LAN)   : ${modes.lan}  <-- Wi-Fi Testing`);
  console.log(`[JesFi Network] MODE B (ADB)   : ${modes.adb}  <-- USB Cable (via: adb reverse tcp:${port} tcp:${port})`);
  console.log(`[JesFi Network] MODE C (EMU)   : ${modes.emulator}  <-- Android Studio Emulator`);
  console.log('----------------------------------------------------------------');
  console.log(`[JesFi Network] Socket.IO Endpoint: ${modes.lan} (Transports: websocket, polling)`);
  console.log('================================================================');
}

module.exports = {
  discoverLocalIp,
  getDevUrls,
  printNetworkBanner,
};
