import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(bytes: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(text: string): Buffer {
  let bits = 0, value = 0; const out: number[] = [];
  for (const char of text.toUpperCase().replace(/=+$/g, '')) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) throw new Error('Invalid base32 TOTP secret');
    value = (value << 5) | digit; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export const newTotpSecret = () => base32Encode(randomBytes(20));

export function totpAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const value = ((digest[offset]! & 0x7f) << 24) | (digest[offset + 1]! << 16) | (digest[offset + 2]! << 8) | digest[offset + 3]!;
  return String(value % 1_000_000).padStart(6, '0');
}

/** Return the accepted RFC 6238 time step; callers persist it to prevent replay. */
export function verifyTotp(secret: string, code: string, now = Date.now(), lastStep = -1): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / 30_000);
  for (const step of [current - 1, current, current + 1]) {
    if (step <= lastStep) continue;
    const expected = Buffer.from(totpAt(secret, step)); const supplied = Buffer.from(code);
    if (timingSafeEqual(expected, supplied)) return step;
  }
  return null;
}

function encryptionKey(hexKey: string): Buffer {
  if (!/^[a-f0-9]{64}$/i.test(hexKey)) throw new Error('MFA_ENCRYPTION_KEY must be 32 bytes encoded as 64 hexadecimal characters');
  return Buffer.from(hexKey, 'hex');
}
/** Versioned envelope: version byte, 12-byte IV, 16-byte GCM tag, ciphertext. */
export function encryptTotpSecret(secret: string, hexKey: string): Buffer {
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', encryptionKey(hexKey), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), ciphertext]);
}
export function decryptTotpSecret(envelope: Buffer, hexKey: string): string {
  if (envelope.length < 30 || envelope[0] !== 1) throw new Error('Invalid encrypted TOTP secret');
  const iv = envelope.subarray(1, 13), tag = envelope.subarray(13, 29), ciphertext = envelope.subarray(29);
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(hexKey), iv); decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function newRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => randomBytes(16).toString('hex'));
}
export const recoveryCodeHash = (code: string) => createHash('sha256').update(code.toLowerCase()).digest('hex');
