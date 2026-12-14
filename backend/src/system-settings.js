import sharp from 'sharp';

const displayDefaults = {
  defaultLanguage: 'en',
  timeZone: 'Asia/Kabul',
  dateFormat: 'locale',
  hourCycle: '24',
  numberFormat: 'latin',
  displayCurrency: 'AFN',
  currencyDisplay: 'code',
  decimalFormat: 'fixed',
  thousandsSeparator: true,
};
const displayOptions = {
  defaultLanguage: ['en', 'ps-AF', 'fa-AF'],
  dateFormat: ['locale', 'ymd', 'dmy', 'mdy'],
  hourCycle: ['12', '24'],
  numberFormat: ['latin', 'locale'],
  displayCurrency: ['AFN', 'USD'],
  currencyDisplay: ['code', 'symbol'],
  decimalFormat: ['fixed', 'trim'],
};
const timeZones = new Set(['UTC', 'Asia/Kabul', ...Intl.supportedValuesOf('timeZone')]);
const securityRanges = {
  passwordMinLength: [12, 64],
  sessionTimeoutMinutes: [15, 480],
  loginAttemptLimit: [3, 10],
};
const securityDefaults = {
  passwordMinLength: 12,
  sessionTimeoutMinutes: 480,
  loginAttemptLimit: 10,
  requireAdminEmailOtp: true,
  requireEmailOtp: false,
  publicRegistrationEnabled: true,
  registrationRequiresApproval: null,
};
const securitySelect = Object.fromEntries(Object.keys(securityDefaults).map((key) => [key, true]));
export const isDemoMode = () => String(process.env.DEMO_MODE ?? '').trim().toLowerCase() === 'true';
const isProduction = () => process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
export function registrationStatus(settings) {
  const registrationDefault = isProduction() ? 'false' : 'true';
  const registrationBlockedByEnvironment = isDemoMode() ||
    String(process.env.PUBLIC_REGISTRATION_ENABLED ?? registrationDefault).trim().toLowerCase() !== 'true';
  const approvalEnv = process.env.REGISTRATION_REQUIRE_ADMIN_APPROVAL?.trim().toLowerCase();
  const approvalRequiredByEnvironment = approvalEnv !== undefined && approvalEnv !== 'false';
  return {
    enabled: !registrationBlockedByEnvironment && settings.publicRegistrationEnabled,
    requireApproval: approvalRequiredByEnvironment || (settings.registrationRequiresApproval ?? approvalEnv !== 'false'),
    registrationBlockedByEnvironment,
    approvalRequiredByEnvironment,
  };
}

export async function readSecuritySettings(db) {
  const settings = await db.systemSettings.findUnique({ where: { id: 1 }, select: securitySelect }) ?? securityDefaults;
  return { ...settings, requireAdminEmailOtp: true };
}

export function needsSettingsReauthentication(body) {
  return Object.keys(body ?? {}).some((key) => Object.hasOwn(securityDefaults, key));
}

const defaults = {
  systemName: 'M2U & Top-Up',
  companyName: 'Afghan Power',
  email: '',
  phone: '',
  address: '',
  website: '',
  ...displayDefaults,
  ...securityDefaults,
};
const limits = { systemName: 100, companyName: 100, email: 254, phone: 32, address: 500, website: 512 };
const logoLimit = 2 * 1024 * 1024;

function invalid(field) {
  throw Object.assign(new Error(`Invalid setting: ${field}`), { status: 400 });
}

function view(row) {
  const fields = Object.fromEntries(Object.keys(defaults).map((key) => [key, row?.[key] ?? defaults[key]]));
  fields.requireAdminEmailOtp = true;
  return {
    ...fields,
    registration: registrationStatus(fields),
    logo: row?.logo ? `data:${row.logoMime};base64,${Buffer.from(row.logo).toString('base64')}` : null,
  };
}

export function publicBranding({ systemName, companyName, logo }) {
  return { systemName, companyName, logo };
}

export async function readSettings(db) {
  return view(await db.systemSettings.findUnique({ where: { id: 1 } }));
}

export async function readDisplayPreferences(db) {
  const select = Object.fromEntries(Object.keys(displayDefaults).map((key) => [key, true]));
  return await db.systemSettings.findUnique({ where: { id: 1 }, select }) ?? displayDefaults;
}

function validatePreference(key, value) {
  const valid = key === 'timeZone' ? timeZones.has(value)
    : key === 'thousandsSeparator' ? typeof value === 'boolean'
    : displayOptions[key].includes(value);
  if (!valid) invalid(key);
  return value;
}

