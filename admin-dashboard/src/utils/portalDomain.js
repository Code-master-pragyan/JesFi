export const AUTH_PORTAL_HOST = 'authentication.jesfi.in';
export const AUTH_PORTAL_URL = 'https://authentication.jesfi.in/';

export const PRODUCTION_PORTAL_HOSTS = {
  'admin.jesfi.in': {
    requiredRole: 'super_admin',
    label: 'Super Admin Portal',
    homeUrl: 'https://admin.jesfi.in/',
    loginUrl: AUTH_PORTAL_URL,
  },
  'manager.jesfi.in': {
    requiredRole: 'shop_manager',
    label: 'Shop Manager Portal',
    homeUrl: 'https://manager.jesfi.in/',
    loginUrl: AUTH_PORTAL_URL,
  },
};

export function getCurrentHostname() {
  if (typeof window === 'undefined' || !window.location) {
    return '';
  }
  return window.location.hostname.toLowerCase();
}

export function isAuthHost(hostname = getCurrentHostname()) {
  return hostname === AUTH_PORTAL_HOST;
}

export function isProductionPortalHost(hostname = getCurrentHostname()) {
  return isAuthHost(hostname) || Boolean(PRODUCTION_PORTAL_HOSTS[hostname]);
}

export function getRequiredRoleForHost(hostname = getCurrentHostname()) {
  return PRODUCTION_PORTAL_HOSTS[hostname]?.requiredRole || null;
}

export function isRoleAllowedOnHost(role, hostname = getCurrentHostname()) {
  if (isAuthHost(hostname)) {
    return true;
  }
  const requiredRole = getRequiredRoleForHost(hostname);
  if (!requiredRole) {
    return true;
  }
  return role === requiredRole;
}

export function getPortalInfoForRole(role) {
  return (
    Object.values(PRODUCTION_PORTAL_HOSTS).find((entry) => entry.requiredRole === role) || null
  );
}
