import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { createPrivateKey, createPublicKey, randomUUID, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type pg from 'pg';
import type { Config } from './config.js';
import { tx, type Ctx } from './db.js';
import type { Captcha, Notifier } from './providers.js';
import { decryptTotpSecret, encryptTotpSecret, fakeVerify, hashPassword, newOtp, newToken, newTotpSecret, otpHash, passwordOk, safeEqual, sha256, verifyPassword, verifyTotp, matchingTotpStep } from './security.js';
import { registerIdentityRoutes } from './identity.js';
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse, type AuthenticatorTransport, type AuthenticationResponseJSON, type RegistrationResponseJSON, type WebAuthnCredential } from '@simplewebauthn/server';

export type Deps = { pool: pg.Pool; config: Config; notifier: Notifier; captcha: Captcha };
type User = { id: string; accountType: 'job_seeker' | 'job_poster' | 'admin'; roles: string[]; mfaVerifiedAt?: Date | string | null };
type Req = Request & { user?: User };
class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const h = (fn: (req: Req, res: Response) => Promise<unknown>): RequestHandler => (req, res, next) => { fn(req as Req, res).catch(next); };

const SESSION_DAYS = 7, MAX_FAILS = 5, LOCK_MINUTES = 15, MAX_OTP_ATTEMPTS = 5, OWNER_STEP_UP_MS = 10 * 60_000;
const mobile = z.string().transform((s) => s.replace(/[\s-]/g, '')).transform((s) => (/^0\d{9}$/.test(s) ? '+27' + s.slice(1) : s)).refine((s) => /^\+[0-9]{9,15}$/.test(s), 'Invalid mobile number');
const email = z.string().trim().toLowerCase().email().max(254);
const channelEnum = z.enum(['email', 'mobile']);
const password = z.string().max(128).refine(passwordOk, 'Password needs 10+ characters with upper case, lower case and a number');

