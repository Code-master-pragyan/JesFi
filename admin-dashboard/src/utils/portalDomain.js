export const PRODUCTION_PORTAL_HOSTS = {
  'admin.jesfi.in': {
    requiredRole: 'super_admin',
    label: 'Super Admin Portal',
    loginUrl: 'https://admin.jesfi.in/login',
  },
  'manager.jesfi.in': {
    requiredRole: 'shop_manager',
    label: 'Shop Manager Portal',
    loginUrl: 'https://manager.jesfi.in/login',
  },
};

export function getCurrentHostname() {
  if (typeof window !== 'undefined' && window.location && window.location.hostname) {
    return window.location.hostname.toLowerCase();
  }
  return '';
}

export function getRequiredRoleForHost(hostname = getCurrentHostname()) {
  const entry = PRODUCTION_PORTAL_HOSTS[String(hostname || '').toLowerCase()];
  return entry ? entry.requiredRole : null;
}

export function isRoleAllowedOnHost(role, hostname = getCurrentHostname()) {
  const requiredRole = getRequiredRoleForHost(hostname);
  if (!requiredRole) {
    return true;
  }
  return role === requiredRole;
}

export function getPortalInfoForRole(role) {
  if (role === 'super_admin') {
    return PRODUCTION_PORTAL_HOSTS['admin.jesfi.in'];
  }
  if (role === 'shop_manager') {
    return PRODUCTION_PORTAL_HOSTS['manager.jesfi.in'];
  }
  return null;
}
