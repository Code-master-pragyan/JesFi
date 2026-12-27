'use strict';

/**
 * JesFi Production WhatsApp OTP Service (Meta Cloud API)
 *
 * - Primary OTP delivery channel using Meta Authentication Template (`jesfi_login_otp`).
 * - Persistent HTTPS keep-alive agent for concurrent socket reuse.
 * - Strict 8-second AbortController timeout per Meta Graph API call.
 * - Never logs `WHATSAPP_ACCESS_TOKEN` or raw OTP codes.
 */

const https = require('https');

const DEFAULT_PHONE_NUMBER_ID = '1510653695467547';
const DEFAULT_TEMPLATE_NAME = 'jesfi_login_otp';
const DEFAULT_TEMPLATE_LANG = 'en_US';
const DEFAULT_API_VERSION = 'v26.0';
const DEFAULT_TIMEOUT_MS = 8000;

// Shared keep-alive agent for concurrent Graph API requests
const whatsappHttpsAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 30000,
  maxSockets: 50,
  maxFreeSockets: 10
});

function getConfig() {
  const accessToken = String(process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = String(process.env.WHATSAPP_PHONE_NUMBER_ID || DEFAULT_PHONE_NUMBER_ID).trim();
  const templateName = String(process.env.WHATSAPP_OTP_TEMPLATE_NAME || DEFAULT_TEMPLATE_NAME).trim();
  const templateLang = String(process.env.WHATSAPP_OTP_TEMPLATE_LANG || DEFAULT_TEMPLATE_LANG).trim();
  const apiVersion = String(process.env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION).trim();

  return {
    accessToken,
    phoneNumberId,
    templateName,
    templateLang,
    apiVersion
  };
}

function isConfigured() {
  const { accessToken, phoneNumberId } = getConfig();
  return Boolean(accessToken && phoneNumberId);
}

/**
 * Normalizes Indian phone numbers to digits-only E.164 without '+', spaces, or dashes.
 * Examples:
 * - '8822072775' -> '918822072775'
 * - '+91 88220 72775' -> '918822072775'
 * - '08822072775' -> '918822072775'
 * - '918822072775' -> '918822072775'
 */
function normalizeIndianPhoneForWhatsApp(rawPhone) {
  if (!rawPhone || typeof rawPhone !== 'string') return '';
  const digits = rawPhone.replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return digits;
  }
  return '';
}

function buildMetaOtpPayload({ to, otp, templateName, templateLang }) {
  const cleanOtp = String(otp || '').trim();
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: templateName,
      language: { code: templateLang },
      components: [
        {
          type: 'body',
          parameters: [{ type: 'text', text: cleanOtp }]
        },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: cleanOtp }]
        }
      ]
    }
  };
}

function postJsonWithAgent({ hostname, path, headers, body, timeoutMs = DEFAULT_TIMEOUT_MS, requestFn = https.request }) {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    const payloadStr = JSON.stringify(body);
    const req = requestFn(
      {
        hostname,
        port: 443,
        path,
        method: 'POST',
        agent: whatsappHttpsAgent,
        signal: controller.signal,
        headers: {
          ...headers,
          'Content-Length': Buffer.byteLength(payloadStr)
        }
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          clearTimeout(timer);
          let parsed = {};
          try {
            parsed = raw ? JSON.parse(raw) : {};
          } catch {
            parsed = { raw };
          }
          resolve({ status: res.statusCode || 500, data: parsed });
        });
      }
    );

    req.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    req.write(payloadStr);
    req.end();
  });
}

/**
 * Sends a 6-digit OTP via Meta WhatsApp Cloud API.
 * Returns `{ success: true, messageId }` or `{ success: false, errorCode, errorMessage }`.
 */
async function sendWhatsAppOtp({ phone, otp, timeoutMs = DEFAULT_TIMEOUT_MS, requestFn = https.request } = {}) {
  const cfg = getConfig();
  if (!cfg.accessToken) {
    return {
      success: false,
      errorCode: 'WHATSAPP_NOT_CONFIGURED',
      errorMessage: 'WHATSAPP_ACCESS_TOKEN is not configured.'
    };
  }

  const normalizedPhone = normalizeIndianPhoneForWhatsApp(String(phone || ''));
  if (!normalizedPhone) {
    return {
      success: false,
      errorCode: 'INVALID_PHONE',
      errorMessage: 'Invalid Indian mobile number for WhatsApp delivery.'
    };
  }

  const cleanOtp = String(otp || '').trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    return {
      success: false,
      errorCode: 'INVALID_OTP',
      errorMessage: 'OTP must be a 6-digit numeric code.'
    };
  }

  const payload = buildMetaOtpPayload({
    to: normalizedPhone,
    otp: cleanOtp,
    templateName: cfg.templateName,
    templateLang: cfg.templateLang
  });

  const apiPath = `/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`;

  try {
    const response = await postJsonWithAgent({
      hostname: 'graph.facebook.com',
      path: apiPath,
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        'Content-Type': 'application/json'
      },
      body: payload,
      timeoutMs,
      requestFn
    });

    if (response.status >= 200 && response.status < 300) {
      const messageId = response.data?.messages?.[0]?.id || null;
      return {
        success: true,
        messageId
      };
    }

    const metaErr = response.data?.error || {};
    const errorCode = metaErr.code !== undefined ? String(metaErr.code) : `HTTP_${response.status}`;
    const errorMessage = metaErr.message || `WhatsApp Graph API returned status ${response.status}`;

    return {
      success: false,
      errorCode,
      errorMessage
    };
  } catch (err) {
    const isAbort = err && (err.name === 'AbortError' || err.code === 'ABORT_ERR');
    return {
      success: false,
      errorCode: isAbort ? 'WHATSAPP_TIMEOUT' : 'WHATSAPP_NETWORK_ERROR',
      errorMessage: isAbort ? `WhatsApp API request timed out after ${timeoutMs}ms.` : (err?.message || 'WhatsApp network error')
    };
  }
}

module.exports = {
  whatsappHttpsAgent,
  isConfigured,
  normalizeIndianPhoneForWhatsApp,
  buildMetaOtpPayload,
  sendWhatsAppOtp
};
