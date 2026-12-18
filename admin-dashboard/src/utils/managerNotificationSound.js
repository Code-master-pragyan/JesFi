/**
 * Cross-browser (Desktop & Mobile Chrome/Safari) Manager Order Notification Sound.
 * - Uses BOTH singleton Web Audio API AudioContext AND an embedded WAV <audio> fallback.
 * - Automatically unlocks on the first user gesture after page refresh.
 * - If an order arrives after refresh before the first tap, queues a pending bell AND
 *   can trigger an OS/ServiceWorker Notification so the device chime still rings.
 */

const SOUND_PREF_KEY = 'jesfi_manager_sound_enabled';
const recentAlertedOrders = new Map();
const ALERT_DEDUPE_TTL_MS = 60 * 1000;

let sharedCtx = null;
let sharedBellAudio = null;
let audioUnlocked = false;
let pendingBell = false;
const unlockListeners = new Set();
const soundPrefListeners = new Set();

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctx();
  }
  return sharedCtx;
}

/**
 * Generates an in-memory 3-tone bell WAV data URI (no external file requests needed).
 */
function createBellWavDataUrl() {
  const sampleRate = 22050;
  const durationSec = 0.85;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const notes = [
    { freq: 880, start: 0.0, dur: 0.25 },
    { freq: 1174.66, start: 0.16, dur: 0.28 },
    { freq: 1318.51, start: 0.34, dur: 0.48 }
  ];

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    for (const n of notes) {
      if (t >= n.start && t <= n.start + n.dur) {
        const localT = t - n.start;
        const env = Math.min(1, localT / 0.015) * Math.exp(-localT * 6.5);
        sample += Math.sin(2 * Math.PI * n.freq * localT) * 0.45 * env;
      }
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, clamped * 32767, true);
  }

  let binary = '';
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return 'data:audio/wav;base64,' + btoa(binary);
}

function getBellAudioElement() {
  if (typeof Audio === 'undefined') return null;
  if (!sharedBellAudio) {
    try {
      sharedBellAudio = new Audio(createBellWavDataUrl());
      sharedBellAudio.preload = 'auto';
      sharedBellAudio.volume = 0.9;
    } catch {
      return null;
    }
  }
  return sharedBellAudio;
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
  soundPrefListeners.forEach((fn) => {
    try {
      fn(Boolean(enabled));
    } catch {}
  });
}

export function subscribeSoundEnabled(fn) {
  soundPrefListeners.add(fn);
  fn(isSoundEnabled());
  return () => soundPrefListeners.delete(fn);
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
 * Unlocks Web Audio & HTML5 Audio on user gesture (required by browsers after reload).
 */
export async function unlockManagerAudio() {
  let unlocked = false;
  try {
    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
      if (ctx.state === 'running') {
        unlocked = true;
      }
    }
  } catch {}

  try {
    const el = getBellAudioElement();
    if (el) {
      const prevVol = el.volume;
      el.volume = 0;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        await playPromise.then(() => {
          el.pause();
          el.currentTime = 0;
          el.volume = prevVol;
          unlocked = true;
        }).catch(() => {
          el.volume = prevVol;
        });
      }
    }
  } catch {}

  if (unlocked) {
    audioUnlocked = true;
    notifyUnlockChange();
    if (pendingBell) {
      pendingBell = false;
      playManagerOrderBell(true).catch(() => {});
    }
  }
  return unlocked;
}

let gestureBound = false;
export function bindGlobalAudioUnlock() {
  if (gestureBound || typeof window === 'undefined') return;
  gestureBound = true;

  // Attempt proactive resume on mount (works if browser remembers high Media Engagement Index)
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'running') {
      audioUnlocked = true;
      notifyUnlockChange();
    } else if (ctx && ctx.state === 'suspended') {
      ctx.resume().then(() => {
        if (ctx.state === 'running') {
          audioUnlocked = true;
          notifyUnlockChange();
        }
      }).catch(() => {});
    }
  } catch {}

  const handler = () => {
    unlockManagerAudio().then((ok) => {
      if (ok) {
        window.removeEventListener('pointerdown', handler, true);
        window.removeEventListener('touchstart', handler, true);
        window.removeEventListener('click', handler, true);
        window.removeEventListener('keydown', handler, true);
      }
    });
  };
  window.addEventListener('pointerdown', handler, true);
  window.addEventListener('touchstart', handler, true);
  window.addEventListener('click', handler, true);
  window.addEventListener('keydown', handler, true);
}

/**
 * Returns true if this orderId hasn't been alerted in the last 60 seconds.
 */
export function shouldAlertOrder(orderId) {
  if (!orderId) return true;
  const key = String(orderId);
  const now = Date.now();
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
 * Fires an OS/ServiceWorker notification so the phone/laptop still chimes even if
 * the browser blocked in-page autoplay right after a page refresh.
 */
export async function triggerOsNotificationFallback({ orderId, title, body }) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const tag = orderId ? `jesfi-order-${orderId}` : 'jesfi-manager-alert';
  const options = {
    body: body || 'A new order has been placed.',
    icon: '/branding/jesfi-logo.png',
    badge: '/branding/jesfi-logo.png',
    tag,
    renotify: true,
    requireInteraction: true,
    silent: false,
    vibrate: [300, 120, 300, 120, 400],
    data: { url: '/shop/orders', orderId: orderId || '' }
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title || 'New JesFi Order', options);
        return;
      }
    }
    new Notification(title || 'New JesFi Order', options);
  } catch {}
}

/**
 * Plays the 3-chime restaurant/dispatch bell via Web Audio API or WAV <audio> fallback.
 */
export async function playManagerOrderBell(force = false) {
  if (!force && !isSoundEnabled()) return false;

  let played = false;

  // 1. Primary: Web Audio API synthesizer
  try {
    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (ctx.state === 'running') {
        const now = ctx.currentTime;
        const notes = [
          { freq: 880, start: 0.0, dur: 0.22 },
          { freq: 1174.66, start: 0.16, dur: 0.25 },
          { freq: 1318.51, start: 0.34, dur: 0.45 }
        ];

        notes.forEach(({ freq, start, dur }) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now + start);

          gain.gain.setValueAtTime(0.001, now + start);
          gain.gain.linearRampToValueAtTime(0.5, now + start + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);

          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + start);
          osc.stop(now + start + dur + 0.02);
        });
        played = true;
      }
    }
  } catch {}

  // 2. Fallback: HTML5 <audio> WAV data-URI (covers browsers where AudioContext stays suspended)
  if (!played) {
    try {
      const el = getBellAudioElement();
      if (el) {
        el.currentTime = 0;
        el.volume = 0.9;
        await el.play();
        played = true;
      }
    } catch {}
  }

  if (played) {
    audioUnlocked = true;
    notifyUnlockChange();
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([220, 100, 220]);
    }
  } else {
    // Queue bell for the very next user gesture so it plays immediately on tap
    pendingBell = true;
  }

  return played;
}
