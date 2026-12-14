import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

// Restrict delivery to one unambiguous mailbox, not an SMTP address list.
export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254) return null;
  const [local, domain, extra] = email.split('@');
  if (extra !== undefined || !local || !domain || local.length > 64 ||
      !/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local) ||
      local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  const labels = domain.split('.');
  if (labels.length < 2 || labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  return email;
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const copy = {
  en: {
    subject: 'Your M2U & Top-Up sign-in code',
    title: 'Verify your sign-in',
    body: 'Enter this one-time code to continue. It expires in 5 minutes and can only be used once.',
    ignore: 'If you did not request this code, you can ignore this message.',
  },
  'ps-AF': {
    subject: 'ستاسو د M2U او Top-Up د ننوتلو کوډ',
    title: 'خپل ننوتل تایید کړئ',
    body: 'د دوام لپاره دا یوځلي کوډ ولیکئ. کوډ په ۵ دقیقو کې پای ته رسېږي او یوازې یو ځل کارول کېږي.',
    ignore: 'که تاسو دا کوډ نه وي غوښتلی، دا پیغام له پامه وغورځوئ.',
  },
  'fa-AF': {
    subject: 'کد ورود M2U & Top-Up شما',
    title: 'ورود خود را تأیید کنید',
    body: 'برای ادامه این کد یک‌بارمصرف را وارد کنید. کد پس از ۵ دقیقه منقضی می‌شود و فقط یک‌بار قابل استفاده است.',
    ignore: 'اگر این کد را درخواست نکرده‌اید، این پیام را نادیده بگیرید.',
  },
};

function smtpOptions(env = process.env) {
  const host = env.SMTP_HOST?.trim();
  const port = Number(env.SMTP_PORT);
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASSWORD;
  const from = env.SMTP_FROM?.trim();
  const secure = String(env.SMTP_SECURE ?? '').toLowerCase() === 'true';
  const testLoopback = env.NODE_ENV === 'test' && !env.VERCEL && env.SMTP_ALLOW_INSECURE_TEST === 'true' &&
    ['localhost', '127.0.0.1', '::1'].includes(host?.toLowerCase());
  if (testLoopback && Number.isInteger(port) && port >= 1024 && port <= 65535)
    return { host, port, secure: false, requireTLS: false, ignoreTLS: true, auth: { user, pass }, from };
  if (!host || !user || !pass || !from || ![465, 587].includes(port) || (port === 465) !== secure)
    throw Object.assign(new Error('Email delivery is unavailable'), { status: 503 });
  return {
    host,
    port,
    secure,
    requireTLS: port === 587,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2', ...(env.SMTP_CA_CERT ? { ca: env.SMTP_CA_CERT } : {}) },
    from,
  };
}

export function assertEmailOtpConfiguration(env = process.env) {
  if (!/^[a-f0-9]{64}$/i.test(env.EMAIL_OTP_HMAC_KEY ?? ''))
    throw new Error('EMAIL_OTP_HMAC_KEY must be a random 32-byte hex key');
  smtpOptions(env);
}

export function generateEmailOtp() {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function emailOtpHmac({ challengeHash, userId, recipient, purpose, code, state = '' }, key = process.env.EMAIL_OTP_HMAC_KEY) {
  if (!/^[a-f0-9]{64}$/i.test(key ?? ''))
    throw Object.assign(new Error('Email OTP is not configured'), { status: 503 });
  return createHmac('sha256', Buffer.from(key, 'hex'))
    .update(`${challengeHash}\n${userId}\n${recipient.toLowerCase()}\n${purpose}\n${state}\n${code}`)
    .digest('hex');
}

export function emailOtpMatches(expected, actual, context, key = process.env.EMAIL_OTP_HMAC_KEY) {
  if (!/^[a-f0-9]{64}$/i.test(expected ?? '') || !/^\d{6}$/.test(actual ?? '')) return false;
  const expectedBuffer = Buffer.from(expected, 'hex');
  const actualBuffer = Buffer.from(emailOtpHmac({ ...context, code: actual }, key), 'hex');
  return timingSafeEqual(expectedBuffer, actualBuffer);
}

export function buildEmailOtpMessage({ code, language = 'en', systemName = 'M2U & Top-Up', companyName = 'Afghan Power' }) {
  if (!/^\d{6}$/.test(code)) throw new Error('Invalid email verification code');
  language = Object.hasOwn(copy, language) ? language : 'en';
  const text = copy[language];
  const safeName = escapeHtml(systemName);
  const safeCompany = escapeHtml(companyName);
  const direction = language === 'en' ? 'ltr' : 'rtl';
  const html = `<!doctype html><html lang="${language}" dir="${direction}"><body style="margin:0;background:#f3f5f8;font-family:Arial,sans-serif;color:#172033"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border-radius:16px;padding:32px"><tr><td><div style="font-size:13px;font-weight:700;color:#3568d4">${safeCompany}</div><h1 style="font-size:24px;margin:18px 0 10px">${text.title}</h1><p style="font-size:15px;line-height:1.6;color:#4b5565">${text.body}</p><div dir="ltr" style="margin:24px 0;padding:18px;text-align:center;background:#f3f6fc;border-radius:12px;font-size:32px;font-weight:700;letter-spacing:8px">${code}</div><p style="font-size:13px;line-height:1.5;color:#667085">${text.ignore}</p><hr style="border:0;border-top:1px solid #e7eaf0;margin:24px 0"><div style="font-size:12px;color:#818a99">${safeName}</div></td></tr></table></td></tr></table></body></html>`;
  return { subject: text.subject, text: `${text.title}\n\n${text.body}\n\n${code}\n\n${text.ignore}`, html };
}

export async function sendEmailOtp({ to, code, language, systemName, companyName }, env = process.env) {
  const recipient = normalizeEmail(to);
  if (!recipient) throw new Error('Invalid email recipient');
  const options = smtpOptions(env);
  const { default: nodemailer } = await import('nodemailer');
  const { from, ...transportOptions } = options;
  const transporter = nodemailer.createTransport(transportOptions);
  const message = buildEmailOtpMessage({ code, language, systemName, companyName });
  try {
    const info = await transporter.sendMail({ from, to: { address: recipient, name: '' }, ...message, disableFileAccess: true, disableUrlAccess: true });
    if (!info.accepted?.some((address) => address.toLowerCase() === recipient))
      throw new Error('Email delivery was not accepted');
  } finally {
    transporter.close();
  }
}
