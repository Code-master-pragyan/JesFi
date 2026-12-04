const crypto = require('crypto');

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';
const DEFAULT_TIMEOUT_MS = 10000;
const MIN_CLOSE_BY_SECONDS = 120;   // Razorpay minimum: 2 minutes
const MAX_CLOSE_BY_SECONDS = 7200;  // Razorpay maximum: 2 hours

class RazorpayError extends Error {
  constructor(message, { statusCode = 502, code = 'RAZORPAY_ERROR', details = null } = {}) {
    super(message);
    this.name = 'RazorpayError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function getApiCredentials() {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!keyId || !keySecret) {
    throw new RazorpayError(
      'Razorpay API credentials (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) are not configured.',
      { statusCode: 503, code: 'RAZORPAY_CONFIG_MISSING' }
    );
  }
  return { keyId, keySecret };
}

function getPublicKeyId() {
  const { keyId } = getApiCredentials();
  return keyId;
}

function getWebhookSecret() {
  const secret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    throw new RazorpayError(
      'Razorpay webhook secret (RAZORPAY_WEBHOOK_SECRET) is not configured.',
      { statusCode: 503, code: 'RAZORPAY_WEBHOOK_SECRET_MISSING' }
    );
  }
  return secret;
}

function buildBasicAuthHeader(keyId, keySecret) {
  const token = Buffer.from(`${keyId}:${keySecret}`, 'utf8').toString('base64');
  return `Basic ${token}`;
}

/**
 * Clamps requested expiry window (seconds) to Razorpay's official
 * single-use UPI QR close_by window: 2 minutes (120s) to 2 hours (7200s).
 */
function computeCloseByUnix(ttlSeconds = 600, nowUnixSeconds = Math.floor(Date.now() / 1000)) {
  const parsed = Number(ttlSeconds);
  const boundedTtl = Number.isFinite(parsed)
    ? Math.min(MAX_CLOSE_BY_SECONDS, Math.max(MIN_CLOSE_BY_SECONDS, Math.floor(parsed)))
    : 600;
  return Math.floor(nowUnixSeconds) + boundedTtl;
}

