import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
export const hashPassword = (p: string) => hash(p);
export const verifyPassword = (h: string, p: string) => verify(h, p).catch(() => false);
let dummy: Promise<string> | undefined;
/** Verifies against a throwaway hash so unknown emails take as long as known ones. */
export const fakeVerify = async (p: string) => { dummy ??= hash('doogle-dummy-password'); await verify(await dummy, p).catch(() => false); };
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
export const newOtp = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
export const otpHash = (secret: string, userId: string, purpose: string, code: string) => createHmac('sha256', secret).update(`${userId}:${purpose}:${code}`).digest('hex');
export const safeEqual = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
export const passwordOk = (p: string) => p.length >= 10 && p.length <= 128 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /[0-9]/.test(p);


const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newTotpSecret = () => {
  const data = randomBytes(20);
  let bits = 0, value = 0, out = '';
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += BASE32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) out += BASE32[(value << (5 - bits)) & 31];
  return out;
};
function base32Bytes(secret: string) {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const char of secret.toUpperCase().replace(/=+$/g, '')) {
    const digit = BASE32.indexOf(char);
    if (digit < 0) throw new Error('Invalid authenticator secret');
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function mfaKey(hex: string) {
  if (!/^[a-f0-9]{64}$/i.test(hex)) throw new Error('MFA_ENCRYPTION_KEY must be 32 bytes encoded as 64 hexadecimal characters');
  return Buffer.from(hex, 'hex');
}
export function encryptTotpSecret(secret: string, keyHex: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', mfaKey(keyHex), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}
export function decryptTotpSecret(value: string, keyHex: string) {
  const [ivText, tagText, encryptedText, extra] = value.split('.');
  if (!ivText || !tagText || !encryptedText || extra) throw new Error('Invalid encrypted authenticator secret');
  const decipher = createDecipheriv('aes-256-gcm', mfaKey(keyHex), Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedText, 'base64url')), decipher.final()]).toString('utf8');
}
export function totpCode(secret: string, timestamp = Date.now()) {
  const counter = BigInt(Math.floor(timestamp / 30_000));
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(counter);
  const digest = createHmac('sha1', base32Bytes(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | ((digest[offset + 1] & 0xff) << 16) | ((digest[offset + 2] & 0xff) << 8) | (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}
export function matchingTotpStep(secret: string, code: string, timestamp = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  try {
    const current = Math.floor(timestamp / 30_000);
    for (const drift of [-1, 0, 1]) {
      const candidate = current + drift;
      if (candidate > 0 && safeEqual(totpCode(secret, candidate * 30_000), code)) return candidate;
    }
  } catch { return null; }
  return null;
}
export function verifyTotp(secret: string, code: string, timestamp = Date.now()) {
  return matchingTotpStep(secret, code, timestamp) !== null;
}
