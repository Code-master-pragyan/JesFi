import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import { request, networkConfig } from './api';

const ORDER_SUCCESS_MUTE_KEY = '@jesfi_order_success_sound_muted_v1';

// Bundled default celebration music asset
const defaultCelebrationAudio = require('../../assets/audio/order-success.mp3');

export interface OrderSuccessSoundConfig {
  enabled: boolean;
  url: string;
  name: string;
  isCustom?: boolean;
}

// In-memory cached sound configuration
let cachedSoundConfig: OrderSuccessSoundConfig | null = null;
let lastFetchedTime = 0;
const CACHE_TTL_MS = 60 * 1000; // 1 minute

/**
 * Stage 3.3.3D — Order Success Celebration Audio Service
 *
 * Coordinates playback of the celebratory audio when an order is placed:
 * - Plays strictly once upon entering the Order Placed Successfully screen (after panda video completion).
 * - Dynamically streams admin-customized audio track if configured on the server.
 * - Seamlessly falls back to bundled local audio asset if offline or server is unreachable.
 * - Cleans up and stops gracefully on unmount or navigation.
 */
export const orderSuccessAudioService = {
  /**
   * Fetches active celebration sound config from backend.
   */
  async fetchActiveSoundConfig(): Promise<OrderSuccessSoundConfig | null> {
    const now = Date.now();
    if (cachedSoundConfig && now - lastFetchedTime < CACHE_TTL_MS) {
      return cachedSoundConfig;
    }

    try {
      const res = await request('/homepage/order-success-sound', { method: 'GET' });
      if (res && res.success && res.data) {
        let finalUrl = res.data.url;
        // If relative URL returned, format with active server root URL
        if (res.data.relativeUrl && (!finalUrl || !finalUrl.startsWith('http'))) {
          const serverBase = networkConfig.getServerRootUrl().replace(/\/$/, '');
          finalUrl = `${serverBase}${res.data.relativeUrl.startsWith('/') ? '' : '/'}${res.data.relativeUrl}`;
        }

        cachedSoundConfig = {
          enabled: res.data.enabled !== false,
          url: finalUrl || '',
          name: res.data.name || 'Order Celebration Chime',
          isCustom: Boolean(res.data.isCustom)
        };
        lastFetchedTime = now;
        return cachedSoundConfig;
      }
    } catch {
      // Offline or network error: return null to trigger local fallback
    }

    return null;
  },

  /**
   * Pre-fetches the active sound config in background.
   */
  preloadConfig(): void {
    this.fetchActiveSoundConfig().catch(() => {});
  },

  /**
   * Reads persisted customer mute preference for the order placed celebration sound.
   */
  async isCelebrationSoundMuted(): Promise<boolean> {
    try {
      const val = await AsyncStorage.getItem(ORDER_SUCCESS_MUTE_KEY);
      return val === 'true';
    } catch {
      return false;
    }
  },

  /**
   * Persists customer mute preference across future orders.
   */
  async setCelebrationSoundMuted(muted: boolean): Promise<void> {
    try {
      await AsyncStorage.setItem(ORDER_SUCCESS_MUTE_KEY, muted ? 'true' : 'false');
    } catch {
      // Non-blocking storage fallback
    }
  },

  /**
   * Plays the celebration sound once and returns a cleanup function to stop playback.
   */
  async playOrderCelebrationSound(): Promise<() => void> {
    try {
      const muted = await this.isCelebrationSoundMuted();
      if (muted) {
        return () => {};
      }

      // 1. Check server configuration
      const remoteConfig = await this.fetchActiveSoundConfig();

      // If admin explicitly disabled/muted celebration audio, do not play
      if (remoteConfig && remoteConfig.enabled === false) {
        return () => {};
      }

      // 2. Determine audio source: remote custom track or bundled local audio asset
      let audioSource: any = defaultCelebrationAudio;
      if (remoteConfig && remoteConfig.isCustom && remoteConfig.url) {
        audioSource = { uri: remoteConfig.url };
      }

      // 3. Web Environment: HTML5 Audio API
      if (Platform.OS === 'web') {
        const audioUri = typeof audioSource === 'string'
          ? audioSource
          : (audioSource?.uri || require('../../assets/audio/order-success.mp3'));

        if (typeof Audio !== 'undefined') {
          const webAudio = new Audio(audioUri);
          webAudio.loop = false;
          webAudio.volume = 1.0;
          webAudio.play().catch(() => {});

          return () => {
            try {
              webAudio.pause();
              webAudio.currentTime = 0;
            } catch {}
          };
        }
        return () => {};
      }

      // 4. Native Environment (Android / iOS): Use expo-video's native player
      const hasExpoVideo = Boolean(requireOptionalNativeModule('ExpoVideo'));
      if (hasExpoVideo) {
        try {
          const { createVideoPlayer } = require('expo-video');
          if (typeof createVideoPlayer === 'function') {
            const player = createVideoPlayer(audioSource);
            let released = false;
            const cleanup = () => {
              if (released) return;
              released = true;
              try {
                endSub?.remove?.();
                statusSub?.remove?.();
                player.pause();
                player.release?.();
              } catch {}
            };
            const endSub = player.addListener?.('playToEnd', cleanup);
            const statusSub = player.addListener?.('statusChange', ({ status }: { status?: string }) => {
              if (status === 'error') cleanup();
            });
            player.loop = false;
            player.muted = false;
            player.volume = 1.0;
            player.play();

            return cleanup;
          }
        } catch (playerErr) {
          console.warn('[orderSuccessAudioService] Native player initialization error:', playerErr);
        }
      }
    } catch (err) {
      console.warn('[orderSuccessAudioService] Playback error ignored:', err);
    }

    return () => {};
  }
};

export default orderSuccessAudioService;
