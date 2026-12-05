import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createRecoveryCodes,
  decodeBase32,
  decryptSecret,
  encodeBase32,
  encryptSecret,
  matchingStep,
  recoveryHash,
  totpCode,
} from '../src/totp.js';

test('RFC 6238 SHA-1 test vectors', () => {
  const seed = Buffer.from('12345678901234567890');
  for (const [seconds, expected] of [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])
    assert.equal(totpCode(seed, Math.floor(seconds / 30), 8), expected);
});

test('secret encryption, window, and replay prevention', () => {
  const old = process.env.TOTP_ENCRYPTION_KEY;
  process.env.TOTP_ENCRYPTION_KEY = 'ab'.repeat(32);
  try {
    const seed = Buffer.from('12345678901234567890');
    assert.equal(encodeBase32(Buffer.from('foo')), 'MZXW6');
    assert.deepEqual(decodeBase32(encodeBase32(seed)), seed);
    assert.deepEqual(decryptSecret(encryptSecret(seed)), seed);
    const step = 12345;
    const code = totpCode(seed, step);
    assert.equal(matchingStep(seed, code, step * 30000), BigInt(step));
    assert.equal(matchingStep(seed, code, (step + 1) * 30000), BigInt(step));
    assert.equal(matchingStep(seed, code, step * 30000, BigInt(step)), null);
  } finally {
    if (old === undefined) delete process.env.TOTP_ENCRYPTION_KEY;
    else process.env.TOTP_ENCRYPTION_KEY = old;
  }
});

test('recovery codes are unique and hashable', () => {
  const codes = createRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  assert(codes.every((code) => /^[A-F0-9]{32}$/.test(code)));
  assert.equal(recoveryHash(codes[0]), recoveryHash(codes[0].toLowerCase()));
});
