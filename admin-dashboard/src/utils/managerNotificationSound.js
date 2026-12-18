/**
 * Cross-browser (Desktop & Mobile Chrome/Safari) Manager Order Notification Sound.
 * Uses a singleton AudioContext unlocked on first user gesture, plus 60s orderId deduplication.
 */

const SOUND_PREF_KEY = 'jesfi_manager_sound_enabled';
const recentAlertedOrders = new Map();
const ALERT_DEDUPE_TTL_MS = 60 * 1000;

let sharedCtx = null;
let audioUnlocked = false;
const unlockListeners = new Set();

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctx();
  }
  return sharedCtx;
}

function notifyUnlockChange() {
  unlockListeners.forEach((fn) => {
    try {
      fn(audioUnlocked);
    } catch {}
  });
}

export function isSoundEnabled() {
  try {
    const val = localStorage.getItem(SOUND_PREF_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled) {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {}
}

export function isAudioUnlocked() {
  const ctx = sharedCtx;
  if (ctx && ctx.state === 'running') {
    audioUnlocked = true;
  }
  return audioUnlocked;
}

export function subscribeAudioUnlock(fn) {
  unlockListeners.add(fn);
  fn(isAudioUnlocked());
  return () => unlockListeners.delete(fn);
}

/**
 * Unlocks Web Audio on user gesture (required by mobile & desktop Chrome/Safari).
 */
export async function unlockManagerAudio() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    // Play a silent 1-sample buffer to unlock iOS/Android Safari/Chrome audio pipeline
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);

    audioUnlocked = ctx.state === 'running';
    notifyUnlockChange();
    return audioUnlocked;
  } catch {
    return false;
  }
}

let gestureBound = false;
export function bindGlobalAudioUnlock() {
  if (gestureBound || typeof window === 'undefined') return;
  gestureBound = true;
  const handler = () => {
    unlockManagerAudio().then((ok) => {
      if (ok) {
        window.removeEventListener('pointerdown', handler, true);
        window.removeEventListener('touchstart', handler, true);
        window.removeEventListener('keydown', handler, true);
      }
    });
  };
  window.addEventListener('pointerdown', handler, true);
  window.addEventListener('touchstart', handler, true);
  window.addEventListener('keydown', handler, true);
}

/**
 * Returns true if this orderId hasn't been alerted in the last 60 seconds.
 */
export function shouldAlertOrder(orderId) {
  if (!orderId) return true;
  const key = String(orderId);
  const now = Date.now();
  // Prune expired
  for (const [k, ts] of recentAlertedOrders.entries()) {
    if (now - ts > ALERT_DEDUPE_TTL_MS) {
      recentAlertedOrders.delete(k);
    }
  }
  if (recentAlertedOrders.has(key)) {
    return false;
  }
  recentAlertedOrders.set(key, now);
  return true;
}

/**
 * Plays a crisp, loud 3-chime restaurant/dispatch bell for incoming orders.
 */
export async function playManagerOrderBell(force = false) {
  if (!force && !isSoundEnabled()) return false;
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') {
      return false;
    }

    audioUnlocked = true;
    notifyUnlockChange();

    const now = ctx.currentTime;
    const notes = [
      { freq: 880, start: 0.0, dur: 0.22 },   // A5
      { freq: 1174.66, start: 0.16, dur: 0.25 }, // D6
      { freq: 1318.51, start: 0.34, dur: 0.45 }  // E6
    ];

    notes.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + start);

      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.linearRampToValueAtTime(0.45, now + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    });

    // Also vibrate on supported Android phones
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([220, 100, 220]);
    }
    return true;
  } catch {
    return false;
  }
}
