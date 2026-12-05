import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const reject = (message = 'Invalid second factor', status = 401) => {
  throw Object.assign(new Error(message), { status });
};

function encryptionKey() {
  const value = process.env.TOTP_ENCRYPTION_KEY;
  if (!/^[a-f0-9]{64}$/i.test(value ?? ''))
    reject('TOTP encryption key is not configured', 503);
  return Buffer.from(value, 'hex');
}

export function encodeBase32(bytes) {
  let bits = 0,
    value = 0,
    output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(value >>> (bits -= 5)) & 31];
    }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

export function decodeBase32(input) {
  if (typeof input !== 'string' || !/^[A-Z2-7]+$/.test(input))
    reject('Invalid TOTP seed', 400);
  let bits = 0,
    value = 0;
  const bytes = [];
  for (const letter of input) {
    value = (value << 5) | alphabet.indexOf(letter);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits -= 8)) & 255);
    }
  }
  return Buffer.from(bytes);
}

export function encryptSecret(bytes) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

export function decryptSecret(value) {
  try {
    const data = Buffer.from(value, 'base64');
    if (data.length < 44) throw Error('Invalid encrypted seed');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      encryptionKey(),
      data.subarray(0, 12),
    );
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([
      decipher.update(data.subarray(28)),
      decipher.final(),
    ]);
  } catch (error) {
    if (error.status === 503) throw error;
    reject('TOTP secret is unavailable', 503);
  }
}

export function totpCode(seed, step, digits = 6) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', seed).update(counter).digest();
  const offset = hmac[19] & 15;
  const number = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return String(number).padStart(digits, '0');
}

export function matchingStep(seed, input, now = Date.now(), lastStep = -1n) {
  if (typeof input !== 'string' || !/^\d{6}$/.test(input)) return null;
  const submitted = Buffer.from(input);
  const current = Math.floor(now / 30000);
  for (const step of [current, current - 1]) {
    if (BigInt(step) <= BigInt(lastStep)) continue;
    if (timingSafeEqual(submitted, Buffer.from(totpCode(seed, step))))
      return BigInt(step);
  }
  return null;
}

export function createRecoveryCodes() {
  return Array.from({ length: 10 }, () =>
    randomBytes(16).toString('hex').toUpperCase(),
  );
}

export function recoveryHash(code) {
  return createHash('sha256').update(code.toUpperCase()).digest('hex');
}

export async function consumeFactor(tx, user, input) {
  if (!user.totpSecret) reject();
  const code = typeof input === 'string' ? input.trim() : '';
  if (/^\d{6}$/.test(code)) {
    const step = matchingStep(
      decryptSecret(user.totpSecret),
      code,
      Date.now(),
      user.totpLastStep,
    );
    if (step === null) reject();
    const changed = await tx.user.updateMany({
      where: {
        id: user.id,
        totpLastStep: { lt: step },
        totpSecret: user.totpSecret,
      },
      data: { totpLastStep: step },
    });
    if (changed.count !== 1) reject();
    return 'totp';
  }
  if (/^[A-F0-9]{32}$/i.test(code)) {
    const digest = recoveryHash(code);
    if (!user.totpRecoveryHashes.includes(digest)) reject();
    const changed = await tx.user.updateMany({
      where: {
        id: user.id,
        totpRecoveryHashes: { has: digest },
        totpSecret: user.totpSecret,
      },
      data: {
        totpRecoveryHashes: user.totpRecoveryHashes.filter(
          (hash) => hash !== digest,
        ),
      },
    });
    if (changed.count !== 1) reject();
    return 'recovery';
  }
  reject();
}