function validateSecurity(key, value) {
  if (key === 'requireAdminEmailOtp' && value !== true) invalid(key);
  if (Object.hasOwn(securityRanges, key)) {
    const [min, max] = securityRanges[key];
    if (!Number.isInteger(value) || value < min || value > max) invalid(key);
  } else if (typeof value !== 'boolean') invalid(key);
  return value;
}

async function decodeLogo(value) {
  if (value === null) return { logo: null, logoMime: null };
  if (typeof value !== 'string' || value.length > Math.ceil(logoLimit / 3) * 4 + 32) invalid('logo');
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) invalid('logo');
  const [, format, encoded] = match;
  const input = Buffer.from(encoded, 'base64');
  if (!input.length || input.length > logoLimit || input.toString('base64') !== encoded) invalid('logo');
  try {
    const image = sharp(input, { failOn: 'warning', limitInputPixels: 16_000_000 });
    const metadata = await image.metadata();
    if (metadata.format !== format || (metadata.pages ?? 1) !== 1) invalid('logo');
    const logo = await image.autoOrient().toFormat(format).toBuffer();
    if (logo.length > logoLimit) invalid('logo');
    return { logo, logoMime: `image/${format}` };
  } catch {
    invalid('logo');
  }
}

function validateText(key, value) {
  if (typeof value !== 'string' || value.length > limits[key]) invalid(key);
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code === 127 || (code < 32 && !(key === 'address' && (code === 10 || code === 13)))) invalid(key);
  }
  const text = value.trim();
  if ((key === 'systemName' || key === 'companyName') && !text) invalid(key);
  if (key === 'email' && text && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) invalid(key);
  if (key === 'phone' && text) {
    const digits = text.replace(/\D/g, '');
    if (!/^\+?[0-9](?:[0-9 ().-]*[0-9])?$/.test(text) || digits.length < 7 || digits.length > 15) invalid(key);
  }
  if (key === 'website' && text) {
    let url;
    try { url = new URL(text); } catch { invalid(key); }
    if (!/^https?:\/\//i.test(text) || url.username || url.password) invalid(key);
  }
  return text;
}

export async function updateSettings(tx, audit, actor, body, reauthenticate) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('body');
  const sensitive = needsSettingsReauthentication(body);
  const keys = Object.keys(body).filter((key) => !sensitive || key !== 'password');
  if (!keys.length || keys.some((key) => key !== 'logo' && !Object.hasOwn(defaults, key))) invalid('body');

  const data = {};
  for (const key of keys) {
    if (key !== 'logo') {
      data[key] = Object.hasOwn(displayDefaults, key)
        ? validatePreference(key, body[key])
        : Object.hasOwn(securityDefaults, key) ? validateSecurity(key, body[key]) : validateText(key, body[key]);
    }
  }
  if (Object.hasOwn(body, 'logo')) Object.assign(data, await decodeLogo(body.logo));

  return tx(async (db) => {
    const current = await db.user.findUnique({ where: { id: actor.id } });
    if (!current?.active || current.role !== 'ADMIN')
      throw Object.assign(new Error('Forbidden'), { status: 403 });
    if (sensitive) {
      const old = await readSecuritySettings(db);
      await reauthenticate(db, current, old.requireAdminEmailOtp || data.requireAdminEmailOtp === true);
      if (data.requireEmailOtp === true && !old.requireEmailOtp) {
        // Existing password-only sessions must not survive enabling OTP.
        await db.session.deleteMany({ where: { user: { role: { not: 'ADMIN' } } } });
        await db.loginChallenge.deleteMany({});
      }
      if (data.sessionTimeoutMinutes < old.sessionTimeoutMinutes) {
        // Persist the shorter expiry so a later policy increase cannot revive an expired session.
        await db.$executeRaw`
          UPDATE "Session"
          SET "expiresAt" = LEAST("expiresAt", "createdAt" + ${data.sessionTimeoutMinutes} * INTERVAL '1 minute')
          WHERE "expiresAt" > "createdAt" + ${data.sessionTimeoutMinutes} * INTERVAL '1 minute'
        `;
      }
    }
    const saved = await db.systemSettings.upsert({
      where: { id: 1 },
      create: { ...data, id: 1 },
      update: data,
    });
    await audit(db, actor, 'UPDATE_SYSTEM_SETTINGS', keys.sort().join(','));
    return view(saved);
  });
}
