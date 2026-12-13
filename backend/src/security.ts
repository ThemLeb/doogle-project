import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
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
