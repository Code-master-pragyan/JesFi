const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const http = require('http'), express = require('express'), mongoose = require('mongoose'), helmet = require('helmet'), cors = require('cors'), rateLimit = require('express-rate-limit');
const app = express(), server = http.createServer(app);

// Enable reverse proxy support (Cloudflare, Railway, Render, AWS ALB, Nginx)
// In production behind a proxy, this ensures req.ip reflects the actual client IP,
// preventing all 300-500 customers from sharing the proxy IP and triggering false rate limits.
app.set('trust proxy', 1);

if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) { console.error('Missing MONGODB_URI or JWT_SECRET in .env'); process.exit(1); }
const { parseAllowedOrigins, createCorsOriginValidator } = require('./utils/corsConfig');
const allowedOrigins = parseAllowedOrigins(process.env.CLIENT_ORIGIN);

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  crossOriginEmbedderPolicy: false
}));
app.use(cors({
  origin: createCorsOriginValidator(allowedOrigins),
  credentials: true,
  exposedHeaders: ['Retry-After']
}));
// Mount Razorpay webhooks BEFORE global express.json() so raw request bytes are preserved for HMAC verification
app.use('/api/webhooks', require('./routes/webhooks'));
app.use(express.json({ limit: '1mb' }));
const staticMediaHeaders = (req, res, next) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
  res.setHeader('Accept-Ranges', 'bytes');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
};
app.use('/uploads', staticMediaHeaders, express.static(path.join(__dirname, '../uploads')));
app.use('/assets', staticMediaHeaders, express.static(path.join(__dirname, '../assets')));
// Scalable Rate Limiting: 3,000 req / 15 min per IP in production (~200 req/min, CGNAT-safe for 500-600 users), 5,000 in development
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.RATE_LIMIT_MAX ? parseInt(process.env.RATE_LIMIT_MAX, 10) : (process.env.NODE_ENV === 'production' ? 3000 : 5000),
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/health',
  message: { success: false, message: 'Too many requests from this IP. Please wait a few moments and try again.' }
});
app.use('/api', apiLimiter);
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', (req, res, next) => {
  if (req.method === 'DELETE' && req.path === '/me') {
    req.url = '/me';
    return require('./routes/auth')(req, res, next);
  }
  return next();
});
app.use('/api/towns', require('./routes/towns'));
app.use('/api/shops', require('./routes/shops'));
app.use('/api/shopkeeper', require('./routes/shopkeeper'));
app.use('/api/products', require('./routes/products'));
app.use('/api/addresses', require('./routes/addresses'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/coupons', require('./routes/coupons'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/wishlist', require('./routes/wishlist'));
app.use('/api/slips', require('./routes/slips'));
app.use('/api/uploads', require('./routes/uploads'));
app.use('/api/homepage', require('./routes/homepage'));
app.use('/api/homepage', require('./routes/audioSettings'));
app.use('/api/settings', require('./routes/audioSettings'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/admin', require('./routes/audioSettings'));
app.use('/api/admin/settings', require('./routes/audioSettings'));
app.use('/api/geocoding', require('./routes/geocoding'));
const socketModule = require('./socket');
const networkDiscovery = require('./utils/networkDiscovery');
const { startCheckoutExpiryScheduler } = require('./services/checkoutExpiryService');

app.get('/api/health', (_req, res) => {
  const dbState = mongoose.connection.readyState;
  const dbStatusMap = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  const socketStatus = socketModule.getStatus();
  const devUrls = networkDiscovery.getDevUrls(PORT, process.env.DEV_HOST_IP);

  res.json({
    ok: dbState === 1,
    status: dbState === 1 ? 'healthy' : 'degraded',
    service: 'JesFi API',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development',
    database: {
      status: dbStatusMap[dbState] || 'unknown',
      connected: dbState === 1,
    },
    socket: socketStatus,
    network: {
      port: Number(PORT),
      lan: devUrls.modes.lan,
      adb: devUrls.modes.adb,
      emulator: devUrls.modes.emulator,
    },
  });
});
app.get('/', (_req, res) => res.json({ ok: true, service: 'JesFi Hyperlocal API Server', docs: '/api/health' }));

// Global Express JSON error handler (prevents HTML stack traces on malformed JSON or unhandled route errors)
app.use((err, _req, res, _next) => {
  console.error('[JesFi-Backend] [EXPRESS ERROR]:', err);
  if (res.headersSent) return;
  const isJsonSyntaxError = err?.type === 'entity.parse.failed' || err instanceof SyntaxError;
  const status = isJsonSyntaxError ? 400 : (err?.status || err?.statusCode || 500);
  const message = isJsonSyntaxError
    ? 'Invalid JSON request payload.'
    : (err?.message || 'Internal server error');
  res.status(status).json({ success: false, message });
});

const PORT = process.env.PORT || 5000;

// High-concurrency MongoDB Atlas connection pool and socket resilience
const mongoOptions = {
  maxPoolSize: process.env.MONGO_MAX_POOL_SIZE ? parseInt(process.env.MONGO_MAX_POOL_SIZE, 10) : 50,
  minPoolSize: process.env.MONGO_MIN_POOL_SIZE ? parseInt(process.env.MONGO_MIN_POOL_SIZE, 10) : 5,
  serverSelectionTimeoutMS: 5000, // Fast failover in 5s rather than default 30s
  socketTimeoutMS: 45000,
  family: 4 // Prefer IPv4 to avoid DNS delays on containerized hosts
};

mongoose.connection.on('disconnected', () => {
  console.warn('[JesFi-Backend] [WARN] MongoDB disconnected. Mongoose will automatically attempt reconnecting...');
});
mongoose.connection.on('reconnected', () => {
  console.log('[JesFi-Backend] [OK] MongoDB reconnected successfully.');
});
mongoose.connection.on('error', (err) => {
  console.error('[JesFi-Backend] [ERROR] MongoDB connection error:', err.message);
});

// Production Graceful Shutdown for Container Restarts & Deployments (Railway, Render, Docker, PM2)
let isShuttingDown = false;
let expirySchedulerTimer = null;
function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  if (expirySchedulerTimer) {
    clearInterval(expirySchedulerTimer);
    expirySchedulerTimer = null;
  }
  console.log(`[JesFi-Backend] Received ${signal}. Starting graceful shutdown...`);

  // Stop accepting new connections
  server.close// Align Node HTTP keep-alive above Render/Cloudflare 60s load-balancer idle timeout to prevent spurious 502s under concurrency
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

(async () => {
    console.log('[JesFi-Backend] HTTP & WebSocket listeners terminated.');
    try {
      await mongoose.connection.close(false);
      console.log('[JesFi-Backend] MongoDB connection closed safely.');
      process.exit(0);
    } catch (err) {
      console.error('[JesFi-Backend] Error closing MongoDB connection:', err.message);
      process.exit(1);
    }
  });

  // Force shutdown if cleanup takes longer than 10 seconds
  const forceTimer = setTimeout(() => {
    console.error('[JesFi-Backend] Graceful shutdown timed out (10s limit). Forcing exit.');
    process.exit(1);
  }, 10000);
  if (forceTimer.unref) forceTimer.unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

process.on('unhandledRejection', (reason, promise) => {
  console.error('[JesFi-Backend] [UNHANDLED REJECTION]:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('[JesFi-Backend] [UNCAUGHT EXCEPTION]:', error);
  // Give stdio a brief window to flush before dying
  setTimeout(() => process.exit(1), 500).unref();
});

// Align Node HTTP keep-alive above Render/Cloudflare 60s load-balancer idle timeout to prevent spurious 502s under concurrency
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

(async () => {
  try {
    console.log('[JesFi-Backend] Connecting to MongoDB Atlas with connection pooling...');
    await mongoose.connect(process.env.MONGODB_URI, mongoOptions);
    console.log('[JesFi-Backend] [OK] MongoDB connected successfully to database:', mongoose.connection.name || 'jesfi');
    socketModule.init(server, allowedOrigins);
    expirySchedulerTimer = startCheckoutExpiryScheduler();
    server.listen(PORT, '0.0.0.0', () => {
      networkDiscovery.printNetworkBanner(PORT, process.env.DEV_HOST_IP);
      console.log(`[JesFi-Backend] [OK] HTTP & WebSocket Server active on 0.0.0.0:${PORT}`);
    });
  } catch (e) {
    console.error('[JesFi-Backend] [FAIL] Startup failed:', e.message);
    process.exit(1);
  }
})();

module.exports = { app, server, gracefulShutdown, mongoOptions };
