/**
 * JesFi Rider App — Navigation Route Constants
 */

export const ROUTES = {
  // Auth Stack
  LOGIN: 'LOGIN',

  // Main Bottom Tabs
  DASHBOARD: 'DASHBOARD',
  DELIVERIES: 'DELIVERIES',
  PROFILE: 'PROFILE',

  // Delivery Stack
  DELIVERY_DETAILS: 'DELIVERY_DETAILS',
  ACTIVE_MAP: 'ACTIVE_MAP',
} as const;

export type RouteName = keyof typeof ROUTES;
