const nodemailer = require('nodemailer');

const PLACEHOLDER_VALUES = new Set([
  'smtp.example.com',
  'notifications@jesfi.example.com',
  'your_email_smtp_password',
  'your_resend_api_key',
  'your_brevo_api_key'
]);

function cleanEnv(value) {
  const str = typeof value === 'string' ? value.trim() : '';
  if (!str || PLACEHOLDER_VALUES.has(str.toLowerCase())) {
    return '';
  }
  return str;
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getSmtpConfig() {
  const user = cleanEnv(process.env.EMAIL_USER || process.env.SMTP_USER);
  const pass = cleanEnv(process.env.EMAIL_PASS || process.env.SMTP_PASS);
  let host = cleanEnv(process.env.EMAIL_SMTP_HOST || process.env.SMTP_HOST);

  if (!host && user.toLowerCase().endsWith('@gmail.com')) {
    host = 'smtp.gmail.com';
  }

  const rawPort = Number(process.env.EMAIL_SMTP_PORT || process.env.SMTP_PORT || (host === 'smtp.gmail.com' ? 465 : 587));
  const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 587;
  const secure = process.env.EMAIL_SMTP_SECURE
    ? process.env.EMAIL_SMTP_SECURE === 'true'
    : port === 465;

  return {
    configured: Boolean(host && user && pass),
    host,
    port,
    secure,
    user,
    pass
  };
}

function getActiveProvider() {
  const resendKey = cleanEnv(process.env.RESEND_API_KEY);
  if (resendKey) return 'resend';

  const brevoKey = cleanEnv(process.env.BREVO_API_KEY);
  if (brevoKey) return 'brevo';

  const smtp = getSmtpConfig();
  if (smtp.configured) return 'smtp';

  return null;
}

function isConfigured() {
  return Boolean(getActiveProvider());
}

function getFromAddress() {
  const explicitFrom = cleanEnv(process.env.EMAIL_FROM);
  if (explicitFrom) return explicitFrom;
  const smtp = getSmtpConfig();
  if (smtp.user) return `JesFi Security <${smtp.user}>`;
  return 'JesFi Security <onboarding@resend.dev>';
}

async function sendViaResend({ to, subject, html, text }) {
  const apiKey = cleanEnv(process.env.RESEND_API_KEY);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: getFromAddress(),
        to: [to],
        subject,
        html,
        text
      }),
      signal: controller.signal
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.message || `Resend returned HTTP ${res.status}`);
    }
    return { provider: 'resend' };
  } finally {
    clearTimeout(timer);
  }
}

function getSenderEmailFallback() {
  const fromAddr = cleanEnv(process.env.EMAIL_FROM_ADDRESS);
  if (fromAddr) return fromAddr;
  const smtpUser = getSmtpConfig().user;
  if (smtpUser) return smtpUser;
  const rawFrom = cleanEnv(process.env.EMAIL_FROM);
  if (rawFrom) {
    const match = rawFrom.match(/<([^>]+)>/);
    return (match ? match[1] : rawFrom).trim();
  }
  return 'no-reply@jesfi.in';
}

async function sendViaBrevo({ to, subject, html, text }) {
  const apiKey = cleanEnv(process.env.BREVO_API_KEY);
  const senderEmail = getSenderEmailFallback();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        sender: { name: 'JesFi Security', email: senderEmail },
        to: [{ email: to }],
        subject,
        htmlContent: html,
        textContent: text
      }),
      signal: controller.signal
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.message || `Brevo returned HTTP ${res.status}`);
    }
    return { provider: 'brevo' };
  } finally {
    clearTimeout(timer);
  }
}

async function sendViaSmtp({ to, subject, html, text }) {
  const smtp = getSmtpConfig();
  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: {
      user: smtp.user,
      pass: smtp.pass
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 12000
  });

  await transporter.sendMail({
    from: getFromAddress(),
    to,
    subject,
    text,
    html
  });

  return { provider: 'smtp' };
}

async function sendEmail({ to, subject, html, text }) {
  const provider = getActiveProvider();
  if (!provider) {
    const err = new Error('Email delivery service is not configured on this server.');
    err.code = 'EMAIL_NOT_CONFIGURED';
    throw err;
  }

  if (provider === 'resend') {
    return sendViaResend({ to, subject, html, text });
  }
  if (provider === 'brevo') {
    return sendViaBrevo({ to, subject, html, text });
  }
  return sendViaSmtp({ to, subject, html, text });
}

/**
 * Dispatches a branded 6-digit Password Reset OTP email.
 */
