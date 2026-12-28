'use strict';

/**
 * JesFi Render Free Keep-Alive Script
 *
 * Periodically sends a lightweight read-only GET /api/health request to
 * https://api.jesfi.in/api/health so Render Free does not spin down after
 * 15 minutes of inactivity.
 *
 * Usage:
 *   node backend/scripts/keep-render-awake.js           # Continuous (every 10 minutes)
 *   node backend/scripts/keep-render-awake.js --once    # Single wakeup ping and exit
 *   node backend/scripts/keep-render-awake.js --interval-sec=540
 *
 * Zero business logic, database, or environment modifications.
 */

const DEFAULT_HEALTH_URL = 'https://api.jesfi.in/api/health';
const DEFAULT_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes (< Render's 15-min idle sleep)
const REQUEST_TIMEOUT_MS = 25000; // Handles Render cold-start wakeup

function parseArgs(argv = []) {
  const args = new Set(argv);
  const getVal = (prefix) => {
    const hit = argv.find((a) => a.startsWith(prefix));
    return hit ? hit.slice(prefix.length).trim() : '';
  };

  const url = getVal('--url=') || process.env.KEEPALIVE_URL || DEFAULT_HEALTH_URL;
  const secVal = Number(getVal('--interval-sec='));
  const envMs = Number(process.env.KEEPALIVE_INTERVAL_MS);
  const intervalMs = Number.isFinite(secVal) && secVal >= 30
    ? secVal * 1000
    : (Number.isFinite(envMs) && envMs >= 30000 ? envMs : DEFAULT_INTERVAL_MS);

  return {
    once: args.has('--once'),
    url,
    intervalMs
  };
}

async function pingHealth(url) {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { 'User-Agent': 'JesFi-KeepAlive/1.0' },
      signal: controller.signal
    });
    const elapsedMs = Date.now() - startedAt;
    const body = await res.json().catch(() => ({}));
    const ok = res.ok && body?.ok !== false;
    console.log(
      `[${new Date().toISOString()}] KeepAlive ${ok ? 'OK' : 'WARN'} status=${res.status} latency=${elapsedMs}ms db=${body?.status || 'unknown'}`
    );
    return ok;
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    console.error(
      `[${new Date().toISOString()}] KeepAlive ERROR latency=${elapsedMs}ms: ${err?.message || 'Request failed'}`
    );
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const { once, url, intervalMs } = parseArgs(process.argv.slice(2));
  console.log(`[KeepAlive] Target: ${url} | Mode: ${once ? 'once' : `every ${Math.round(intervalMs / 1000)}s`}`);

  const ok = await pingHealth(url);
  if (once) {
    process.exit(ok ? 0 : 1);
  }

  let inFlight = false;
  const timer = setInterval(async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      await pingHealth(url);
    } finally {
      inFlight = false;
    }
  }, intervalMs);

  const shutdown = () => {
    console.log('\n[KeepAlive] Stopping gracefully...');
    clearInterval(timer);
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
