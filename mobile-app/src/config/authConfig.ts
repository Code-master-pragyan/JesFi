/**
 * Customer Authentication Feature Flags
 *
 * WhatsApp OTP is the primary default login method, with Email OTP as automatic backup.
 * Set EXPO_PUBLIC_ENABLE_WHATSAPP_AUTH=false to disable WhatsApp OTP and use Email-only mode.
 */
export const ENABLE_WHATSAPP_AUTH =
  process.env.EXPO_PUBLIC_ENABLE_WHATSAPP_AUTH !== 'false';

export const DEFAULT_AUTH_METHOD: 'email' | 'phone' = 'phone';

export const INITIAL_AUTH_MODE: 'email' | 'phone' = ENABLE_WHATSAPP_AUTH
  ? 'phone'
  : 'email';