async function sendPasswordResetOtpEmail({ toEmail, recipientName, otp, expiryMinutes = 10 }) {
  const safeName = escapeHtml(recipientName || 'Administrator');
  const safeCode = escapeHtml(otp);
  const subject = `${otp} is your JesFi password reset code`;

  const text = [
    `Hello ${recipientName || 'Administrator'},`,
    '',
    `Your JesFi Administrative Portal password reset verification code is: ${otp}`,
    `This code expires in ${expiryMinutes} minutes.`,
    '',
    'If you did not request a password reset, you can safely ignore this email.'
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#f8fafc; padding:24px; color:#0f172a;">
      <div style="max-width:480px; margin:0 auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:20px; overflow:hidden;">
        <div style="background:#171717; padding:20px 24px; border-bottom:4px solid #FFE500;">
          <span style="display:inline-block; background:#FFE500; color:#171717; font-weight:900; font-size:13px; padding:4px 10px; border-radius:8px; letter-spacing:0.5px;">JESFI SECURITY</span>
          <h1 style="color:#ffffff; font-size:18px; margin:12px 0 0 0;">Password Reset Code</h1>
        </div>
        <div style="padding:24px;">
          <p style="margin:0 0 12px 0; font-size:14px; color:#334155;">Hello <strong>${safeName}</strong>,</p>
          <p style="margin:0 0 20px 0; font-size:14px; line-height:1.6; color:#475569;">
            Use the 6-digit verification code below to reset your JesFi portal password:
          </p>
          <div style="background:#fefce8; border:2px dashed #facc15; border-radius:14px; padding:18px; text-align:center; margin-bottom:20px;">
            <span style="font-family:monospace; font-size:32px; font-weight:900; letter-spacing:8px; color:#171717;">${safeCode}</span>
          </div>
          <p style="margin:0 0 8px 0; font-size:12px; color:#64748b;">
            This verification code will expire in <strong>${expiryMinutes} minutes</strong> and can only be used once.
          </p>
          <p style="margin:0; font-size:12px; color:#94a3b8;">
            If you did not request this reset, please ignore this email or sign in and rotate your password.
          </p>
        </div>
      </div>
    </div>
  `;

  return sendEmail({
    to: toEmail,
    subject,
    text,
    html
  });
}

/**
 * Dispatches a branded 6-digit Customer Login OTP email via Brevo REST API.
 */
async function sendOtpEmail({ to, code, expiryMinutes = 5 }) {
  const apiKey = cleanEnv(process.env.BREVO_API_KEY);
  const fromEnv = cleanEnv(process.env.EMAIL_FROM);
  if (!apiKey) {
    console.error('[emailService.sendOtpEmail] Missing BREVO_API_KEY in environment.');
    throw new Error('Email OTP service is not configured (missing BREVO_API_KEY).');
  }
  if (!fromEnv) {
    console.warn('[emailService.sendOtpEmail] EMAIL_FROM is not set; using fallback sender address.');
  }

  const safeCode = escapeHtml(code);
  const subject = `${code} is your JesFi verification code`;

  const text = [
    'Welcome to JesFi!',
    '',
    `Your 6-digit verification code is: ${code}`,
    `This code expires in ${expiryMinutes} minutes.`,
    '',
    'If you did not request this code, you can safely ignore this email.'
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#f8fafc; padding:24px; color:#171717;">
      <div style="max-width:480px; margin:0 auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:20px; overflow:hidden;">
        <div style="background:#171717; padding:20px 24px; border-bottom:4px solid #FFE500;">
          <span style="display:inline-block; background:#FFE500; color:#171717; font-weight:900; font-size:13px; padding:4px 10px; border-radius:8px; letter-spacing:0.5px;">JESFI</span>
          <h1 style="color:#ffffff; font-size:18px; margin:12px 0 0 0;">Your Login Verification Code</h1>
        </div>
        <div style="padding:24px;">
          <p style="margin:0 0 18px 0; font-size:14px; line-height:1.6; color:#475569;">
            Enter the 6-digit code below in the JesFi app to sign in:
          </p>
          <div style="background:#fefce8; border:2px dashed #facc15; border-radius:14px; padding:18px; text-align:center; margin-bottom:20px;">
            <span style="font-family:monospace; font-size:32px; font-weight:900; letter-spacing:8px; color:#171717;">${safeCode}</span>
          </div>
          <p style="margin:0 0 8px 0; font-size:12px; color:#64748b;">
            This code will expire in <strong>${expiryMinutes} minutes</strong> and can only be used once.
          </p>
          <p style="margin:0; font-size:12px; color:#94a3b8;">
            If you did not request this code, you can safely ignore this email.
          </p>
        </div>
      </div>
    </div>
  `;

  try {
    return await sendViaBrevo({ to, subject, html, text });
  } catch (err) {
    console.error(`[emailService.sendOtpEmail] Brevo delivery failed for ${to}:`, err.message);
    throw err;
  }
}

module.exports = {
  isConfigured,
  getActiveProvider,
  sendEmail,
  sendOtpEmail,
  sendPasswordResetOtpEmail
};
