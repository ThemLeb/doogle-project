import assert from 'node:assert/strict';
import test from 'node:test';
import { decryptTotpSecret, encryptTotpSecret, totpCode, verifyTotp } from '../src/security.js';

test('TOTP matches the RFC 6238 SHA-1 six-digit vector', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(totpCode(secret, 59_000), '287082');
  assert.equal(verifyTotp(secret, '287082', 59_000), true);
  assert.equal(verifyTotp(secret, '287083', 59_000), false);
  assert.equal(verifyTotp(secret, 'not-a-code', 59_000), false);
});

test('authenticator seeds encrypt and decrypt with AES-256-GCM', () => {
  const key = 'a'.repeat(64);
  const encrypted = encryptTotpSecret('JBSWY3DPEHPK3PXP', key);
  assert.notEqual(encrypted, 'JBSWY3DPEHPK3PXP');
  assert.equal(decryptTotpSecret(encrypted, key), 'JBSWY3DPEHPK3PXP');
  assert.throws(() => decryptTotpSecret(encrypted, 'b'.repeat(64)));
});