async function razorpayRequest(method, endpoint, body = null, { fetchImpl = global.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const { keyId, keySecret } = getApiCredentials();
  if (typeof fetchImpl !== 'function') {
    throw new RazorpayError('HTTP fetch implementation is unavailable.', {
      statusCode: 500,
      code: 'FETCH_UNAVAILABLE'
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const options = {
      method,
      headers: {
        Authorization: buildBasicAuthHeader(keyId, keySecret),
        Accept: 'application/json',
        ...(body !== null ? { 'Content-Type': 'application/json' } : {})
      },
      signal: controller.signal
    };

    if (body !== null) {
      options.body = JSON.stringify(body);
    }

    const response = await fetchImpl(`${RAZORPAY_API_BASE}${endpoint}`, options);
    const rawText = await response.text();
    let parsed = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      const rzpErr = parsed?.error || {};
      const statusCode = response.status === 401 || response.status === 403 ? 502 : response.status >= 500 ? 502 : response.status;
      throw new RazorpayError(
        rzpErr.description || `Razorpay API request failed with HTTP ${response.status}.`,
        {
          statusCode,
          code: rzpErr.code || `RAZORPAY_HTTP_${response.status}`,
          details: { httpStatus: response.status, reason: rzpErr.reason || null }
        }
      );
    }

    if (!parsed || typeof parsed !== 'object') {
      throw new RazorpayError('Invalid JSON response received from Razorpay API.', {
        statusCode: 502,
        code: 'RAZORPAY_INVALID_RESPONSE'
      });
    }

    return parsed;
  } catch (err) {
    if (err instanceof RazorpayError) {
      throw err;
    }
    if (err?.name === 'AbortError') {
      throw new RazorpayError('Razorpay API request timed out.', {
        statusCode: 504,
        code: 'RAZORPAY_TIMEOUT'
      });
    }
    throw new RazorpayError(err?.message || 'Network error communicating with Razorpay API.', {
      statusCode: 502,
      code: 'RAZORPAY_NETWORK_ERROR'
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Creates a single-use, fixed-amount UPI QR Code via Razorpay's official QR Codes API.
 * Official docs: POST /v1/payments/qr_codes
 */
async function createUpiQrCode(
  {
    amountPaise,
    name,
    description = '',
    notes = {},
    closeBySeconds = 600,
    customerId
  },
  options = {}
) {
  if (!Number.isInteger(amountPaise) || amountPaise < 100) {
    throw new RazorpayError('amountPaise must be an integer >= 100 (₹1.00 minimum).', {
      statusCode: 400,
      code: 'INVALID_QR_AMOUNT'
    });
  }
  if (!name || typeof name !== 'string' || !name.trim()) {
    throw new RazorpayError('QR name (order reference) is required.', {
      statusCode: 400,
      code: 'INVALID_QR_NAME'
    });
  }

  const closeBy = computeCloseByUnix(closeBySeconds);
  const payload = {
    type: 'upi_qr',
    name: name.trim().slice(0, 80),
    usage: 'single_use',
    fixed_amount: true,
    payment_amount: amountPaise,
    description: String(description || '').trim().slice(0, 255),
    close_by: closeBy,
    notes: notes && typeof notes === 'object' ? notes : {}
  };

  if (customerId && typeof customerId === 'string' && customerId.trim()) {
    payload.customer_id = customerId.trim();
  }

  const data = await razorpayRequest('POST', '/payments/qr_codes', payload, options);

  if (!data.id || !data.image_url || data.type !== 'upi_qr' || data.fixed_amount !== true) {
    throw new RazorpayError('Razorpay QR creation response missing required fields.', {
      statusCode: 502,
      code: 'RAZORPAY_INVALID_QR_PAYLOAD'
    });
  }

  if (Number(data.payment_amount) !== amountPaise) {
    throw new RazorpayError('Razorpay QR payment_amount mismatch.', {
      statusCode: 502,
      code: 'RAZORPAY_AMOUNT_MISMATCH'
    });
  }

  const expiresAt = typeof data.close_by === 'number' && data.close_by > 0
    ? new Date(data.close_by * 1000)
    : new Date(closeBy * 1000);

  return {
    qrCodeId: data.id,
    qrImageUrl: data.image_url,
    qrShortUrl: data.short_url || '',
    qrStatus: data.status || 'active',
    amountPaise: Number(data.payment_amount),
    closeBy: data.close_by || closeBy,
    expiresAt,
    raw: data
  };
}

/**
 * Fetches QR code details: GET /v1/payments/qr_codes/:id
 */
async function fetchQrCode(qrCodeId, options = {}) {
  if (!qrCodeId || typeof qrCodeId !== 'string') {
    throw new RazorpayError('Valid qrCodeId is required.', { statusCode: 400, code: 'INVALID_QR_ID' });
  }
  const data = await razorpayRequest('GET', `/payments/qr_codes/${encodeURIComponent(qrCodeId)}`, null, options);
  if (!data.id) {
    throw new RazorpayError('Invalid QR code response from Razorpay.', {
      statusCode: 502,
      code: 'RAZORPAY_INVALID_QR_PAYLOAD'
    });
  }
  return data;
}

/**
 * Fetches payments associated with a QR code: GET /v1/payments/qr_codes/:id/payments
 */
async function fetchQrPayments(qrCodeId, options = {}) {
  if (!qrCodeId || typeof qrCodeId !== 'string') {
    throw new RazorpayError('Valid qrCodeId is required.', { statusCode: 400, code: 'INVALID_QR_ID' });
  }
  const data = await razorpayRequest('GET', `/payments/qr_codes/${encodeURIComponent(qrCodeId)}/payments`, null, options);
  if (!Array.isArray(data.items)) {
    throw new RazorpayError('Invalid QR payments list response from Razorpay.', {
      statusCode: 502,
      code: 'RAZORPAY_INVALID_PAYMENTS_PAYLOAD'
    });
  }
  return data.items;
}

/**
 * Closes an active QR code: POST /v1/payments/qr_codes/:id/close
 */
async function closeQrCode(qrCodeId, options = {}) {
  if (!qrCodeId || typeof qrCodeId !== 'string') {
    throw new RazorpayError('Valid qrCodeId is required.', { statusCode: 400, code: 'INVALID_QR_ID' });
  }
  return razorpayRequest('POST', `/payments/qr_codes/${encodeURIComponent(qrCodeId)}/close`, {}, options);
}

/**
 * Verifies X-Razorpay-Signature against the exact raw request body using constant-time HMAC-SHA256.
 */
function verifyWebhookSignature(rawBody, signatureHeader, explicitSecret = null) {
  const secret = explicitSecret !== null ? explicitSecret : getWebhookSecret();
  if (!secret || typeof secret !== 'string') {
    throw new RazorpayError('Razorpay webhook secret is not configured.', {
      statusCode: 503,
      code: 'RAZORPAY_WEBHOOK_SECRET_MISSING'
    });
  }

  if (!rawBody || (!Buffer.isBuffer(rawBody) && typeof rawBody !== 'string')) {
    return false;
  }

  if (!signatureHeader || typeof signatureHeader !== 'string') {
    return false;
  }

  const normalizedSig = signatureHeader.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalizedSig)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const receivedBuf = Buffer.from(normalizedSig, 'utf8');
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

/**
 * Creates a Razorpay Order for Standard Checkout: POST /v1/orders
 */
async function createRazorpayOrder(
  { amountPaise, currency = 'INR', receipt, notes = {} },
  options = {}
) {
  if (!Number.isInteger(amountPaise) || amountPaise < 100) {
    throw new RazorpayError('amountPaise must be an integer >= 100 (₹1.00 minimum).', {
      statusCode: 400,
      code: 'INVALID_ORDER_AMOUNT'
    });
  }
  const normalizedCurrency = String(currency || 'INR').trim().toUpperCase();
  if (normalizedCurrency !== 'INR') {
    throw new RazorpayError('Only INR currency is supported.', {
      statusCode: 400,
      code: 'INVALID_CURRENCY'
    });
  }
  if (!receipt || typeof receipt !== 'string' || !receipt.trim()) {
    throw new RazorpayError('A unique receipt reference is required.', {
      statusCode: 400,
      code: 'INVALID_RECEIPT'
    });
  }

  const payload = {
    amount: amountPaise,
    currency: normalizedCurrency,
    receipt: receipt.trim().slice(0, 40),
    notes: notes && typeof notes === 'object' ? notes : {}
  };

  const data = await razorpayRequest('POST', '/orders', payload, options);
  if (!data.id || Number(data.amount) !== amountPaise || String(data.currency || '').toUpperCase() !== 'INR') {
    throw new RazorpayError('Razorpay order creation response failed validation.', {
      statusCode: 502,
      code: 'RAZORPAY_INVALID_ORDER_PAYLOAD'
    });
  }

  return {
    razorpayOrderId: data.id,
    amountPaise: Number(data.amount),
    currency: String(data.currency).toUpperCase(),
    receipt: data.receipt || payload.receipt,
    status: data.status || 'created',
    raw: data
  };
}

/**
 * Fetches Razorpay Order details: GET /v1/orders/:id
 */
async function fetchRazorpayOrder(razorpayOrderId, options = {}) {
  if (!razorpayOrderId || typeof razorpayOrderId !== 'string') {
    throw new RazorpayError('Valid razorpayOrderId is required.', { statusCode: 400, code: 'INVALID_RAZORPAY_ORDER_ID' });
  }
  return razorpayRequest('GET', `/orders/${encodeURIComponent(razorpayOrderId)}`, null, options);
}

/**
 * Fetches payments for a Razorpay Order: GET /v1/orders/:id/payments
 */
async function fetchRazorpayOrderPayments(razorpayOrderId, options = {}) {
  if (!razorpayOrderId || typeof razorpayOrderId !== 'string') {
    throw new RazorpayError('Valid razorpayOrderId is required.', { statusCode: 400, code: 'INVALID_RAZORPAY_ORDER_ID' });
  }
  const data = await razorpayRequest('GET', `/orders/${encodeURIComponent(razorpayOrderId)}/payments`, null, options);
  if (!Array.isArray(data.items)) {
    throw new RazorpayError('Invalid order payments response from Razorpay.', {
      statusCode: 502,
      code: 'RAZORPAY_INVALID_PAYMENTS_PAYLOAD'
    });
  }
  return data.items;
}

/**
 * Fetches a Razorpay Payment by ID: GET /v1/payments/:id
 */
async function fetchPayment(razorpayPaymentId, options = {}) {
  if (!razorpayPaymentId || typeof razorpayPaymentId !== 'string') {
    throw new RazorpayError('Valid razorpayPaymentId is required.', { statusCode: 400, code: 'INVALID_PAYMENT_ID' });
  }
  const data = await razorpayRequest('GET', `/payments/${encodeURIComponent(razorpayPaymentId)}`, null, options);
  if (!data.id) {
    throw new RazorpayError('Invalid payment response from Razorpay.', {
      statusCode: 502,
      code: 'RAZORPAY_INVALID_PAYMENT_PAYLOAD'
    });
  }
  return data;
}

/**
 * Verifies Razorpay Standard Checkout callback signature:
 * HMAC-SHA256(key = RAZORPAY_KEY_SECRET, data = "${razorpayOrderId}|${razorpayPaymentId}")
 */
function verifyCheckoutSignature({ razorpayOrderId, razorpayPaymentId, razorpaySignature }, explicitSecret = null) {
  let secret = explicitSecret;
  if (secret === null) {
    secret = getApiCredentials().keySecret;
  }
  if (!secret || typeof secret !== 'string') {
    throw new RazorpayError('Razorpay API secret is not configured.', {
      statusCode: 503,
      code: 'RAZORPAY_CONFIG_MISSING'
    });
  }

  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature || typeof razorpaySignature !== 'string') {
    return false;
  }

  const normalizedSig = razorpaySignature.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalizedSig)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const receivedBuf = Buffer.from(normalizedSig, 'utf8');
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

module.exports = {
  RazorpayError,
  MIN_CLOSE_BY_SECONDS,
  MAX_CLOSE_BY_SECONDS,
  getPublicKeyId,
  computeCloseByUnix,
  createRazorpayOrder,
  fetchRazorpayOrder,
  fetchRazorpayOrderPayments,
  fetchPayment,
  verifyCheckoutSignature,
  createUpiQrCode,
  fetchQrCode,
  fetchQrPayments,
  closeQrCode,
  verifyWebhookSignature
};
