/**
 * Parses CLIENT_ORIGIN into an allowlist for production or '*' for non-production.
 * Never returns '*' in production.
 *
 * @param {string | undefined} clientOriginEnv
 * @param {string | undefined} nodeEnv
 * @returns {string[] | '*'}
 */
const PRODUCTION_PORTAL_ORIGINS = [
  'https://authentication.jesfi.in',
  'https://manager.jesfi.in',
  'https://admin.jesfi.in',
];

function parseAllowedOrigins(clientOriginEnv, nodeEnv = process.env.NODE_ENV) {
  if (nodeEnv !== 'production') {
    return '*';
  }
  const envOrigins =
    clientOriginEnv && typeof clientOriginEnv === 'string'
      ? clientOriginEnv
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  return Array.from(new Set([...envOrigins, ...PRODUCTION_PORTAL_ORIGINS]));
}

/**
 * Creates a CORS origin validator callback compatible with both `cors` and `socket.io`.
 * - Allows requests with no Origin header (native mobile apps, curl, server-to-server).
 * - Allows all origins in non-production environments.
 * - Enforces explicit allowlist in production.
 *
 * @param {string[] | string} allowedOrigins
 * @param {string | undefined} nodeEnv
 * @returns {(origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => void}
 */
function createCorsOriginValidator(allowedOrigins, nodeEnv = process.env.NODE_ENV) {
  return (origin, callback) => {
    if (!origin) {
      return callback(null, true);
    }
    if (nodeEnv !== 'production' || allowedOrigins === '*') {
      return callback(null, true);
    }
    if (Array.isArray(allowedOrigins)) {
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
    } else if (typeof allowedOrigins === 'string' && allowedOrigins === origin) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  };
}

module.exports = {
  parseAllowedOrigins,
  createCorsOriginValidator,
};
