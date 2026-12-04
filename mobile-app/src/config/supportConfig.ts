import { Linking, Platform } from 'react-native';

/**
 * JesFi Stage 3.3.7 — Central Support Configuration
 * 
 * Centralized, clearly named configuration for Super Admin and customer support contacts.
 * To update in production, set EXPO_PUBLIC_SUPPORT_EMAIL and EXPO_PUBLIC_SUPPORT_PHONE in environment
 * or update the defaults below without touching the Profile UI components.
 */
export interface SupportConfig {
  email: string;
  phone: string;
  displayEmail: string;
  displayPhone: string;
  hours: string;
  isConfigured: boolean;
}

const configuredEmail = process.env.EXPO_PUBLIC_SUPPORT_EMAIL || 'shahmdinjamamulalam5@gmail.com';
const configuredPhone = process.env.EXPO_PUBLIC_SUPPORT_PHONE || '+91 9394059235';

export const SUPPORT_CONFIG: SupportConfig = {
  email: configuredEmail,
  phone: configuredPhone,
  displayEmail: configuredEmail,
  displayPhone: configuredPhone,
  hours: '7:00 AM – 10:00 PM daily',
  isConfigured: Boolean(process.env.EXPO_PUBLIC_SUPPORT_EMAIL && process.env.EXPO_PUBLIC_SUPPORT_PHONE),
};

/**
 * Opens the native email client addressed to official support.
 */
export async function openSupportEmail(): Promise<boolean> {
  const mailUrl = `mailto:${SUPPORT_CONFIG.email}?subject=JesFi%20Customer%20Support%20Inquiry`;
  try {
    await Linking.openURL(mailUrl);
    return true;
  } catch {
    try {
      const supported = await Linking.canOpenURL(mailUrl);
      if (supported) {
        await Linking.openURL(mailUrl);
        return true;
      }
    } catch {
      // Graceful fallback
    }
  }
  return false;
}

/**
 * Opens the device phone dialer directly with the official support number.
 */
export async function openSupportPhone(): Promise<boolean> {
  const sanitized = SUPPORT_CONFIG.phone.replace(/[^0-9+]/g, '');
  const telUrl = `tel:${sanitized}`;
  try {
    await Linking.openURL(telUrl);
    return true;
  } catch {
    try {
      const supported = await Linking.canOpenURL(telUrl);
      if (supported) {
        await Linking.openURL(telUrl);
        return true;
      }
    } catch {
      // Graceful fallback
    }
  }
  return false;
}
