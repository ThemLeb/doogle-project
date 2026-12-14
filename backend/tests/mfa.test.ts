import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decryptTotpSecret, encryptTotpSecret, newRecoveryCodes, recoveryCodeHash, totpAt, verifyTotp } from '../src/mfa.js';

test('TOTP matches the RFC 6238 SHA-1 vector and rejects replayed steps', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // ASCII 12345678901234567890
  const step = 1;
  const code = totpAt(secret, step);
  assert.equal(code, '287082');
  assert.equal(verifyTotp(secret, code, 59_000), step);
  assert.equal(verifyTotp(secret, code, 59_000, step), null);
  assert.equal(verifyTotp(secret, 'bad', 59_000), null);
});

test('TOTP secrets use authenticated encryption and reject tampering or a wrong key', () => {
  const key = 'ab'.repeat(32); const enc = encryptTotpSecret('MYBASE32SECRET', key);
  assert.equal(decryptTotpSecret(enc, key), 'MYBASE32SECRET');
  const changed = Buffer.from(enc); changed[changed.length - 1] ^= 1;
  assert.throws(() => decryptTotpSecret(changed, key));
  assert.throws(() => decryptTotpSecret(enc, 'cd'.repeat(32)));
});

test('recovery codes have high entropy, are stored only as hashes, and normalize case', () => {
  const codes = newRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.ok(codes.every((code) => /^[a-f0-9]{32}$/.test(code)));
  assert.equal(recoveryCodeHash(codes[0]!.toUpperCase()), recoveryCodeHash(codes[0]!));
  assert.notEqual(recoveryCodeHash(codes[0]!), recoveryCodeHash(codes[1]!));
});