export function createApp(d: Deps) {
  const { pool, config, notifier } = d;
  const app = express();
  app.disable('x-powered-by');
  if (config.TRUST_PROXY_HOPS > 0) app.set('trust proxy', config.TRUST_PROXY_HOPS);
  // helmet's default Content-Security-Policy includes `upgrade-insecure-requests`, which makes browsers fetch the page's own CSS/JS over https.
  // That breaks a development server reached over plain http (for example http://192.168.x.x:3000), so it is only kept in production.
  // Everything else stays at helmet's defaults: scripts only from this origin, no inline scripts or event handlers.
  app.use(helmet({ contentSecurityPolicy: { useDefaults: true, directives: { 'upgrade-insecure-requests': config.NODE_ENV === 'production' ? [] : null } } }));
  // The website (../web) is served from the same origin as the API, so no CORS is needed and the SameSite=Strict session cookie keeps working.
  // Mounted before sessions and rate limits so images, CSS and scripts do not cost a database lookup.
  // The production website is served by Next.js. Do not expose the legacy static pages directly:
  // their forms do not render Turnstile and would fail against production CAPTCHA enforcement.
  if (config.NODE_ENV !== 'production') app.use(express.static(config.WEB_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web'), { index: 'index.html', dotfiles: 'ignore', maxAge: 0 }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  // CSRF defence: cookies are SameSite=Strict, and browsers' Origin header must match on state-changing requests.
  app.use((req, res, next) => {
    const o = req.headers.origin;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && o && o !== config.ALLOWED_ORIGIN) return void res.status(403).json({ error: 'Origin not allowed' });
    next();
  });
  app.use(rateLimit({ windowMs: 15 * 60_000, limit: 600, standardHeaders: true, legacyHeaders: false }));
  const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: config.AUTH_RATE_MAX, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Try again later.' } });
  const mfaLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many authenticator attempts. Try again later.' } });

  // ---- sessions ----
  app.use(async (req: Req, _res, next) => {
    try {
      const tok = req.cookies?.doogle_session as string | undefined;
      if (tok) {
        const r = await tx(pool, { system: true }, (c) => c.query(
          `SELECT u.id, u.account_type, s.mfa_verified_at AS "mfaVerifiedAt", ARRAY(SELECT role::text FROM user_roles WHERE user_id = u.id) AS roles
           FROM user_sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.status = 'active' AND u.deleted_at IS NULL`, [sha256(tok)]));
        if (r.rows[0]) req.user = { id: r.rows[0].id, accountType: r.rows[0].account_type, roles: r.rows[0].roles, mfaVerifiedAt: r.rows[0].mfaVerifiedAt };
      }
      next();
    } catch (e) { next(e); }
  });

  const auth = (req: Req) => { if (!req.user) throw new HttpError(401, 'Please log in'); return req.user; };
  const asType = (req: Req, t: User['accountType']) => { const u = auth(req); if (u.accountType !== t) throw new HttpError(403, 'Not allowed for this account type'); return u; };
  const ctxOf = (u: User): Ctx => ({ userId: u.id, staff: u.roles.length > 0, role: u.accountType });
  const webauthnRpId = new URL(config.ALLOWED_ORIGIN).hostname;
  const ownerProofSigningKey = () => {
    if (!config.OWNER_PROOF_PRIVATE_KEY_B64) throw new HttpError(503, 'Owner proof signing is not configured');
    try {
      return createPrivateKey({ key: Buffer.from(config.OWNER_PROOF_PRIVATE_KEY_B64, 'base64'), format: 'der', type: 'pkcs8' });
    } catch {
      throw new HttpError(503, 'Owner proof signing key is invalid');
    }
  };
  const encodeProofPart = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const signOwnerProof = (ownerRef: string, ownerName: string) => {
    const now = Math.floor(Date.now() / 1000);
    const header = encodeProofPart({ alg: 'EdDSA', typ: 'DoogleOwnerProof' });
    const payload = encodeProofPart({
      iss: 'Doogle', aud: 'doogle-owner-proof', ownerRef, name: ownerName,
      role: 'Doogle owner', jti: randomUUID(), iat: now, exp: now + 300,
    });
    const signingInput = header + '.' + payload;
    const signature = cryptoSign(null, Buffer.from(signingInput), ownerProofSigningKey()).toString('base64url');
    return { proof: signingInput + '.' + signature, expiresAt: new Date((now + 300) * 1000).toISOString() };
  };

  const cookieOpts = { httpOnly: true, sameSite: 'strict' as const, secure: config.NODE_ENV === 'production' || config.COOKIE_SECURE === 'true', path: '/' };

  const trySend = async (fn: () => Promise<void>) => { try { await fn(); return true; } catch (e) { console.error('message delivery failed:', (e as Error).message); return false; } };
  async function issueOtp(c: pg.PoolClient, userId: string, purpose: string) {
    const code = newOtp();
    await c.query(`INSERT INTO otp_codes(user_id, purpose, code_hash, expires_at) VALUES ($1,$2,$3, now() + interval '10 minutes')`, [userId, purpose, otpHash(config.OTP_SECRET, userId, purpose, code)]);
    return code;
  }
  async function checkOtp(c: pg.PoolClient, userId: string, purpose: string, code: string) {
    const r = await c.query(`SELECT id, code_hash, attempts FROM otp_codes WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [userId, purpose]);
    const row = r.rows[0];
    if (!row) return false;
    if (row.attempts >= MAX_OTP_ATTEMPTS) throw new HttpError(429, 'Too many attempts. Request a new code.');
    if (!safeEqual(row.code_hash, otpHash(config.OTP_SECRET, userId, purpose, code))) { await c.query('UPDATE otp_codes SET attempts = attempts + 1 WHERE id=$1', [row.id]); return false; }
    await c.query('UPDATE otp_codes SET consumed_at = now() WHERE id=$1', [row.id]);
    return true;
  }
  async function runMatching(jobId: string) {
    try { await tx(pool, { system: true }, async (c) => { await c.query('SELECT match_job($1)', [jobId]); await c.query('SELECT queue_match_notifications($1)', [jobId]); }); }
    catch (e) { console.error('matching failed', jobId, e); }
  }
  const notify = (userId: string, type: string, title: string, body?: string, data?: Record<string, unknown>) => tx(pool, { system: true }, (c) =>
    c.query(`INSERT INTO notifications(user_id, type, channel, title, body, data) VALUES ($1,$2::notif_type,'in_app',$3,$4,COALESCE($5::jsonb,'{}'::jsonb))`, [userId, type, title, body ?? null, data ? JSON.stringify(data) : null]));

  // ================= AUTH =================
  const auth_ = express.Router();
  auth_.use(authLimiter);
  const registerSchema = z.object({
    fullName: z.string().trim().min(2).max(100), email, mobile, password,
    accountType: z.enum(['job_seeker', 'job_poster']), posterKind: z.enum(['individual', 'organisation']).optional(),
    provinceId: z.number().int().min(1).max(9), lat: z.number().min(-35).max(-22).optional(), lng: z.number().min(16).max(33).optional(),
    adultConfirmed: z.literal(true), acceptTerms: z.literal(true), acceptPrivacy: z.literal(true),
    marketingConsent: z.boolean().optional(), operationalNotifications: z.boolean().optional(), captchaToken: z.string().optional(),
  });
  auth_.post('/register', h(async (req, res) => {
    const b = registerSchema.parse(req.body);
    if (!(await d.captcha(b.captchaToken, req.ip))) throw new HttpError(400, 'Bot check failed');
    const pw = await hashPassword(b.password);
    let codes: { email: string; mobile: string };
    try {
      codes = await tx(pool, { system: true }, async (c) => {
        const u = await c.query(`INSERT INTO users(email, mobile, password_hash, account_type, adult_confirmed_at) VALUES ($1,$2,$3,$4,now()) RETURNING id`, [b.email, b.mobile, pw, b.accountType]);
        const id = u.rows[0].id as string;
        await c.query(`INSERT INTO user_profiles(user_id, full_name, province_id, lat, lng, poster_kind) VALUES ($1,$2,$3,$4,$5,$6)`,
          [id, b.fullName, b.provinceId, b.lat ?? null, b.lng ?? null, b.accountType === 'job_poster' ? (b.posterKind ?? 'individual') : null]);
        const consents: [string, string, boolean][] = [['terms', config.TERMS_VERSION, true], ['privacy', config.PRIVACY_VERSION, true], ['operational_notifications', config.PRIVACY_VERSION, b.operationalNotifications === true]];
        if (b.marketingConsent) consents.push(['marketing', config.PRIVACY_VERSION, true]);
        for (const [kind, ver, granted] of consents) await c.query(`INSERT INTO consent_records(user_id, kind, document_version, granted, ip, source) VALUES ($1,$2::consent_kind,$3,$4,$5,'registration')`, [id, kind, ver, granted, req.ip ?? null]);
        return { email: await issueOtp(c, id, 'email_verify'), mobile: await issueOtp(c, id, 'mobile_verify') };
      });
    } catch (e) { if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'Could not register with those details'); throw e; }
    const emailSent = await trySend(() => notifier.sendEmail(b.email, 'Verify your Doogle email', `Your Doogle verification code is ${codes.email}. It expires in 10 minutes. Doogle will never ask you to pay to apply for a job.`));
    const smsSent = await trySend(() => notifier.sendSms(b.mobile, `Doogle code: ${codes.mobile}. Never share this code with anyone.`));
    res.status(201).json({ message: 'Account created. Enter the codes we sent to verify your email and mobile number.', deliveryFailed: !(emailSent && smsSent) });
  }));
  auth_.post('/verify', h(async (req, res) => {
    const b = z.object({ email, channel: channelEnum, code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const out = await tx(pool, { system: true }, async (c) => {
      const u = await c.query('SELECT id FROM users WHERE email=$1 AND deleted_at IS NULL', [b.email]);
      if (!u.rows[0]) return { ok: false, active: false };
      const id = u.rows[0].id as string;
      if (!(await checkOtp(c, id, `${b.channel}_verify`, b.code))) return { ok: false, active: false };
      await c.query(b.channel === 'email' ? 'UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id=$1' : 'UPDATE users SET mobile_verified_at = COALESCE(mobile_verified_at, now()) WHERE id=$1', [id]);
      await c.query(`INSERT INTO verification_records(user_id, kind, state, provider, provider_ref) VALUES ($1,$2::verification_kind,'approved','otp','otp')`, [id, b.channel]);
      const a = await c.query(`UPDATE users SET status='active' WHERE id=$1 AND status='pending' AND email_verified_at IS NOT NULL AND mobile_verified_at IS NOT NULL AND adult_confirmed_at IS NOT NULL RETURNING id`, [id]);
      return { ok: true, active: a.rowCount === 1 };
    });
    if (!out.ok) throw new HttpError(400, 'Invalid or expired code');
    res.json({ verified: true, accountActive: out.active });
  }));
  auth_.post('/resend', h(async (req, res) => {
    const b = z.object({ email, channel: channelEnum }).parse(req.body);
    const sent = await tx(pool, { system: true }, async (c) => {
      const u = await c.query('SELECT id, mobile, email_verified_at, mobile_verified_at FROM users WHERE email=$1 AND deleted_at IS NULL', [b.email]);
      const row = u.rows[0];
      if (!row || (b.channel === 'email' ? row.email_verified_at : row.mobile_verified_at)) return null;
      const recent = await c.query(`SELECT 1 FROM otp_codes WHERE user_id=$1 AND purpose=$2 AND created_at > now() - interval '60 seconds'`, [row.id, `${b.channel}_verify`]);
      if (recent.rowCount) return null;
      return { code: await issueOtp(c, row.id, `${b.channel}_verify`), mobile: row.mobile as string };
    });
    if (sent) { if (b.channel === 'email') await trySend(() => notifier.sendEmail(b.email, 'Your Doogle code', `Your Doogle verification code is ${sent.code}.`)); else await trySend(() => notifier.sendSms(sent.mobile, `Doogle code: ${sent.code}.`)); }
    res.status(202).json({ message: 'If an unverified account exists, a new code has been sent.' });
  }));
  auth_.post('/login', h(async (req, res) => {
    const b = z.object({ email, password: z.string().max(128), captchaToken: z.string().optional() }).parse(req.body);
    if (!(await d.captcha(b.captchaToken, req.ip))) throw new HttpError(400, 'Bot check failed');
    const generic = new HttpError(401, 'Incorrect email or password');
    const row = (await tx(pool, { system: true }, (c) => c.query(`SELECT id, password_hash, status, failed_login_count, locked_until, ARRAY(SELECT role::text FROM user_roles WHERE user_id=users.id) AS roles FROM users WHERE email=$1 AND deleted_at IS NULL`, [b.email]))).rows[0];
    if (!row) { await fakeVerify(b.password); throw generic; }
    if (row.locked_until && new Date(row.locked_until) > new Date()) throw new HttpError(429, 'Too many attempts. Try again later.');
    const ok = await verifyPassword(row.password_hash, b.password);
    if (!ok) {
      await tx(pool, { system: true }, async (c) => {
        await c.query(`UPDATE users SET failed_login_count = failed_login_count + 1, locked_until = CASE WHEN failed_login_count + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END WHERE id=$1`, [row.id, MAX_FAILS, LOCK_MINUTES]);
        await c.query('INSERT INTO login_events(user_id, ip, user_agent, success) VALUES ($1,$2,$3,false)', [row.id, req.ip ?? null, req.get('user-agent') ?? null]);
      });
      throw generic;
    }
    if (row.status !== 'active') throw new HttpError(403, 'Please verify your email and mobile number first');
    if ((row.roles as string[]).includes('super_admin')) {
      if (!config.MFA_ENCRYPTION_KEY) throw new HttpError(503, 'Owner authenticator service is not configured');
      const mfaState = await tx(pool, { system: true }, async (c) => {
        const factor = await c.query('SELECT 1 FROM user_totp_factors WHERE user_id=$1 AND enabled=true', [row.id]);
        const passkeys = await c.query('SELECT 1 FROM owner_passkeys WHERE user_id=$1 AND revoked_at IS NULL LIMIT 1', [row.id]);
        return { factorEnabled: Boolean(factor.rowCount), passkeyAvailable: Boolean(passkeys.rowCount) };
      });
      const challenge = newToken();
      const purpose = mfaState.factorEnabled ? 'login' : 'enrollment';
      await tx(pool, { system: true }, (c) => c.query(`INSERT INTO mfa_login_challenges(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,$3,now()+interval '5 minutes')`, [sha256(challenge), row.id, purpose]));
      res.status(202).json({ mfaRequired: true, enrollmentRequired: !mfaState.factorEnabled, passkeyAvailable: mfaState.factorEnabled && mfaState.passkeyAvailable, challenge });
      return;
    }
    const token = newToken();
    const suspicious = await tx(pool, { system: true }, async (c) => {
      const seen = await c.query(`SELECT count(*) FILTER (WHERE success) AS total, count(*) FILTER (WHERE success AND ip = $2::inet) AS same FROM login_events WHERE user_id=$1`, [row.id, req.ip ?? null]);
      const sus = Number(seen.rows[0].total) > 0 && Number(seen.rows[0].same) === 0;
      await c.query('UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = now() WHERE id=$1', [row.id]);
      await c.query('INSERT INTO login_events(user_id, ip, user_agent, success, suspicious) VALUES ($1,$2,$3,true,$4)', [row.id, req.ip ?? null, req.get('user-agent') ?? null, sus]);
      await c.query(`INSERT INTO user_sessions(user_id, token_hash, ip, user_agent, expires_at) VALUES ($1,$2,$3,$4, now() + make_interval(days => $5))`, [row.id, sha256(token), req.ip ?? null, req.get('user-agent') ?? null, SESSION_DAYS]);
      if (sus) await c.query(`INSERT INTO notifications(user_id, type, channel, title, body) VALUES ($1,'security_alert','in_app','Sign-in from a new network','If this was not you, reset your password and log out of all devices.')`, [row.id]);
      return sus;
    });
    if (suspicious) await trySend(() => notifier.sendEmail(b.email, 'New Doogle sign-in', 'We noticed a sign-in from a new network. If this was not you, reset your password and log out of all devices.'));
    res.cookie('doogle_session', token, { ...cookieOpts, maxAge: SESSION_DAYS * 86_400_000 }).json({ ok: true });
  }));
  auth_.post('/totp/verify', mfaLimiter, h(async (req, res) => {
    const b = z.object({ challenge: z.string().regex(/^[A-Za-z0-9_-]{40,60}$/), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const encryptionKey = config.MFA_ENCRYPTION_KEY;
    if (!encryptionKey) throw new HttpError(503, 'Owner authenticator service is not configured');
    const token = newToken();
    const ok = await tx(pool, { system: true }, async (c) => {
      const cr = await c.query("SELECT token_hash,user_id,purpose,attempts FROM mfa_login_challenges WHERE token_hash=$1 AND purpose='login' AND consumed_at IS NULL AND expires_at>now() FOR UPDATE", [sha256(b.challenge)]);
      const challenge = cr.rows[0];
      if (!challenge || challenge.attempts >= MAX_OTP_ATTEMPTS) return false;
      const owner = await c.query("SELECT 1 FROM user_roles WHERE user_id=$1 AND role::text='super_admin'", [challenge.user_id]);
      const factor = await c.query("SELECT secret_encrypted,last_used_step FROM user_totp_factors WHERE user_id=$1 AND enabled=true", [challenge.user_id]);
      if (!owner.rowCount || !factor.rows[0]) {
        await c.query("UPDATE mfa_login_challenges SET consumed_at=now() WHERE token_hash=$1", [challenge.token_hash]);
        return false;
      }
      const secret = decryptTotpSecret(factor.rows[0].secret_encrypted, encryptionKey);
      const step = matchingTotpStep(secret, b.code);
      if (step === null || (factor.rows[0].last_used_step !== null && step <= Number(factor.rows[0].last_used_step))) {
        await c.query("UPDATE mfa_login_challenges SET attempts=attempts+1 WHERE token_hash=$1", [challenge.token_hash]);
        return false;
      }
      const used = await c.query("UPDATE user_totp_factors SET last_used_step=$2 WHERE user_id=$1 AND COALESCE(last_used_step,0)<$2", [challenge.user_id, step]);
      if (!used.rowCount) { await c.query("UPDATE mfa_login_challenges SET attempts=attempts+1 WHERE token_hash=$1", [challenge.token_hash]); return false; }
      await c.query("UPDATE mfa_login_challenges SET consumed_at=now() WHERE token_hash=$1", [challenge.token_hash]);
      await c.query("UPDATE users SET failed_login_count=0,locked_until=NULL,last_login_at=now() WHERE id=$1", [challenge.user_id]);
      await c.query("INSERT INTO login_events(user_id,ip,user_agent,success) VALUES ($1,$2,$3,true)", [challenge.user_id, req.ip ?? null, req.get('user-agent') ?? null]);
      await c.query("INSERT INTO user_sessions(user_id,token_hash,ip,user_agent,expires_at,mfa_verified_at) VALUES ($1,$2,$3,$4,now()+make_interval(days=>$5),now())", [challenge.user_id, sha256(token), req.ip ?? null, req.get('user-agent') ?? null, SESSION_DAYS]);
      return true;
    });
    if (!ok) throw new HttpError(401, 'Invalid or expired authenticator challenge');
    res.cookie('doogle_session', token, { ...cookieOpts, maxAge: SESSION_DAYS * 86_400_000 }).json({ ok: true });
  }));
  auth_.post('/totp/enroll', mfaLimiter, h(async (req, res) => {
    const b = z.object({ challenge: z.string().regex(/^[A-Za-z0-9_-]{40,60}$/) }).parse(req.body);
    const encryptionKey = config.MFA_ENCRYPTION_KEY;
    if (!encryptionKey) throw new HttpError(503, 'Owner authenticator service is not configured');
    const secret = newTotpSecret();
    const encrypted = encryptTotpSecret(secret, encryptionKey);
    const result = await tx(pool, { system: true }, async (c) => {
      const cr = await c.query("SELECT token_hash,user_id,attempts FROM mfa_login_challenges WHERE token_hash=$1 AND purpose='enrollment' AND consumed_at IS NULL AND expires_at>now() FOR UPDATE", [sha256(b.challenge)]);
      const challenge = cr.rows[0];
      if (!challenge || challenge.attempts >= MAX_OTP_ATTEMPTS) return null;
      const owner = await c.query("SELECT u.email FROM user_roles r JOIN users u ON u.id=r.user_id WHERE r.user_id=$1 AND r.role::text='super_admin' AND u.status='active' AND u.deleted_at IS NULL", [challenge.user_id]);
      if (!owner.rows[0]) { await c.query("UPDATE mfa_login_challenges SET consumed_at=now() WHERE token_hash=$1", [challenge.token_hash]); return null; }
      const saved = await c.query("INSERT INTO user_totp_factors(user_id,secret_encrypted,enabled,pending_expires_at,confirmed_at,updated_at) VALUES ($1,$2,false,now()+interval '15 minutes',NULL,now()) ON CONFLICT(user_id) DO UPDATE SET secret_encrypted=EXCLUDED.secret_encrypted,enabled=false,pending_expires_at=EXCLUDED.pending_expires_at,pending_attempts=0,last_used_step=NULL,confirmed_at=NULL,updated_at=now() WHERE user_totp_factors.enabled=false RETURNING user_id", [challenge.user_id, encrypted]);
      if (!saved.rowCount) return null;
      await c.query("INSERT INTO audit_logs(actor_id,actor_role,action,entity_type,entity_id,ip,user_agent,after_state) VALUES ($1::uuid,'super_admin','owner_mfa_enrollment_started','user',$1::text,$2,$3,'{\"factor\":\"totp\"}'::jsonb)", [challenge.user_id, req.ip ?? null, req.get('user-agent') ?? null]);
      return { userId: challenge.user_id as string, email: owner.rows[0].email as string };
    });
    if (!result) throw new HttpError(400, 'Enrollment challenge is invalid or expired');
    const label = encodeURIComponent('Doogle:' + result.email);
    const otpauthUri = "otpauth://totp/" + label + "?secret=" + secret + "&issuer=Doogle&algorithm=SHA1&digits=6&period=30";
    res.setHeader('Cache-Control', 'no-store').json({ secret, otpauthUri, expiresInSeconds: 900 });
  }));
  auth_.post('/totp/enroll/confirm', mfaLimiter, h(async (req, res) => {
    const b = z.object({ challenge: z.string().regex(/^[A-Za-z0-9_-]{40,60}$/), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const encryptionKey = config.MFA_ENCRYPTION_KEY;
    if (!encryptionKey) throw new HttpError(503, 'Owner authenticator service is not configured');
    const token = newToken();
    const ok = await tx(pool, { system: true }, async (c) => {
      const cr = await c.query("SELECT token_hash,user_id,attempts FROM mfa_login_challenges WHERE token_hash=$1 AND purpose='enrollment' AND consumed_at IS NULL AND expires_at>now() FOR UPDATE", [sha256(b.challenge)]);
      const challenge = cr.rows[0];
      if (!challenge || challenge.attempts >= MAX_OTP_ATTEMPTS) return false;
      const owner = await c.query("SELECT 1 FROM user_roles WHERE user_id=$1 AND role::text='super_admin'", [challenge.user_id]);
      const f = await c.query("SELECT secret_encrypted,pending_expires_at,pending_attempts FROM user_totp_factors WHERE user_id=$1 AND enabled=false FOR UPDATE", [challenge.user_id]);
      const factor = f.rows[0];
      if (!owner.rowCount || !factor || !factor.pending_expires_at || new Date(factor.pending_expires_at) <= new Date() || factor.pending_attempts >= MAX_OTP_ATTEMPTS) return false;
      const secret = decryptTotpSecret(factor.secret_encrypted, encryptionKey);
      const step = matchingTotpStep(secret, b.code);
      if (step === null) {
        await c.query("UPDATE user_totp_factors SET pending_attempts=pending_attempts+1,pending_expires_at=CASE WHEN pending_attempts+1 >= $2 THEN now() ELSE pending_expires_at END WHERE user_id=$1", [challenge.user_id, MAX_OTP_ATTEMPTS]);
        await c.query("UPDATE mfa_login_challenges SET attempts=attempts+1 WHERE token_hash=$1", [challenge.token_hash]);
        return false;
      }
      await c.query("UPDATE user_totp_factors SET enabled=true,confirmed_at=now(),pending_expires_at=NULL,pending_attempts=0,last_used_step=$2,updated_at=now() WHERE user_id=$1", [challenge.user_id, step]);
      await c.query("UPDATE mfa_login_challenges SET consumed_at=now() WHERE token_hash=$1", [challenge.token_hash]);
      await c.query("UPDATE users SET failed_login_count=0,locked_until=NULL,last_login_at=now() WHERE id=$1", [challenge.user_id]);
      await c.query("INSERT INTO login_events(user_id,ip,user_agent,success) VALUES ($1,$2,$3,true)", [challenge.user_id, req.ip ?? null, req.get('user-agent') ?? null]);
      await c.query("INSERT INTO user_sessions(user_id,token_hash,ip,user_agent,expires_at,mfa_verified_at) VALUES ($1,$2,$3,$4,now()+make_interval(days=>$5),now())", [challenge.user_id, sha256(token), req.ip ?? null, req.get('user-agent') ?? null, SESSION_DAYS]);
      await c.query("INSERT INTO audit_logs(actor_id,actor_role,action,entity_type,entity_id,ip,user_agent,after_state) VALUES ($1::uuid,'super_admin','owner_mfa_enrollment_completed','user',$1::text,$2,$3,'{\"factor\":\"totp\"}'::jsonb)", [challenge.user_id, req.ip ?? null, req.get('user-agent') ?? null]);
      return true;
    });
    if (!ok) throw new HttpError(401, 'Invalid or expired enrollment challenge');
    res.setHeader('Cache-Control', 'no-store').cookie('doogle_session', token, { ...cookieOpts, maxAge: SESSION_DAYS * 86_400_000 }).json({ ok: true });
  }));
  auth_.post('/webauthn/options', mfaLimiter, h(async (req, res) => {
    const b = z.object({ challenge: z.string().regex(/^[A-Za-z0-9_-]{40,60}$/) }).parse(req.body);
    const result = await tx(pool, { system: true }, async (c) => {
      const challenge = await c.query("SELECT user_id FROM mfa_login_challenges WHERE token_hash=$1 AND purpose='login' AND consumed_at IS NULL AND expires_at>now() FOR UPDATE", [sha256(b.challenge)]);
      const ownerId = challenge.rows[0]?.user_id as string | undefined;
      if (!ownerId) return null;
      const owner = await c.query("SELECT u.email FROM users u JOIN user_roles r ON r.user_id=u.id WHERE u.id=$1 AND u.status='active' AND u.deleted_at IS NULL AND r.role::text='super_admin'", [ownerId]);
      const factors = await c.query("SELECT 1 FROM user_totp_factors WHERE user_id=$1 AND enabled=true", [ownerId]);
      const keys = await c.query("SELECT credential_id,transports FROM owner_passkeys WHERE user_id=$1 AND revoked_at IS NULL", [ownerId]);
      if (!owner.rowCount || !factors.rowCount || !keys.rowCount) return null;
      const options = await generateAuthenticationOptions({
        rpID: webauthnRpId, userVerification: 'required',
        allowCredentials: keys.rows.map((key) => ({ id: key.credential_id, transports: key.transports as AuthenticatorTransport[] })),
      });
      await c.query("INSERT INTO owner_webauthn_challenges(user_id,challenge,purpose,expires_at) VALUES ($1,$2,'authentication',now()+interval '5 minutes')", [ownerId, options.challenge]);
      return options;
    });
    if (!result) throw new HttpError(400, 'Passkey sign-in is not available for this challenge');
    res.setHeader('Cache-Control', 'no-store').json(result);
  }));
  auth_.post('/webauthn/verify', mfaLimiter, h(async (req, res) => {
    const b = z.object({
      loginChallenge: z.string().regex(/^[A-Za-z0-9_-]{40,60}$/),
      webauthnChallenge: z.string().min(20).max(200),
      credential: z.unknown(),
    }).parse(req.body);
    const setup = await tx(pool, { system: true }, async (c) => {
      const login = await c.query("SELECT token_hash,user_id FROM mfa_login_challenges WHERE token_hash=$1 AND purpose='login' AND consumed_at IS NULL AND expires_at>now() FOR UPDATE", [sha256(b.loginChallenge)]);
      const userId = login.rows[0]?.user_id as string | undefined;
      if (!userId) return null;
      const challenge = await c.query("SELECT id FROM owner_webauthn_challenges WHERE user_id=$1 AND challenge=$2 AND purpose='authentication' AND consumed_at IS NULL AND expires_at>now() FOR UPDATE", [userId, b.webauthnChallenge]);
      if (!challenge.rowCount) return null;
      const credentialId = (b.credential as { id?: unknown })?.id;
      if (typeof credentialId !== 'string') return null;
      const key = await c.query("SELECT id,credential_id,public_key,counter,transports FROM owner_passkeys WHERE user_id=$1 AND credential_id=$2 AND revoked_at IS NULL FOR UPDATE", [userId, credentialId]);
      if (!key.rows[0]) return null;
      return { userId, loginTokenHash: login.rows[0].token_hash as string, key: key.rows[0] };
    });
    if (!setup) throw new HttpError(401, 'Invalid or expired passkey challenge');
    const credential: WebAuthnCredential = {
      id: setup.key.credential_id,
      publicKey: new Uint8Array(setup.key.public_key),
      counter: Number(setup.key.counter),
      transports: setup.key.transports as AuthenticatorTransport[],
    };
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: b.credential as AuthenticationResponseJSON,
        expectedChallenge: b.webauthnChallenge,
        expectedOrigin: config.ALLOWED_ORIGIN,
        expectedRPID: webauthnRpId,
        requireUserVerification: true,
        credential,
      });
    } catch {
      throw new HttpError(401, 'Passkey verification failed');
    }
    if (!verification.verified) throw new HttpError(401, 'Passkey verification failed');
    const token = newToken();
    await tx(pool, { system: true }, async (c) => {
      const consumed = await c.query("UPDATE owner_webauthn_challenges SET consumed_at=now() WHERE challenge=$1 AND user_id=$2 AND consumed_at IS NULL AND expires_at>now() RETURNING id", [b.webauthnChallenge, setup.userId]);
      const login = await c.query("UPDATE mfa_login_challenges SET consumed_at=now() WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>now() RETURNING user_id", [setup.loginTokenHash]);
      if (!consumed.rowCount || !login.rowCount) throw new HttpError(401, 'Passkey challenge has already been used');
      await c.query("UPDATE owner_passkeys SET counter=$2,last_used_at=now() WHERE id=$1 AND revoked_at IS NULL", [setup.key.id, verification.authenticationInfo.newCounter]);
      await c.query("UPDATE users SET failed_login_count=0,locked_until=NULL,last_login_at=now() WHERE id=$1", [setup.userId]);
      await c.query("INSERT INTO login_events(user_id,ip,user_agent,success) VALUES ($1,$2,$3,true)", [setup.userId, req.ip ?? null, req.get('user-agent') ?? null]);
      await c.query("INSERT INTO user_sessions(user_id,token_hash,ip,user_agent,expires_at,mfa_verified_at) VALUES ($1,$2,$3,$4,now()+make_interval(days=>$5),now())", [setup.userId, sha256(token), req.ip ?? null, req.get('user-agent') ?? null, SESSION_DAYS]);
      await c.query("INSERT INTO audit_logs(actor_id,actor_role,action,entity_type,entity_id,ip,user_agent,after_state) VALUES ($1::uuid,'super_admin','owner_passkey_login','user',$1::text,$2,$3,'{\"method\":\"webauthn\"}'::jsonb)", [setup.userId, req.ip ?? null, req.get('user-agent') ?? null]);
    });
    res.cookie('doogle_session', token, { ...cookieOpts, maxAge: SESSION_DAYS * 86_400_000 }).json({ ok: true });
  }));
  auth_.post('/logout', h(async (req, res) => {
    const tok = req.cookies?.doogle_session as string | undefined;
    if (tok) await tx(pool, { system: true }, (c) => c.query('UPDATE user_sessions SET revoked_at = now() WHERE token_hash=$1', [sha256(tok)]));
    res.clearCookie('doogle_session', cookieOpts).json({ ok: true });
  }));
  auth_.post('/logout-all', h(async (req, res) => {
    const u = auth(req);
    await tx(pool, { system: true }, (c) => c.query('UPDATE user_sessions SET revoked_at = now() WHERE user_id=$1 AND revoked_at IS NULL', [u.id]));
    res.clearCookie('doogle_session', cookieOpts).json({ ok: true });
  }));
  auth_.post('/password-reset/request', h(async (req, res) => {
    const b = z.object({ email }).parse(req.body);
    const code = await tx(pool, { system: true }, async (c) => {
      const u = await c.query(`SELECT id FROM users WHERE email=$1 AND deleted_at IS NULL AND status='active'`, [b.email]);
      return u.rows[0] ? issueOtp(c, u.rows[0].id, 'password_reset') : null;
    });
    if (code) await trySend(() => notifier.sendEmail(b.email, 'Reset your Doogle password', `Your password reset code is ${code}. It expires in 10 minutes. If you did not ask for this, ignore this message.`));
    res.status(202).json({ message: 'If an account exists, a reset code has been sent.' });
  }));
  auth_.post('/password-reset/confirm', h(async (req, res) => {
    const b = z.object({ email, code: z.string().regex(/^\d{6}$/), newPassword: password }).parse(req.body);
    const pw = await hashPassword(b.newPassword);
    const ok = await tx(pool, { system: true }, async (c) => {
      const u = await c.query(`SELECT id FROM users WHERE email=$1 AND deleted_at IS NULL AND status='active'`, [b.email]);
      if (!u.rows[0] || !(await checkOtp(c, u.rows[0].id, 'password_reset', b.code))) return false;
      await c.query('UPDATE users SET password_hash=$2, failed_login_count=0, locked_until=NULL WHERE id=$1', [u.rows[0].id, pw]);
      await c.query('UPDATE user_sessions SET revoked_at = now() WHERE user_id=$1 AND revoked_at IS NULL', [u.rows[0].id]);
      return true;
    });
    if (!ok) throw new HttpError(400, 'Invalid or expired code');
    res.json({ ok: true });
  }));
  app.use('/auth', auth_);

  app.get('/me/mfa/passkeys', h(async (req, res) => {
    const u = auth(req);
    if (!u.roles.includes('super_admin')) throw new HttpError(403, 'Not allowed');
    const keys = await tx(pool, { system: true }, (c) => c.query("SELECT id,name,created_at AS \"createdAt\",last_used_at AS \"lastUsedAt\" FROM owner_passkeys WHERE user_id=$1 AND revoked_at IS NULL ORDER BY created_at", [u.id]));
    res.setHeader('Cache-Control', 'no-store').json(keys.rows);
  }));
  app.post('/me/mfa/passkeys/register/options', mfaLimiter, h(async (req, res) => {
    const u = staff(req, ['super_admin']);
    const result = await tx(pool, { system: true }, async (c) => {
      const owner = await c.query("SELECT u.email,p.full_name FROM users u JOIN user_profiles p ON p.user_id=u.id WHERE u.id=$1 AND u.status='active' AND u.deleted_at IS NULL", [u.id]);
      if (!owner.rows[0]) return null;
      const keys = await c.query("SELECT credential_id,transports FROM owner_passkeys WHERE user_id=$1 AND revoked_at IS NULL", [u.id]);
      await c.query("INSERT INTO owner_webauthn_user_ids(user_id) VALUES ($1) ON CONFLICT(user_id) DO NOTHING", [u.id]);
      const privateId = await c.query("SELECT webauthn_user_id FROM owner_webauthn_user_ids WHERE user_id=$1", [u.id]);
      const options = await generateRegistrationOptions({
        rpName: 'Doogle', rpID: webauthnRpId,
        userID: Buffer.from(String(privateId.rows[0].webauthn_user_id).replace(/-/g, ''), 'hex'),
        userName: owner.rows[0].email,
        userDisplayName: owner.rows[0].full_name,
        attestationType: 'none',
        supportedAlgorithmIDs: [-7, -257],
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
        excludeCredentials: keys.rows.map((key) => ({ id: key.credential_id, transports: key.transports as AuthenticatorTransport[] })),
      });
      await c.query("INSERT INTO owner_webauthn_challenges(user_id,challenge,purpose,expires_at) VALUES ($1,$2,'registration',now()+interval '5 minutes')", [u.id, options.challenge]);
      return options;
    });
    if (!result) throw new HttpError(404, 'Owner account not found');
    res.setHeader('Cache-Control', 'no-store').json(result);
  }));
  app.post('/me/mfa/passkeys/register/verify', mfaLimiter, h(async (req, res) => {
    const u = staff(req, ['super_admin']);
    const b = z.object({
      challenge: z.string().min(20).max(200),
      name: z.string().trim().min(1).max(80),
      credential: z.unknown(),
    }).parse(req.body);
    const challenge = await tx(pool, { system: true }, async (c) => {
      const row = await c.query("SELECT id FROM owner_webauthn_challenges WHERE user_id=$1 AND challenge=$2 AND purpose='registration' AND consumed_at IS NULL AND expires_at>now() FOR UPDATE", [u.id, b.challenge]);
      return row.rows[0]?.id as string | undefined;
    });
    if (!challenge) throw new HttpError(400, 'Passkey registration challenge is invalid or expired');
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: b.credential as RegistrationResponseJSON,
        expectedChallenge: b.challenge,
        expectedOrigin: config.ALLOWED_ORIGIN,
        expectedRPID: webauthnRpId,
        requireUserVerification: true,
      });
    } catch {
      throw new HttpError(400, 'Passkey registration verification failed');
    }
    if (!verification.verified || !verification.registrationInfo) throw new HttpError(400, 'Passkey registration verification failed');
    const info = verification.registrationInfo;
    const credential = info.credential;
    await tx(pool, { system: true }, async (c) => {
      const consumed = await c.query("UPDATE owner_webauthn_challenges SET consumed_at=now() WHERE id=$1 AND user_id=$2 AND purpose='registration' AND consumed_at IS NULL AND expires_at>now() RETURNING id", [challenge, u.id]);
      if (!consumed.rowCount) throw new HttpError(400, 'Passkey registration challenge has already been used');
      await c.query("INSERT INTO owner_passkeys(user_id,credential_id,public_key,counter,transports,device_type,backed_up,name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [
        u.id, credential.id, Buffer.from(credential.publicKey), credential.counter,
        credential.transports ?? [], info.credentialDeviceType, info.credentialBackedUp, b.name,
      ]);
      await c.query("INSERT INTO audit_logs(actor_id,actor_role,action,entity_type,entity_id,ip,user_agent,after_state) VALUES ($1,'super_admin','owner_passkey_registered','owner_passkey',$2,$3,$4,jsonb_build_object('name',$5))", [u.id, credential.id, req.ip ?? null, req.get('user-agent') ?? null, b.name]);
    });
    res.json({ ok: true });
  }));
  app.delete('/me/mfa/passkeys/:id', h(async (req, res) => {
    const u = staff(req, ['super_admin']);
    const id = z.string().uuid().parse(req.params.id);
    const result = await tx(pool, { system: true }, async (c) => {
      const revoked = await c.query("UPDATE owner_passkeys SET revoked_at=now() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL RETURNING credential_id,name", [id, u.id]);
      if (!revoked.rowCount) return false;
      await c.query("INSERT INTO audit_logs(actor_id,actor_role,action,entity_type,entity_id,ip,user_agent,after_state) VALUES ($1,'super_admin','owner_passkey_revoked','owner_passkey',$2,$3,$4,jsonb_build_object('name',$5))", [u.id, id, req.ip ?? null, req.get('user-agent') ?? null, revoked.rows[0].name]);
      return true;
    });
    if (!result) throw new HttpError(404, 'Passkey not found');
    res.json({ ok: true });
  }));

  app.post('/me/owner-proof/options', mfaLimiter, h(async (req, res) => {
    const u = staff(req, ['super_admin']);
    if (!config.OWNER_PROOF_PRIVATE_KEY_B64) throw new HttpError(503, 'Owner proof signing is not configured');
    const result = await tx(pool, { system: true }, async (c) => {
      const owner = await c.query("SELECT p.full_name FROM users u JOIN user_profiles p ON p.user_id=u.id JOIN user_roles r ON r.user_id=u.id WHERE u.id=$1 AND u.status='active' AND u.deleted_at IS NULL AND r.role::text='super_admin'", [u.id]);
      if (!owner.rows[0] || owner.rows[0].full_name !== 'Themba Lebese') throw new HttpError(403, 'Owner proof is not available for this account');
      const keys = await c.query("SELECT credential_id,transports FROM owner_passkeys WHERE user_id=$1 AND revoked_at IS NULL", [u.id]);
      if (!keys.rowCount) throw new HttpError(409, 'Register an owner passkey before requesting ownership proof');
      const options = await generateAuthenticationOptions({
        rpID: webauthnRpId, userVerification: 'required',
        allowCredentials: keys.rows.map((key) => ({ id: key.credential_id, transports: key.transports as AuthenticatorTransport[] })),
      });
      await c.query("INSERT INTO owner_webauthn_challenges(user_id,challenge,purpose,expires_at) VALUES ($1,$2,'owner_proof',now()+interval '5 minutes')", [u.id, options.challenge]);
      return options;
    });
    res.setHeader('Cache-Control', 'no-store').json(result);
  }));
  app.post('/me/owner-proof', mfaLimiter, h(async (req, res) => {
    const u = staff(req, ['super_admin']);
    const b = z.object({ challenge: z.string().min(20).max(200), credential: z.unknown() }).parse(req.body);
    const setup = await tx(pool, { system: true }, async (c) => {
      const challenge = await c.query("SELECT id FROM owner_webauthn_challenges WHERE user_id=$1 AND challenge=$2 AND purpose='owner_proof' AND consumed_at IS NULL AND expires_at>now() FOR UPDATE", [u.id, b.challenge]);
      if (!challenge.rowCount) return null;
      const owner = await c.query("SELECT p.full_name FROM users u JOIN user_profiles p ON p.user_id=u.id JOIN user_roles r ON r.user_id=u.id WHERE u.id=$1 AND u.status='active' AND u.deleted_at IS NULL AND r.role::text='super_admin'", [u.id]);
      if (!owner.rows[0] || owner.rows[0].full_name !== 'Themba Lebese') return null;
      const credentialId = (b.credential as { id?: unknown })?.id;
      if (typeof credentialId !== 'string') return null;
      const key = await c.query("SELECT id,credential_id,public_key,counter,transports FROM owner_passkeys WHERE user_id=$1 AND credential_id=$2 AND revoked_at IS NULL FOR UPDATE", [u.id, credentialId]);
      if (!key.rows[0]) return null;
      return { challengeId: challenge.rows[0].id as string, ownerName: owner.rows[0].full_name as string, key: key.rows[0] };
    });
    if (!setup) throw new HttpError(400, 'Ownership proof challenge is invalid or expired');
    const credential: WebAuthnCredential = {
      id: setup.key.credential_id, publicKey: new Uint8Array(setup.key.public_key),
      counter: Number(setup.key.counter), transports: setup.key.transports as AuthenticatorTransport[],
    };
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: b.credential as AuthenticationResponseJSON,
        expectedChallenge: b.challenge, expectedOrigin: config.ALLOWED_ORIGIN,
        expectedRPID: webauthnRpId, requireUserVerification: true, credential,
      });
    } catch {
      throw new HttpError(401, 'Passkey confirmation failed');
    }
    if (!verification.verified) throw new HttpError(401, 'Passkey confirmation failed');
    const proofResult = signOwnerProof(sha256(u.id), setup.ownerName);
    await tx(pool, { system: true }, async (c) => {
      const consumed = await c.query("UPDATE owner_webauthn_challenges SET consumed_at=now() WHERE id=$1 AND user_id=$2 AND purpose='owner_proof' AND consumed_at IS NULL AND expires_at>now() RETURNING id", [setup.challengeId, u.id]);
      if (!consumed.rowCount) throw new HttpError(400, 'Ownership proof challenge has already been used');
      await c.query("UPDATE owner_passkeys SET counter=GREATEST(counter,$2),last_used_at=now() WHERE id=$1 AND revoked_at IS NULL", [setup.key.id, verification.authenticationInfo.newCounter]);
      const proofPayload = JSON.parse(Buffer.from(proofResult.proof.split('.')[1], 'base64url').toString('utf8')) as { jti: string; exp: number };
      await c.query("INSERT INTO audit_logs(actor_id,actor_role,action,entity_type,entity_id,ip,user_agent,after_state) VALUES ($1,'super_admin','owner_proof_issued','owner_proof',$2,$3,$4,jsonb_build_object('expiresAt',to_timestamp($5)))", [u.id, proofPayload.jti, req.ip ?? null, req.get('user-agent') ?? null, proofPayload.exp]);
    });
    res.setHeader('Cache-Control', 'no-store').json(proofResult);
  }));
  app.post('/owner-proof/verify', rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many proof checks. Try again later.' } }), h(async (req, res) => {
    const b = z.object({ proof: z.string().min(50).max(3000) }).parse(req.body);
    const parts = b.proof.split('.');
    if (parts.length !== 3) throw new HttpError(400, 'Invalid ownership proof');
    const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
    let header: unknown, rawClaims: unknown;
    try {
      header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
      rawClaims = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
    } catch { throw new HttpError(400, 'Invalid ownership proof'); }
    if (!header || typeof header !== 'object' || (header as { alg?: unknown }).alg !== 'EdDSA' || (header as { typ?: unknown }).typ !== 'DoogleOwnerProof') throw new HttpError(400, 'Invalid ownership proof');
    const claims = z.object({
      iss: z.literal('Doogle'), aud: z.literal('doogle-owner-proof'),
      ownerRef: z.string().regex(/^[a-f0-9]{64}$/), name: z.literal('Themba Lebese'),
      role: z.literal('Doogle owner'), jti: z.string().uuid(),
      iat: z.number().int(), exp: z.number().int(),
    }).strict().safeParse(rawClaims);
    if (!claims.success) throw new HttpError(400, 'Invalid ownership proof');
    const now = Math.floor(Date.now() / 1000);
    if (claims.data.exp <= now || claims.data.iat > now + 30 || claims.data.exp - claims.data.iat > 300) throw new HttpError(400, 'Ownership proof expired or has invalid dates');
    const validSignature = cryptoVerify(null, Buffer.from(headerPart + '.' + payloadPart), createPublicKey(ownerProofSigningKey()), Buffer.from(signaturePart, 'base64url'));
    if (!validSignature) throw new HttpError(400, 'Invalid ownership proof signature');
    const activeOwner = await tx(pool, { system: true }, (c) => c.query("SELECT u.id,p.full_name FROM users u JOIN user_profiles p ON p.user_id=u.id JOIN user_roles r ON r.user_id=u.id WHERE u.status='active' AND u.deleted_at IS NULL AND r.role::text='super_admin'"));
    const current = activeOwner.rows[0];
    if (!current || current.full_name !== claims.data.name || sha256(current.id) !== claims.data.ownerRef) throw new HttpError(400, 'Proof no longer matches the active owner');
    res.setHeader('Cache-Control', 'no-store').json({
      verified: true, owner: claims.data.name, role: claims.data.role,
      issuedAt: new Date(claims.data.iat * 1000).toISOString(),
      expiresAt: new Date(claims.data.exp * 1000).toISOString(),
    });
  }));

  // ================= ME =================
  app.get('/me/mfa/totp', h(async (req, res) => {
    const u = auth(req);
    const r = await tx(pool, { system: true }, (c) => c.query("SELECT enabled,pending_expires_at>now() AS pending FROM user_totp_factors WHERE user_id=$1", [u.id]));
    res.setHeader('Cache-Control', 'no-store').json({ enabled: r.rows[0]?.enabled === true, pending: r.rows[0]?.pending === true });
  }));
  app.post('/me/mfa/totp/enroll', h(async (req, res) => {
    const u = auth(req); const b = z.object({ password: z.string().max(128) }).parse(req.body);
    const encryptionKey = config.MFA_ENCRYPTION_KEY;
    if (!encryptionKey) throw new HttpError(503, 'Authenticator enrollment is not configured');
    const account = await tx(pool, { system: true }, (c) => c.query("SELECT email,password_hash FROM users WHERE id=$1 AND status='active'", [u.id]));
    if (!account.rows[0] || !(await verifyPassword(account.rows[0].password_hash, b.password))) throw new HttpError(401, 'Current password is incorrect');
    const secret = newTotpSecret();
    const encrypted = encryptTotpSecret(secret, encryptionKey);
    const saved = await tx(pool, { system: true }, (c) => c.query("INSERT INTO user_totp_factors(user_id,secret_encrypted,enabled,pending_expires_at,confirmed_at,updated_at) VALUES ($1,$2,false,now()+interval '15 minutes',NULL,now()) ON CONFLICT(user_id) DO UPDATE SET secret_encrypted=EXCLUDED.secret_encrypted,enabled=false,pending_expires_at=EXCLUDED.pending_expires_at,pending_attempts=0,last_used_step=NULL,confirmed_at=NULL,updated_at=now() WHERE user_totp_factors.enabled=false RETURNING user_id", [u.id, encrypted]));
    if (!saved.rowCount) throw new HttpError(409, 'An authenticator is already enabled');
    const label = encodeURIComponent('Doogle:' + account.rows[0].email);
    const uri = "otpauth://totp/" + label + "?secret=" + secret + "&issuer=Doogle&algorithm=SHA1&digits=6&period=30";
    res.setHeader('Cache-Control', 'no-store').json({ secret, otpauthUri: uri, expiresInSeconds: 900 });
  }));
  app.post('/me/mfa/totp/confirm', mfaLimiter, h(async (req, res) => {
    const u = auth(req); const b = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const encryptionKey = config.MFA_ENCRYPTION_KEY;
    if (!encryptionKey) throw new HttpError(503, 'Authenticator enrollment is not configured');
    const result = await tx(pool, { system: true }, async (c) => {
      const f = await c.query("SELECT secret_encrypted,enabled,pending_expires_at,pending_attempts FROM user_totp_factors WHERE user_id=$1 FOR UPDATE", [u.id]);
      const row = f.rows[0];
      if (!row || row.enabled || !row.pending_expires_at || new Date(row.pending_expires_at) <= new Date() || row.pending_attempts >= MAX_OTP_ATTEMPTS) return false;
      const secret = decryptTotpSecret(row.secret_encrypted, encryptionKey);
      const step = matchingTotpStep(secret, b.code);
      if (step === null) { await c.query("UPDATE user_totp_factors SET pending_attempts=pending_attempts+1,pending_expires_at=CASE WHEN pending_attempts+1 >= $2 THEN now() ELSE pending_expires_at END WHERE user_id=$1", [u.id, MAX_OTP_ATTEMPTS]); return false; }
      await c.query("UPDATE user_totp_factors SET enabled=true,confirmed_at=now(),pending_expires_at=NULL,pending_attempts=0,last_used_step=$2,updated_at=now() WHERE user_id=$1", [u.id, step]);
      return true;
    });
    if (!result) throw new HttpError(400, 'Invalid code or enrollment expired. Start again.');
    res.json({ enabled: true });
  }));
  app.post('/me/mfa/totp/disable', h(async (req, res) => {
    const u = auth(req);
    if (u.roles.includes('super_admin')) throw new HttpError(403, 'Owner MFA can only be changed through the audited recovery procedure');
    const b = z.object({ password: z.string().max(128), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const encryptionKey = config.MFA_ENCRYPTION_KEY;
    if (!encryptionKey) throw new HttpError(503, 'Authenticator service is not configured');
    const result = await tx(pool, { system: true }, async (c) => {
      const account = await c.query("SELECT password_hash FROM users WHERE id=$1", [u.id]);
      const f = await c.query("SELECT secret_encrypted,enabled FROM user_totp_factors WHERE user_id=$1 FOR UPDATE", [u.id]);
      if (!account.rows[0] || !f.rows[0]?.enabled || !(await verifyPassword(account.rows[0].password_hash, b.password))) return false;
      const secret = decryptTotpSecret(f.rows[0].secret_encrypted, encryptionKey);
      if (!verifyTotp(secret, b.code)) return false;
      await c.query("DELETE FROM user_totp_factors WHERE user_id=$1", [u.id]);
      return true;
    });
    if (!result) throw new HttpError(401, 'Could not verify password and authenticator code');
    res.json({ enabled: false });
  }));


  app.get('/me', h(async (req, res) => {
    const u = auth(req);
    const r = await tx(pool, ctxOf(u), async (c) => ({
      me: (await c.query(`SELECT u.id, u.email, u.mobile, u.account_type, p.full_name, p.province_id, p.radius_km FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id WHERE u.id=$1`, [u.id])).rows[0],
      v: (await c.query('SELECT basic, identity_verified, skills_verified, work_history_verified FROM v_user_verification WHERE user_id=$1', [u.id])).rows[0],
    }));
    res.json({ id: r.me.id, email: r.me.email, accountType: r.me.account_type, fullName: r.me.full_name, provinceId: r.me.province_id, radiusKm: r.me.radius_km, roles: u.roles,
      verification: { basic: r.v?.basic, identity: r.v?.identity_verified, skills: r.v?.skills_verified, workHistory: r.v?.work_history_verified } });
  }));
  const profileSchema = z.object({
    fullName: z.string().trim().min(2).max(100).optional(), provinceId: z.number().int().min(1).max(9).optional(),
    lat: z.number().min(-35).max(-22).optional(), lng: z.number().min(16).max(33).optional(),
    radiusKm: z.union([z.literal(5), z.literal(10), z.literal(25), z.literal(50), z.literal(100)]).optional(),
    yearsExperience: z.number().min(0).max(60).optional(), expectedRateMin: z.number().min(0).max(1_000_000).optional(),
    rateBasis: z.enum(['fixed', 'hourly', 'daily']).optional(), bio: z.string().max(1000).optional(),
    skillIds: z.array(z.number().int()).max(50).optional(), categoryIds: z.array(z.number().int()).max(20).optional(), availabilityDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  });
  app.put('/me/profile', h(async (req, res) => {
    const u = auth(req); const b = profileSchema.parse(req.body);
    await tx(pool, ctxOf(u), async (c) => {
      await c.query(`UPDATE user_profiles SET full_name=COALESCE($2,full_name), province_id=COALESCE($3,province_id), lat=COALESCE($4,lat), lng=COALESCE($5,lng), radius_km=COALESCE($6,radius_km),
        years_experience=COALESCE($7,years_experience), expected_rate_min=COALESCE($8,expected_rate_min), rate_basis=COALESCE($9::payment_structure,rate_basis), bio=COALESCE($10,bio) WHERE user_id=$1`,
        [u.id, b.fullName ?? null, b.provinceId ?? null, b.lat ?? null, b.lng ?? null, b.radiusKm ?? null, b.yearsExperience ?? null, b.expectedRateMin ?? null, b.rateBasis ?? null, b.bio ?? null]);
      if (b.skillIds) { await c.query('DELETE FROM user_skills WHERE user_id=$1', [u.id]); await c.query('INSERT INTO user_skills(user_id, skill_id) SELECT $1, unnest($2::int[])', [u.id, b.skillIds]); }
      if (b.categoryIds) { await c.query('DELETE FROM user_preferred_categories WHERE user_id=$1', [u.id]); await c.query('INSERT INTO user_preferred_categories(user_id, category_id) SELECT $1, unnest($2::int[])', [u.id, b.categoryIds]); }
      if (b.availabilityDays) { await c.query('DELETE FROM seeker_availability WHERE user_id=$1', [u.id]); await c.query('INSERT INTO seeker_availability(user_id, day_of_week) SELECT $1, unnest($2::int[])', [u.id, b.availabilityDays]); }
    });
    res.json({ ok: true });
  }));
  app.get('/me/matches', h(async (req, res) => {
    const u = asType(req, 'job_seeker');
    const r = await tx(pool, ctxOf(u), (c) => c.query(`SELECT m.job_id AS "jobId", m.score, m.reasons, j.title, j.area_label AS "areaLabel", j.payment_structure AS "paymentStructure", j.budget_max AS "budgetMax"
      FROM matching_records m JOIN v_public_jobs j ON j.id = m.job_id WHERE m.seeker_id=$1 ORDER BY m.score DESC LIMIT 50`, [u.id]));
    res.json(r.rows);
  }));
  app.get('/me/applications', h(async (req, res) => {
    const u = asType(req, 'job_seeker');
    const r = await tx(pool, ctxOf(u), (c) => c.query(`SELECT a.id, a.job_id AS "jobId", a.status, a.match_score AS "matchScore", a.created_at AS "createdAt", j.title, j.poster_id AS "posterId",
        EXISTS(SELECT 1 FROM reviews rv WHERE rv.job_id=a.job_id AND rv.reviewer_id=$1 AND rv.reviewee_id=j.poster_id) AS "hasReviewed"
      FROM job_applications a LEFT JOIN job_listings j ON j.id = a.job_id WHERE a.seeker_id=$1 ORDER BY a.created_at DESC`, [u.id]));
    res.json(r.rows);
  }));
  app.get('/me/notifications', h(async (req, res) => {
    const u = auth(req);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`SELECT id, type, title, body, data, created_at AS "createdAt", read_at AS "readAt" FROM notifications WHERE user_id=$1 AND channel='in_app' ORDER BY created_at DESC LIMIT 50`, [u.id]));
    res.json(r.rows);
  }));
  app.post('/me/notifications/:id/read', h(async (req, res) => {
    const u = auth(req); const id = z.string().uuid().parse(req.params.id);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`UPDATE notifications SET read_at = now(), status='read' WHERE id=$1 AND user_id=$2`, [id, u.id]));
    if (!r.rowCount) throw new HttpError(404, 'Not found');
    res.json({ ok: true });
  }));

  // ================= JOBS =================
  const jobSchema = z.object({
    title: z.string().trim().min(5).max(120), description: z.string().trim().min(30).max(5000), categoryId: z.number().int(),
    paymentStructure: z.enum(['fixed', 'hourly', 'daily', 'negotiable', 'volunteer']), budgetMin: z.number().min(0).optional(), budgetMax: z.number().min(0).optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), estDurationHours: z.number().positive().max(10000).optional(), requiredExperienceYears: z.number().min(0).max(60).default(0), workersNeeded: z.number().int().min(1).max(100).default(1),
    provinceId: z.number().int().min(1).max(9), areaLabel: z.string().max(100).optional(), lat: z.number().min(-35).max(-22), lng: z.number().min(16).max(33),
    maxDistanceKm: z.union([z.literal(5), z.literal(10), z.literal(25), z.literal(50), z.literal(100)]).optional(), skillIds: z.array(z.number().int()).max(20).default([]), publish: z.boolean().default(false),
  });
  app.post('/jobs', h(async (req, res) => {
    const u = asType(req, 'job_poster'); const b = jobSchema.parse(req.body);
    const job = await tx(pool, ctxOf(u), async (c) => {
      const r = await c.query(`INSERT INTO job_listings(poster_id, category_id, title, description, status, payment_structure, budget_min, budget_max, start_date, est_duration_hours, required_experience_years, workers_needed, province_id, area_label, lat_exact, lng_exact, max_distance_km)
        VALUES ($1,$2,$3,$4,$5::job_status,$6::payment_structure,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id, status, risk_score, risk_flags`,
        [u.id, b.categoryId, b.title, b.description, b.publish ? 'published' : 'draft', b.paymentStructure, b.budgetMin ?? null, b.budgetMax ?? null, b.startDate ?? null, b.estDurationHours ?? null, b.requiredExperienceYears, b.workersNeeded, b.provinceId, b.areaLabel ?? null, b.lat, b.lng, b.maxDistanceKm ?? null]);
      if (b.skillIds.length) await c.query('INSERT INTO job_requirements(job_id, skill_id) SELECT $1, unnest($2::int[])', [r.rows[0].id, b.skillIds]);
      return r.rows[0];
    });
    if (job.status === 'published') await runMatching(job.id);
    res.status(201).json({ id: job.id, status: job.status, heldForReview: job.status === 'pending_review', riskFlags: job.status === 'pending_review' ? job.risk_flags : [] });
  }));
  app.post('/jobs/:id/publish', h(async (req, res) => {
    const u = asType(req, 'job_poster'); const id = z.string().uuid().parse(req.params.id);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`UPDATE job_listings SET status='published' WHERE id=$1 AND poster_id=$2 AND status='draft' RETURNING id, status`, [id, u.id]));
    if (!r.rows[0]) throw new HttpError(404, 'Draft not found');
    if (r.rows[0].status === 'published') await runMatching(id);
    res.json({ id, status: r.rows[0].status });
  }));
  app.get('/my/jobs', h(async (req, res) => {
    const u = asType(req, 'job_poster');
    res.json((await tx(pool, ctxOf(u), (c) => c.query(`SELECT id, title, status, risk_score AS "riskScore", published_at AS "publishedAt", created_at AS "createdAt" FROM job_listings WHERE poster_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC`, [u.id]))).rows);
  }));
  app.get('/my/jobs/:id/applications', h(async (req, res) => {
    const u = asType(req, 'job_poster'); const id = z.string().uuid().parse(req.params.id);
    res.json((await tx(pool, ctxOf(u), (c) => c.query(`SELECT a.id, a.seeker_id AS "userId", a.status, a.intro, a.match_score AS "matchScore", p.display_name AS "displayName", p.skills, p.bio, p.province, p.languages, p.basic_verified AS "basicVerified", p.identity_verified AS "identityVerified", p.skills_verified AS "skillsVerified", p.review_count AS "reviewCount", p.portfolio_url AS "portfolioUrl", p.communication, p.reliability, p.professionalism, p.quality_of_work AS "qualityOfWork", p.punctuality,
        EXISTS(SELECT 1 FROM reviews rv WHERE rv.job_id=a.job_id AND rv.reviewer_id=$2 AND rv.reviewee_id=a.seeker_id) AS "hasReviewed"
      FROM job_applications a JOIN job_listings j ON j.id = a.job_id AND j.poster_id = $2 JOIN v_public_profiles p ON p.user_id = a.seeker_id WHERE a.job_id=$1 ORDER BY a.match_score DESC NULLS LAST`, [id, u.id]))).rows);
  }));
  app.patch('/applications/:id', h(async (req, res) => {
    const u = asType(req, 'job_poster'); const id = z.string().uuid().parse(req.params.id);
    const b = z.object({ status: z.enum(['under_review', 'shortlisted', 'interview_requested', 'accepted', 'declined']) }).parse(req.body);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`UPDATE job_applications a SET status=$2::application_status FROM job_listings j WHERE a.id=$1 AND j.id=a.job_id AND j.poster_id=$3 RETURNING a.seeker_id, j.id AS job_id, j.title`, [id, b.status, u.id]));
    if (!r.rows[0]) throw new HttpError(404, 'Application not found');
    const map: Record<string, [string, string] | undefined> = { shortlisted: ['application_shortlisted', 'You were shortlisted'], interview_requested: ['application_shortlisted', 'Interview requested'], accepted: ['application_accepted', 'Your application was accepted'], declined: ['application_declined', 'Your application was declined'] };
    const m = map[b.status];
    if (m) await notify(r.rows[0].seeker_id, m[0], `${m[1]}: ${r.rows[0].title}`, undefined, { job_id: r.rows[0].job_id });
    res.json({ ok: true });
  }));
  app.get('/jobs', h(async (req, res) => {
    const q = z.object({ category: z.coerce.number().int().optional(), province: z.coerce.number().int().optional(), q: z.string().max(80).optional(),
      lat: z.coerce.number().optional(), lng: z.coerce.number().optional(), radiusKm: z.coerce.number().max(100).optional(), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) }).parse(req.query);
    const geo = q.lat !== undefined && q.lng !== undefined && q.radiusKm !== undefined;
    const r = await tx(pool, {}, (c) => c.query(`SELECT id, title, category_name AS "categoryName", payment_structure AS "paymentStructure", budget_min AS "budgetMin", budget_max AS "budgetMax", currency, province, area_label AS "areaLabel", lat_public AS "lat", lng_public AS "lng",
      published_at AS "publishedAt", application_deadline AS "applicationDeadline", required_skills AS "requiredSkills", poster_identity_verified AS "posterIdentityVerified", poster_basic_verified AS "posterBasicVerified"
      FROM v_public_jobs WHERE ($1::int IS NULL OR category_id=$1) AND ($2::int IS NULL OR province=(SELECT name FROM provinces WHERE id=$2)) AND ($3::text IS NULL OR title ILIKE '%'||$3||'%')
      AND (NOT $4::boolean OR haversine_km($5::numeric,$6::numeric,lat_public,lng_public) <= $7::float8) ORDER BY published_at DESC LIMIT $8 OFFSET $9`,
      [q.category ?? null, q.province ?? null, q.q ? q.q.replace(/[\\%_]/g, '\\$&') : null, geo, q.lat ?? null, q.lng ?? null, q.radiusKm ?? null, q.limit, (q.page - 1) * q.limit]));
    res.json({ page: q.page, results: r.rows });
  }));
  app.get('/jobs/:id', h(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const r = await tx(pool, {}, (c) => c.query(`SELECT v.*, p.display_name AS poster_display_name, p.bio AS poster_bio, p.province AS poster_province, p.languages AS poster_languages, p.review_count AS poster_review_count, p.communication AS poster_communication, p.reliability AS poster_reliability, p.professionalism AS poster_professionalism, p.quality_of_work AS poster_quality_of_work, p.punctuality AS poster_punctuality, p.basic_verified AS poster_basic_verified, p.identity_verified AS poster_identity_verified, p.portfolio_url AS poster_portfolio_url
      FROM v_public_jobs v
      LEFT JOIN job_listings l ON l.id = v.id
      LEFT JOIN v_public_profiles p ON p.user_id = l.poster_id
      WHERE v.id=$1`, [id]));
    if (!r.rows[0]) throw new HttpError(404, 'Job not found');
    res.json(r.rows[0]);
  }));
  app.post('/jobs/:id/apply', h(async (req, res) => {
    const u = asType(req, 'job_seeker'); const id = z.string().uuid().parse(req.params.id);
    const b = z.object({ intro: z.string().max(1000).optional() }).parse(req.body ?? {});
    const a = await tx(pool, ctxOf(u), async (c) => (await c.query(`INSERT INTO job_applications(job_id, seeker_id, intro) VALUES ($1,$2,$3) RETURNING id, status, match_score AS "matchScore"`, [id, u.id, b.intro ?? null])).rows[0]);
    await tx(pool, { system: true }, (c) => c.query(`INSERT INTO notifications(user_id, type, channel, title) SELECT poster_id, 'application_received', 'in_app', 'New application: ' || title FROM job_listings WHERE id=$1`, [id]));
    res.status(201).json(a);
  }));
  app.post('/applications/:id/withdraw', h(async (req, res) => {
    const u = asType(req, 'job_seeker'); const id = z.string().uuid().parse(req.params.id);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`UPDATE job_applications SET status='withdrawn' WHERE id=$1 AND seeker_id=$2 AND status IN ('submitted','under_review','shortlisted','interview_requested')`, [id, u.id]));
    if (!r.rowCount) throw new HttpError(404, 'Application not found');
    res.json({ ok: true });
  }));

  // ================= ADMIN =================
  const staff = (req: Req, roles: string[]) => { const u = auth(req); if (!u.roles.some((r) => roles.includes(r))) throw new HttpError(403, 'Not allowed'); if (u.roles.includes('super_admin')) { const time = u.mfaVerifiedAt ? new Date(u.mfaVerifiedAt).getTime() : 0; if (!time || Date.now() - time > OWNER_STEP_UP_MS) throw new HttpError(403, 'Owner verification expired. Sign in again with your authenticator.'); } return u; };
  app.get('/admin/review-queue', h(async (req, res) => {
    const u = staff(req, ['content_moderator', 'super_admin']);
    res.json((await tx(pool, ctxOf(u), (c) => c.query(`SELECT id, title, risk_score AS "riskScore", risk_flags AS "riskFlags", created_at AS "createdAt" FROM job_listings WHERE status='pending_review' AND deleted_at IS NULL ORDER BY risk_score DESC, created_at LIMIT 100`))).rows);
  }));
  app.post('/admin/listings/:id/moderate', h(async (req, res) => {
    const u = staff(req, ['content_moderator', 'super_admin']); const id = z.string().uuid().parse(req.params.id);
    const b = z.object({ action: z.enum(['approve', 'reject', 'suspend']), reason: z.string().max(500).optional() }).parse(req.body);
    await tx(pool, ctxOf(u), (c) => c.query('SELECT moderate_listing($1,$2,$3,$4)', [id, u.id, b.action, b.reason ?? null]));
    if (b.action === 'approve') await runMatching(id);
    res.json({ ok: true });
  }));

  // ================= MESSAGING, BLOCKS, REPORTS, REVIEWS, SUPPORT, DATA RIGHTS =================
  const uuid = z.string().uuid();
  const burst = (limit: number, windowMs: number, error: string) => rateLimit({ windowMs, limit, standardHeaders: true, legacyHeaders: false, message: { error } });
  const messageLimiter = burst(30, 60_000, 'Too many messages. Slow down.');
  const reportLimiter = burst(10, 60 * 60_000, 'Too many reports. Try again later.');
  const supportLimiter = burst(5, 60 * 60_000, 'Too many support requests. Try again later.');
  const auditStaff = (u: User, req: Req, action: string, entityType: string, entityId?: string, after?: unknown) => tx(pool, { system: true }, (c) => c.query(
    `INSERT INTO audit_logs(actor_id, actor_role, action, entity_type, entity_id, ip, user_agent, after_state) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [u.id, u.roles.join(','), action, entityType, entityId ?? null, req.ip ?? null, req.get('user-agent') ?? null, after === undefined ? null : JSON.stringify(after)]));

  // A conversation can only start from a real application: the job poster opens it with an applicant. No cold messages.
  app.post('/conversations', h(async (req, res) => {
    const u = asType(req, 'job_poster'); const b = z.object({ applicationId: uuid }).parse(req.body);
    const id = await tx(pool, ctxOf(u), async (c) => {
      const a = (await c.query(`SELECT a.seeker_id, a.job_id FROM job_applications a JOIN job_listings j ON j.id = a.job_id
        WHERE a.id=$1 AND j.poster_id=$2 AND a.status NOT IN ('declined','withdrawn')`, [b.applicationId, u.id])).rows[0];
      if (!a) throw new HttpError(404, 'Application not found');
      const ex = await c.query(`SELECT c.id FROM conversations c WHERE c.job_id=$1
        AND EXISTS (SELECT 1 FROM conversation_participants WHERE conversation_id=c.id AND user_id=$2)
        AND EXISTS (SELECT 1 FROM conversation_participants WHERE conversation_id=c.id AND user_id=$3) LIMIT 1`, [a.job_id, u.id, a.seeker_id]);
      if (ex.rows[0]) return ex.rows[0].id as string;
      const cv = await c.query('INSERT INTO conversations(job_id, created_by) VALUES ($1,$2) RETURNING id', [a.job_id, u.id]);
      await c.query('INSERT INTO conversation_participants(conversation_id, user_id) VALUES ($1,$2), ($1,$3)', [cv.rows[0].id, u.id, a.seeker_id]);
      return cv.rows[0].id as string;
    });
    res.status(201).json({ id });
  }));
  app.get('/conversations', h(async (req, res) => {
    const u = auth(req);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`
      SELECT c.id, c.job_id AS "jobId", j.title AS "jobTitle", p.display_name AS "withName",
        (SELECT body FROM messages m WHERE m.conversation_id = c.id AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 1) AS "lastMessage",
        (SELECT created_at FROM messages m WHERE m.conversation_id = c.id AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 1) AS "lastAt",
        (SELECT count(*)::int FROM messages m WHERE m.conversation_id = c.id AND m.sender_id <> $1 AND m.deleted_at IS NULL AND m.created_at > COALESCE(cp.last_read_at, 'epoch')) AS unread
      FROM conversation_participants cp JOIN conversations c ON c.id = cp.conversation_id
      JOIN conversation_participants o ON o.conversation_id = c.id AND o.user_id <> $1
      LEFT JOIN job_listings j ON j.id = c.job_id LEFT JOIN v_public_profiles p ON p.user_id = o.user_id
      WHERE cp.user_id = $1 ORDER BY "lastAt" DESC NULLS LAST LIMIT 100`, [u.id]));
    res.json(r.rows);
  }));
  app.get('/conversations/:id/messages', h(async (req, res) => {
    const u = auth(req); const id = uuid.parse(req.params.id);
    const q = z.object({ before: z.coerce.number().int().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).parse(req.query);
    const rows = await tx(pool, ctxOf(u), async (c) => {
      const m = await c.query(`SELECT id::text AS id, (sender_id = $2) AS mine, body, (flagged_reason IS NOT NULL AND sender_id <> $2) AS warning, created_at AS "createdAt"
        FROM messages WHERE conversation_id=$1 AND deleted_at IS NULL AND ($3::bigint IS NULL OR id < $3) ORDER BY messages.id DESC LIMIT $4`, [id, u.id, q.before ?? null, q.limit]);
      await c.query('UPDATE conversation_participants SET last_read_at = now() WHERE conversation_id=$1 AND user_id=$2', [id, u.id]);
      return m.rows;
    });
    res.json(rows.reverse());
  }));
  app.post('/conversations/:id/messages', messageLimiter, h(async (req, res) => {
    const u = auth(req); const id = uuid.parse(req.params.id);
    const b = z.object({ body: z.string().trim().min(1).max(2000) }).parse(req.body);
    let m: { id: string; flagged_reason: string | null }, others: string[];
    try {
      ({ m, others } = await tx(pool, ctxOf(u), async (c) => ({
        m: (await c.query('INSERT INTO messages(conversation_id, sender_id, body) VALUES ($1,$2,$3) RETURNING id::text AS id, flagged_reason', [id, u.id, b.body])).rows[0],
        // Recipients are looked up as the sender: conversation membership is only visible to members.
        others: (await c.query('SELECT user_id FROM conversation_participants WHERE conversation_id=$1 AND user_id <> $2', [id, u.id])).rows.map((r) => r.user_id as string),
      })));
    } catch (e) {
      const x = e as { code?: string };
      // Blocked, not a member, or no such conversation all look the same to the sender, so a block is never revealed.
      if (x.code === '42501' || x.code === 'P0001') throw new HttpError(422, 'Message could not be sent');
      throw e;
    }
    // The message text is deliberately not copied into the notification.
    for (const to of others) await notify(to, 'new_message', 'You have a new message', undefined, { conversation_id: id });
    res.status(201).json({ id: m.id, flagged: m.flagged_reason !== null });
  }));

  app.get('/blocks', h(async (req, res) => {
    const u = auth(req);
    res.json((await tx(pool, ctxOf(u), (c) => c.query(`SELECT b.blocked_id AS "userId", p.display_name AS "displayName", b.created_at AS "createdAt" FROM user_blocks b LEFT JOIN v_public_profiles p ON p.user_id = b.blocked_id WHERE b.blocker_id=$1 ORDER BY b.created_at DESC`, [u.id]))).rows);
  }));
  app.put('/blocks/:userId', h(async (req, res) => {
    const u = auth(req); const target = uuid.parse(req.params.userId);
    await tx(pool, ctxOf(u), (c) => c.query('INSERT INTO user_blocks(blocker_id, blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [u.id, target]));
    res.json({ ok: true });
  }));
  app.delete('/blocks/:userId', h(async (req, res) => {
    const u = auth(req); const target = uuid.parse(req.params.userId);
    await tx(pool, ctxOf(u), (c) => c.query('DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2', [u.id, target]));
    res.json({ ok: true });
  }));

  app.post('/reports', reportLimiter, h(async (req, res) => {
    const u = auth(req);
    const b = z.object({ targetType: z.enum(['user', 'job', 'message', 'review']), targetId: z.string().trim().min(1).max(64), reason: z.string().trim().min(2).max(100),
      details: z.string().trim().max(2000).optional(), urgency: z.enum(['low', 'normal', 'high', 'emergency']).default('normal') }).parse(req.body);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`INSERT INTO reports(reporter_id, target_type, target_id, reason, details, urgency) VALUES ($1,$2::report_target,$3,$4,$5,$6::report_urgency) RETURNING id`,
      [u.id, b.targetType, b.targetId, b.reason, b.details ?? null, b.urgency]));
    res.status(201).json({ id: r.rows[0].id, message: 'Thank you. Our team will review your report.' });
  }));

  // Poster marks the job done; this unlocks reviews for the poster and the accepted worker(s).
  app.post('/my/jobs/:id/complete', h(async (req, res) => {
    const u = asType(req, 'job_poster'); const id = uuid.parse(req.params.id);
    const workers = await tx(pool, ctxOf(u), async (c) => {
      const r = await c.query(`UPDATE job_listings SET status='completed' WHERE id=$1 AND poster_id=$2 AND status IN ('published','applications_open','in_progress') RETURNING id`, [id, u.id]);
      if (!r.rows[0]) throw new HttpError(404, 'Job not found or not open');
      return (await c.query(`UPDATE job_applications SET status='completed' WHERE job_id=$1 AND status='accepted' RETURNING seeker_id`, [id])).rows as { seeker_id: string }[];
    });
    for (const w of workers) await notify(w.seeker_id, 'job_completion', 'A job you worked on was marked complete. You can now leave a review.');
    res.json({ ok: true, workersNotified: workers.length });
  }));
  app.post('/jobs/:id/reviews', h(async (req, res) => {
    const u = auth(req); const id = uuid.parse(req.params.id);
    const star = z.number().int().min(1).max(5);
    const b = z.object({ revieweeId: uuid, communication: star, reliability: star, professionalism: star, qualityOfWork: star, punctuality: star, comment: z.string().trim().max(1500).optional() }).parse(req.body);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`INSERT INTO reviews(job_id, reviewer_id, reviewee_id, communication, reliability, professionalism, quality_of_work, punctuality, comment) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [id, u.id, b.revieweeId, b.communication, b.reliability, b.professionalism, b.qualityOfWork, b.punctuality, b.comment ?? null]));
    res.status(201).json({ id: r.rows[0].id });
  }));
  app.get('/users/:id/ratings', h(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const r = await tx(pool, {}, (c) => c.query(`SELECT review_count::int AS "reviewCount", communication::float8, reliability::float8, professionalism::float8, quality_of_work::float8 AS "qualityOfWork", punctuality::float8 FROM v_user_ratings WHERE user_id=$1`, [id]));
    res.json(r.rows[0] ?? { reviewCount: 0 });
  }));

  // Support: works logged in or out. Anonymous requests must give a contact email.
  app.post('/support', supportLimiter, h(async (req, res) => {
    const b = z.object({ subject: z.string().trim().min(3).max(150), body: z.string().trim().min(10).max(4000), contactEmail: email.optional() }).parse(req.body);
    if (!req.user && !b.contactEmail) throw new HttpError(400, 'Please give an email address so we can reply');
    const reference = randomUUID();   // generated here: anonymous callers cannot SELECT the row back (row-level security), so no RETURNING
    await tx(pool, req.user ? ctxOf(req.user) : { system: true }, (c) => c.query(`INSERT INTO support_tickets(id, user_id, contact_email, subject, body) VALUES ($1,$2,$3,$4,$5)`,
      [reference, req.user?.id ?? null, req.user ? null : b.contactEmail, b.subject, b.body]));
    res.status(201).json({ reference, message: 'We have your request and will reply by email.' });
  }));
  app.get('/me/support', h(async (req, res) => {
    const u = auth(req);
    res.json((await tx(pool, ctxOf(u), (c) => c.query(`SELECT id, subject, status, created_at AS "createdAt" FROM support_tickets WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50`, [u.id]))).rows);
  }));

  // Your data: a self-service export, and requests that staff must action.
  app.get('/me/export', h(async (req, res) => {
    const u = auth(req);
    const data = await tx(pool, ctxOf(u), async (c) => {
      const q = async (sql: string) => (await c.query(sql, [u.id])).rows;
      const out = {
        exportedAt: new Date().toISOString(),
        account: (await q(`SELECT email, mobile, account_type, status, email_verified_at, mobile_verified_at, created_at, last_login_at FROM users WHERE id=$1`))[0],
        profile: (await q(`SELECT full_name, province_id, lat, lng, radius_km, years_experience, expected_rate_min, rate_basis, bio, poster_kind FROM user_profiles WHERE user_id=$1`))[0],
        skills: await q(`SELECT s.name FROM user_skills us JOIN skills s ON s.id = us.skill_id WHERE us.user_id=$1`),
        applications: await q(`SELECT id, job_id, status, intro, match_score, created_at FROM job_applications WHERE seeker_id=$1`),
        jobsPosted: await q(`SELECT id, title, description, status, created_at FROM job_listings WHERE poster_id=$1 AND deleted_at IS NULL`),
        messagesSent: await q(`SELECT conversation_id, body, created_at FROM messages WHERE sender_id=$1 AND deleted_at IS NULL`),
        reviewsGiven: await q(`SELECT job_id, reviewee_id, communication, reliability, professionalism, quality_of_work, punctuality, comment, created_at FROM reviews WHERE reviewer_id=$1`),
        reviewsReceived: await q(`SELECT job_id, communication, reliability, professionalism, quality_of_work, punctuality, comment, created_at FROM reviews WHERE reviewee_id=$1 AND status='published'`),
        consents: await q(`SELECT kind, document_version, granted, created_at FROM consent_records WHERE user_id=$1 ORDER BY id`),
        signIns: await q(`SELECT created_at, ip, success FROM login_events WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`),
      };
      await c.query(`INSERT INTO data_requests(user_id, kind, details, status, resolved_at) VALUES ($1,'access','Self-service export','resolved', now())`, [u.id]);
      return out;
    });
    res.setHeader('Content-Disposition', 'attachment; filename="doogle-my-data.json"').json(data);
  }));
  app.post('/me/data-requests', h(async (req, res) => {
    const u = auth(req); const b = z.object({ kind: z.enum(['correction', 'deletion', 'complaint']), details: z.string().trim().max(2000).optional() }).parse(req.body);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`INSERT INTO data_requests(user_id, kind, details) VALUES ($1,$2,$3) RETURNING id`, [u.id, b.kind, b.details ?? null]));
    res.status(201).json({ id: r.rows[0].id, message: 'Your request is recorded. A person will review it and reply by email. Some records may have to be kept by law.' });
  }));
  app.get('/me/data-requests', h(async (req, res) => {
    const u = auth(req);
    res.json((await tx(pool, ctxOf(u), (c) => c.query(`SELECT id, kind, status, created_at AS "createdAt", resolved_at AS "resolvedAt" FROM data_requests WHERE user_id=$1 ORDER BY created_at DESC`, [u.id]))).rows);
  }));

  // ================= ADMIN: users, reports, support, audit log, analytics =================
  const page = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25) });
  const USER_ADMINS = ['super_admin', 'support_agent', 'security_admin', 'verification_officer'];
  app.get('/admin/users', h(async (req, res) => {
    const u = staff(req, USER_ADMINS);
    const q = page.extend({ q: z.string().trim().max(80).optional(), status: z.enum(['pending', 'active', 'suspended', 'deleted']).optional(), accountType: z.enum(['job_seeker', 'job_poster', 'admin']).optional() }).parse(req.query);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`SELECT u.id, u.email, right(u.mobile, 3) AS "mobileEnd", u.account_type AS "accountType", u.status, u.risk_score AS "riskScore", u.created_at AS "createdAt", u.last_login_at AS "lastLoginAt", p.full_name AS "fullName"
      FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
      WHERE u.deleted_at IS NULL AND ($6::boolean OR (u.account_type <> 'admin' AND NOT EXISTS (SELECT 1 FROM user_roles owner_role WHERE owner_role.user_id = u.id AND owner_role.role::text = 'super_admin'))) AND ($1::text IS NULL OR u.email::text ILIKE '%'||$1||'%' OR p.full_name ILIKE '%'||$1||'%') AND ($2::text IS NULL OR u.status::text=$2) AND ($3::text IS NULL OR u.account_type::text=$3)
      ORDER BY u.created_at DESC LIMIT $4 OFFSET $5`, [q.q ? q.q.replace(/[\\%_]/g, '\\$&') : null, q.status ?? null, q.accountType ?? null, q.limit, (q.page - 1) * q.limit, u.roles.includes('super_admin')]));
    await auditStaff(u, req, 'view_user_list', 'users', undefined, { q: q.q ?? null, status: q.status ?? null, returned: r.rowCount });
    res.json({ page: q.page, results: r.rows });
  }));
  app.post('/admin/users/:id/status', h(async (req, res) => {
    const u = staff(req, ['super_admin', 'security_admin']); const id = uuid.parse(req.params.id);
    const b = z.object({ status: z.enum(['suspended', 'active']), reason: z.string().trim().min(3).max(500) }).parse(req.body);
    if (id === u.id) throw new HttpError(422, 'You cannot change your own account status');
    await tx(pool, ctxOf(u), async (c) => {
      const ownerTarget = await c.query(`SELECT 1 FROM user_roles WHERE user_id=$1 AND role::text='super_admin'`, [id]);
      if (ownerTarget.rowCount && !u.roles.includes('super_admin')) throw new HttpError(404, 'User not found or cannot change status');
      const r = await c.query(`UPDATE users SET status=$2::account_status WHERE id=$1 AND status IN ('active','suspended') AND deleted_at IS NULL
        AND ($2 = 'suspended' OR (email_verified_at IS NOT NULL AND mobile_verified_at IS NOT NULL AND adult_confirmed_at IS NOT NULL)) RETURNING id`, [id, b.status]);
      if (!r.rows[0]) throw new HttpError(404, 'User not found or cannot change status');
      if (b.status === 'suspended') await c.query('UPDATE user_sessions SET revoked_at = now() WHERE user_id=$1 AND revoked_at IS NULL', [id]);
      await c.query(`INSERT INTO moderation_records(target_type, target_id, action, reason, moderator_id) VALUES ('user',$1,$2,$3,$4)`, [id, b.status === 'suspended' ? 'suspend' : 'restore', b.reason, u.id]);
    });
    await auditStaff(u, req, 'user_' + b.status, 'users', id, { reason: b.reason });
    res.json({ ok: true });
  }));
  const REPORT_ADMINS = ['super_admin', 'content_moderator', 'support_agent', 'security_admin'];
  app.get('/admin/reports', h(async (req, res) => {
    const u = staff(req, REPORT_ADMINS);
    const q = page.extend({ status: z.enum(['open', 'in_review', 'resolved', 'dismissed']).default('open') }).parse(req.query);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`SELECT id, target_type AS "targetType", target_id AS "targetId", reason, details, urgency, status, assigned_to AS "assignedTo", created_at AS "createdAt"
      FROM reports WHERE status=$1::case_status ORDER BY CASE urgency WHEN 'emergency' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, created_at LIMIT $2 OFFSET $3`, [q.status, q.limit, (q.page - 1) * q.limit]));
    res.json({ page: q.page, results: r.rows });
  }));
  app.patch('/admin/reports/:id', h(async (req, res) => {
    const u = staff(req, REPORT_ADMINS); const id = uuid.parse(req.params.id);
    const b = z.object({ status: z.enum(['in_review', 'resolved', 'dismissed']) }).parse(req.body);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`UPDATE reports SET status=$2::case_status, assigned_to=COALESCE(assigned_to,$3), resolved_at = CASE WHEN $2 IN ('resolved','dismissed') THEN now() ELSE NULL END WHERE id=$1 RETURNING id`, [id, b.status, u.id]));
    if (!r.rows[0]) throw new HttpError(404, 'Report not found');
    await auditStaff(u, req, 'report_' + b.status, 'reports', id);
    res.json({ ok: true });
  }));
  const SUPPORT_ADMINS = ['super_admin', 'support_agent'];
  app.get('/admin/support-tickets', h(async (req, res) => {
    const u = staff(req, SUPPORT_ADMINS);
    const q = page.extend({ status: z.enum(['open', 'in_review', 'resolved', 'dismissed']).default('open') }).parse(req.query);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`SELECT t.id, t.subject, t.body, COALESCE(t.contact_email, owner.email) AS "contactEmail", t.user_id AS "userId", t.status, t.created_at AS "createdAt"
      FROM support_tickets t LEFT JOIN users owner ON owner.id=t.user_id WHERE t.status=$1::case_status ORDER BY t.created_at LIMIT $2 OFFSET $3`, [q.status, q.limit, (q.page - 1) * q.limit]));
    await auditStaff(u, req, 'view_support_tickets', 'support_tickets', undefined, { returned: r.rowCount });
    res.json({ page: q.page, results: r.rows });
  }));
  app.patch('/admin/support-tickets/:id', h(async (req, res) => {
    const u = staff(req, SUPPORT_ADMINS); const id = uuid.parse(req.params.id);
    const b = z.object({ status: z.enum(['in_review', 'resolved', 'dismissed']) }).parse(req.body);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`UPDATE support_tickets SET status=$2::case_status, assigned_to=COALESCE(assigned_to,$3), updated_at=now() WHERE id=$1 RETURNING id`, [id, b.status, u.id]));
    if (!r.rows[0]) throw new HttpError(404, 'Ticket not found');
    await auditStaff(u, req, 'ticket_' + b.status, 'support_tickets', id);
    res.json({ ok: true });
  }));
  app.get('/admin/audit-log', h(async (req, res) => {
    const u = staff(req, ['super_admin', 'security_admin']);
    const q = page.extend({ entityType: z.string().max(60).optional(), entityId: z.string().max(80).optional(), actorId: uuid.optional(), action: z.string().max(60).optional() }).parse(req.query);
    const r = await tx(pool, ctxOf(u), (c) => c.query(`SELECT id::text AS id, actor_id AS "actorId", actor_role AS "actorRole", action, entity_type AS "entityType", entity_id AS "entityId", before_state AS "before", after_state AS "after", created_at AS "createdAt"
      FROM audit_logs WHERE ($7::boolean OR actor_role NOT LIKE '%super_admin%') AND ($1::text IS NULL OR entity_type=$1) AND ($2::text IS NULL OR entity_id=$2) AND ($3::uuid IS NULL OR actor_id=$3) AND ($4::text IS NULL OR action=$4)
      ORDER BY audit_logs.id DESC LIMIT $5 OFFSET $6`, [q.entityType ?? null, q.entityId ?? null, q.actorId ?? null, q.action ?? null, q.limit, (q.page - 1) * q.limit, u.roles.includes('super_admin')]));
    res.json({ page: q.page, results: r.rows });
  }));
  // Counts only: no personal data is returned.
  app.get('/admin/analytics', h(async (req, res) => {
    const u = staff(req, ['super_admin', 'commercial_manager', 'security_admin']);
    const out = await tx(pool, ctxOf(u), async (c) => {
      const rows = async (sql: string) => (await c.query(sql)).rows;
      return {
        users: await rows(`SELECT account_type AS "accountType", status, count(*)::int AS n FROM users WHERE deleted_at IS NULL GROUP BY 1,2 ORDER BY 1,2`),
        jobs: await rows(`SELECT status, count(*)::int AS n FROM job_listings WHERE deleted_at IS NULL GROUP BY 1 ORDER BY 1`),
        signupsLast30Days: await rows(`SELECT created_at::date AS day, count(*)::int AS n FROM users WHERE deleted_at IS NULL AND created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 1`),
        applicationsLast30Days: (await rows(`SELECT count(*)::int AS n FROM job_applications WHERE created_at > now() - interval '30 days'`))[0].n,
        openReports: await rows(`SELECT urgency, count(*)::int AS n FROM reports WHERE status IN ('open','in_review') GROUP BY 1`),
        openSupportTickets: (await rows(`SELECT count(*)::int AS n FROM support_tickets WHERE status IN ('open','in_review')`))[0].n,
        listingsAwaitingReview: (await rows(`SELECT count(*)::int AS n FROM job_listings WHERE status='pending_review' AND deleted_at IS NULL`))[0].n,
      };
    });
    res.json(out);
  }));

  // Public lookup lists the screens need for dropdowns and pickers.
  app.get('/reference', h(async (_req, res) => {
    const out = await tx(pool, {}, async (c) => ({
      provinces: (await c.query('SELECT id, code, name FROM provinces ORDER BY name')).rows,
      categories: (await c.query('SELECT id, slug, name FROM job_categories WHERE is_active ORDER BY sort_order, name')).rows,
      skills: (await c.query('SELECT id, name::text AS name, category_id AS "categoryId" FROM skills WHERE is_active ORDER BY name')).rows,
    }));
    res.json(out);
  }));
  registerIdentityRoutes(app, { pool, auth, ctxOf, staff, auditStaff, h, uuid, HttpError, uploadsEnabled: process.env.IDENTITY_UPLOADS_ENABLED === 'true' });
  app.get('/health', (_req, res) => void res.json({ ok: true }));
  app.get('/ready', h(async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'ready' });
  }));
  app.use((_req, res) => void res.status(404).json({ error: 'Not found' }));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
    if (err instanceof z.ZodError) return void res.status(400).json({ error: 'Invalid input', details: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })) });
    const e = err as { code?: string; message?: string };
    if (e.code === '23505') return void res.status(409).json({ error: 'Already exists' });
    if (e.code === '23503') return void res.status(404).json({ error: 'Not found' });
    if (e.code === '23514' || e.code === '22P02') return void res.status(422).json({ error: 'Those details are not allowed' });
    if (e.code === 'P0001') return void res.status(422).json({ error: e.message });
    if (e.code === '42501') return void res.status(403).json({ error: 'Not allowed' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  });
  return app;
}

