import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { makePool } from '../src/db.js';
import { hashPassword, totpCode } from '../src/security.js';
import { MemoryNotifier, allowAllCaptcha } from '../src/providers.js';

const ORIGIN = 'http://localhost:3000';
const env = { NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL!, OTP_SECRET: 'x'.repeat(40), MFA_ENCRYPTION_KEY: 'a'.repeat(64), AUTH_RATE_MAX: '1000', ALLOWED_ORIGIN: ORIGIN } as NodeJS.ProcessEnv;
const notifier = new MemoryNotifier();
const pool = makePool(env.DATABASE_URL!);
const admin = new pg.Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
let server: Server, base = '', limited: Server, limitedBase = '';
const rnd = String(Date.now()).slice(-7);

function client(b = () => base) {
  let cookie = '';
  return {
    async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
      const r = await fetch(b() + path, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
      const sc = r.headers.getSetCookie();
      if (sc.length) { const first = sc[0].split(';')[0]; cookie = first.endsWith('=') ? '' : first; }
      const text = await r.text();
      return { status: r.status, body: text ? JSON.parse(text) : null, text, headers: r.headers };
    },
  };
}
const codeFor = (to: string, channel: 'email' | 'sms') => [...notifier.outbox].reverse().find((m) => m.to === to && m.channel === channel)!.text.match(/\b\d{6}\b/)![0];
const ids = { category: 0, lawn: 0, garden: 0 };

before(async () => {
  const cfg = loadConfig(env);
  server = createApp({ pool, config: cfg, notifier, captcha: allowAllCaptcha }).listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  limited = createApp({ pool, config: loadConfig({ ...env, AUTH_RATE_MAX: '3' }), notifier, captcha: allowAllCaptcha }).listen(0);
  limitedBase = `http://127.0.0.1:${(limited.address() as AddressInfo).port}`;
  ids.category = (await admin.query(`SELECT id FROM job_categories WHERE slug='gardening'`)).rows[0].id;
  ids.lawn = (await admin.query(`SELECT id FROM skills WHERE name='Lawn mowing'`)).rows[0].id;
  ids.garden = (await admin.query(`SELECT id FROM skills WHERE name='Garden maintenance'`)).rows[0].id;
});
after(async () => { server.close(); limited.close(); await pool.end(); await admin.end(); });

const seekerEmail = `seeker${rnd}@test.local`, seekerMobile = `+2782${rnd}`, posterEmail = `poster${rnd}@test.local`, posterMobile = `+2783${rnd}`;
const seeker = client(), poster = client(), mod = client(), anon = client();
const reg = (o: Record<string, unknown>) => ({ fullName: 'Test Seeker', email: seekerEmail, mobile: seekerMobile, password: 'Str0ngPassw0rd', accountType: 'job_seeker', provinceId: 3, adultConfirmed: true, acceptTerms: true, acceptPrivacy: true, ...o });
let jobId = '', applicationId = '';

test('health endpoint and security headers', async () => {
  const r = await anon.call('GET', '/health');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-powered-by'), null);
  assert.ok(r.headers.get('x-content-type-options'));
});
test('registration rejects weak passwords and missing 18+ confirmation', async () => {
  assert.equal((await anon.call('POST', '/auth/register', reg({ password: 'weak' }))).status, 400);
  assert.equal((await anon.call('POST', '/auth/register', reg({ adultConfirmed: false }))).status, 400);
  assert.equal((await anon.call('POST', '/auth/register', reg({ acceptTerms: false }))).status, 400);
});
test('seeker registers; duplicate registration is refused without revealing why', async () => {
  assert.equal((await anon.call('POST', '/auth/register', reg({}))).status, 201);
  const dup = await anon.call('POST', '/auth/register', reg({}));
  assert.equal(dup.status, 409);
  assert.ok(notifier.outbox.some((m) => m.to === seekerEmail) && notifier.outbox.some((m) => m.to === seekerMobile));
  const c = await admin.query(`SELECT kind FROM consent_records WHERE user_id=(SELECT id FROM users WHERE email=$1) ORDER BY id`, [seekerEmail]);
  assert.deepEqual(c.rows.map((r) => r.kind), ['terms', 'privacy', 'operational_notifications']);
});
test('login is refused before verification', async () => {
  assert.equal((await seeker.call('POST', '/auth/login', { email: seekerEmail, password: 'Str0ngPassw0rd' })).status, 403);
});
test('wrong code rejected; correct email and mobile codes activate the account', async () => {
  assert.equal((await anon.call('POST', '/auth/verify', { email: seekerEmail, channel: 'email', code: '000000' })).status, 400);
  assert.equal((await anon.call('POST', '/auth/verify', { email: seekerEmail, channel: 'email', code: codeFor(seekerEmail, 'email') })).body.accountActive, false);
  assert.equal((await anon.call('POST', '/auth/verify', { email: seekerEmail, channel: 'mobile', code: codeFor(seekerMobile, 'sms') })).body.accountActive, true);
});
test('seeker logs in, sees /me, and is basic-verified but not identity-verified', async () => {
  assert.equal((await seeker.call('POST', '/auth/login', { email: seekerEmail, password: 'wrong-password' })).status, 401);
  assert.equal((await seeker.call('POST', '/auth/login', { email: seekerEmail, password: 'Str0ngPassw0rd' })).status, 200);
  const me = await seeker.call('GET', '/me');
  assert.equal(me.body.accountType, 'job_seeker');
  assert.equal(me.body.verification.basic, true);
  assert.equal(me.body.verification.identity, false);
});
test('seeker completes their profile (Rosebank, 25 km, lawn skills, Saturdays)', async () => {
  const r = await seeker.call('PUT', '/me/profile', { lat: -26.1467, lng: 28.0436, radiusKm: 25, yearsExperience: 3, expectedRateMin: 100, rateBasis: 'hourly', skillIds: [ids.lawn, ids.garden], categoryIds: [ids.category], availabilityDays: [6] });
  assert.equal(r.status, 200);
});
test('poster registers, verifies and logs in; seekers cannot post jobs', async () => {
  const p = { fullName: 'Test Poster', email: posterEmail, mobile: posterMobile, accountType: 'job_poster', lat: -26.1076, lng: 28.0567 };
  assert.equal((await anon.call('POST', '/auth/register', reg(p))).status, 201);
  await anon.call('POST', '/auth/verify', { email: posterEmail, channel: 'email', code: codeFor(posterEmail, 'email') });
  await anon.call('POST', '/auth/verify', { email: posterEmail, channel: 'mobile', code: codeFor(posterMobile, 'sms') });
  assert.equal((await poster.call('POST', '/auth/login', { email: posterEmail, password: 'Str0ngPassw0rd' })).status, 200);
  const job = { title: 'Gardening Assistant', description: 'Help with weekly lawn mowing and garden maintenance at a home in Sandton. Tools are provided on site.', categoryId: ids.category, paymentStructure: 'hourly', budgetMax: 120, startDate: '2026-12-05', requiredExperienceYears: 1, provinceId: 3, areaLabel: 'Sandton', lat: -26.1076, lng: 28.0567, skillIds: [ids.lawn, ids.garden], publish: true };
  assert.equal((await seeker.call('POST', '/jobs', job)).status, 403);
  const created = await poster.call('POST', '/jobs', job);
  assert.equal(created.status, 201);
  assert.equal(created.body.status, 'published');
  jobId = created.body.id;
});
test('publishing triggers matching and a notification for the nearby seeker', async () => {
  const m = await seeker.call('GET', '/me/matches');
  const hit = m.body.find((x: { jobId: string }) => x.jobId === jobId);
  assert.ok(hit && Number(hit.score) >= 80, `expected a strong match, got ${JSON.stringify(m.body)}`);
  assert.ok(hit.reasons.length >= 3);
  const n = await seeker.call('GET', '/me/notifications');
  assert.ok(n.body.some((x: { title: string }) => /% Match: Gardening Assistant/.test(x.title)));
});
test('public listing hides exact location, poster identity and contact details', async () => {
  const r = await anon.call('GET', '/jobs?q=Gardening');
  const j = r.body.results.find((x: { id: string }) => x.id === jobId);
  assert.ok(j);
  for (const banned of ['lat_exact', 'lng_exact', 'poster_id', 'posterId', 'email', 'mobile']) assert.ok(!(banned in j), banned);
  assert.equal(Number(j.lat), -26.11);
  assert.equal((await anon.call('GET', '/jobs/' + jobId)).status, 200);
});
test('applications: login required, one per job, poster sees a privacy-safe applicant list', async () => {
  assert.equal((await anon.call('POST', `/jobs/${jobId}/apply`, {})).status, 401);
  const a = await seeker.call('POST', `/jobs/${jobId}/apply`, { intro: 'I can start Saturday.' });
  assert.equal(a.status, 201);
  assert.ok(Number(a.body.matchScore) >= 80);
  applicationId = a.body.id;
  assert.equal((await seeker.call('POST', `/jobs/${jobId}/apply`, {})).status, 409);
  const list = await poster.call('GET', `/my/jobs/${jobId}/applications`);
  assert.equal(list.body.length, 1);
  assert.equal(list.body[0].displayName, 'Test S.');
  assert.ok(!/@test\.local|\+27/.test(list.text), 'applicant list must not expose email or phone');
  assert.equal((await seeker.call('GET', `/my/jobs/${jobId}/applications`)).status, 403);
});
test('poster shortlists; seeker is notified and sees the new status; others cannot change it', async () => {
  assert.equal((await poster.call('PATCH', `/applications/${applicationId}`, { status: 'shortlisted' })).status, 200);
  const apps = await seeker.call('GET', '/me/applications');
  assert.equal(apps.body[0].status, 'shortlisted');
  assert.ok((await seeker.call('GET', '/me/notifications')).body.some((x: { title: string }) => /shortlisted/i.test(x.title)));
  assert.equal((await seeker.call('PATCH', `/applications/${applicationId}`, { status: 'accepted' })).status, 403);
});
test('a scam-like listing is held for moderation and a moderator can reject it', async () => {
  const scam = { title: 'Easy money no experience', description: 'Pay a registration fee of R200 to start working today. Send money via eWallet first and share your bank details.', categoryId: ids.category, paymentStructure: 'fixed', budgetMax: 5000, provinceId: 3, lat: -26.1, lng: 28.05, publish: true };
  const r = await poster.call('POST', '/jobs', scam);
  assert.equal(r.status, 201);
  assert.equal(r.body.heldForReview, true);
  assert.ok(r.body.riskFlags.includes('upfront_fee_request'));
  const scamId = r.body.id;
  assert.ok(!(await anon.call('GET', '/jobs?q=Easy')).body.results.some((x: { id: string }) => x.id === scamId));
  const email = `mod${rnd}@test.local`;
  await admin.query(`WITH u AS (INSERT INTO users(email,mobile,password_hash,account_type,status,email_verified_at,mobile_verified_at) VALUES ($1,$2,$3,'admin','active',now(),now()) RETURNING id)
    INSERT INTO user_roles(user_id, role) SELECT id, 'content_moderator' FROM u`, [email, `+2784${rnd}`, await hashPassword('Str0ngPassw0rd')]);
  await mod.call('POST', '/auth/login', { email, password: 'Str0ngPassw0rd' });
  assert.equal((await seeker.call('GET', '/admin/review-queue')).status, 403);
  const q = await mod.call('GET', '/admin/review-queue');
  assert.ok(q.body.some((x: { id: string }) => x.id === scamId));
  assert.equal((await mod.call('POST', `/admin/listings/${scamId}/moderate`, { action: 'reject', reason: 'Asks for upfront fee' })).status, 200);
  assert.ok(!(await mod.call('GET', '/admin/review-queue')).body.some((x: { id: string }) => x.id === scamId));
  const audit = await admin.query(`SELECT count(*)::int AS n FROM audit_logs WHERE entity_type='job_listings' AND entity_id=$1`, [scamId]);
  assert.ok(audit.rows[0].n >= 1);
});
test('logout-all revokes every session', async () => {
  const second = client();
  await second.call('POST', '/auth/login', { email: seekerEmail, password: 'Str0ngPassw0rd' });
  assert.equal((await second.call('GET', '/me')).status, 200);
  assert.equal((await seeker.call('POST', '/auth/logout-all')).status, 200);
  assert.equal((await second.call('GET', '/me')).status, 401);
});
test('password reset works with an emailed code and revokes sessions', async () => {
  assert.equal((await anon.call('POST', '/auth/password-reset/request', { email: 'nobody@test.local' })).status, 202);
  assert.equal((await anon.call('POST', '/auth/password-reset/request', { email: posterEmail })).status, 202);
  assert.equal((await anon.call('POST', '/auth/password-reset/confirm', { email: posterEmail, code: '000000', newPassword: 'N3wStrongPassw0rd' })).status, 400);
  assert.equal((await anon.call('POST', '/auth/password-reset/confirm', { email: posterEmail, code: codeFor(posterEmail, 'email'), newPassword: 'N3wStrongPassw0rd' })).status, 200);
  assert.equal((await poster.call('GET', '/me')).status, 401);
  assert.equal((await poster.call('POST', '/auth/login', { email: posterEmail, password: 'Str0ngPassw0rd' })).status, 401);
  assert.equal((await poster.call('POST', '/auth/login', { email: posterEmail, password: 'N3wStrongPassw0rd' })).status, 200);
});
test('account locks after repeated failed logins', async () => {
  const email = `lock${rnd}@test.local`;
  await admin.query(`INSERT INTO users(email,mobile,password_hash,account_type,status,email_verified_at,mobile_verified_at,adult_confirmed_at) VALUES ($1,$2,$3,'job_seeker','active',now(),now(),now())`, [email, `+2785${rnd}`, await hashPassword('Str0ngPassw0rd')]);
  const c = client();
  for (let i = 0; i < 5; i++) assert.equal((await c.call('POST', '/auth/login', { email, password: 'bad-password-1' })).status, 401);
  assert.equal((await c.call('POST', '/auth/login', { email, password: 'Str0ngPassw0rd' })).status, 429);
});
test('cross-site requests are refused and auth endpoints are rate limited', async () => {
  assert.equal((await anon.call('POST', '/auth/login', { email: 'a@b.co', password: 'x' }, { origin: 'https://evil.example' })).status, 403);
  const c = client(() => limitedBase);
  const codes: number[] = [];
  for (let i = 0; i < 5; i++) codes.push((await c.call('POST', '/auth/login', { email: 'nobody@test.local', password: 'x' })).status);
  assert.ok(codes.includes(429), JSON.stringify(codes));
});
test('registration still succeeds and reports deliveryFailed when SMS or email sending breaks', async () => {
  const broken = { sendEmail: async () => { throw new Error('provider down'); }, sendSms: async () => { throw new Error('provider down'); } };
  const s = createApp({ pool, config: loadConfig(env), notifier: broken, captcha: allowAllCaptcha }).listen(0);
  try {
    const r = await client(() => `http://127.0.0.1:${(s.address() as AddressInfo).port}`).call('POST', '/auth/register', reg({ email: `fail${rnd}@test.local`, mobile: `+2786${rnd}` }));
    assert.equal(r.status, 201);
    assert.equal(r.body.deliveryFailed, true);
  } finally { s.close(); }
});

test('reference data endpoint lists provinces, categories and skills', async () => {
  const r = await anon.call('GET', '/reference');
  assert.equal(r.status, 200);
  assert.equal(r.body.provinces.length, 9);
  assert.equal(r.body.categories.length, 17);
  assert.ok(r.body.skills.length >= 20);
});

test('owner bootstrap, passkey registration options, and TOTP fallback are scoped to the verified owner', async () => {
  const ownerEmail = `owner${rnd}@test.local`;
  const ownerPassword = 'OwnerPassw0rdSecure';
  const ownerHash = await hashPassword(ownerPassword);
  const ownerId = (await admin.query(
    "INSERT INTO users(email,mobile,password_hash,account_type,status,email_verified_at,mobile_verified_at,adult_confirmed_at) VALUES ($1,$2,$3,'job_poster','active',now(),now(),now()) RETURNING id",
    [ownerEmail, `+2787${rnd}`, ownerHash],
  )).rows[0].id as string;
  await admin.query("INSERT INTO user_profiles(user_id,full_name) VALUES ($1,'Themba Lebese')", [ownerId]);
  await admin.query("INSERT INTO user_roles(user_id,role) VALUES ($1,'super_admin')", [ownerId]);

  const ownerLogin = client();
  const passwordLogin = await ownerLogin.call('POST', '/auth/login', { email: ownerEmail, password: ownerPassword });
  assert.equal(passwordLogin.status, 202);
  assert.equal(passwordLogin.body.enrollmentRequired, true);
  const challenge = passwordLogin.body.challenge as string;
  const setup = await ownerLogin.call('POST', '/auth/totp/enroll', { challenge });
  assert.equal(setup.status, 200);
  assert.ok(setup.body.secret);
  const enrolled = await ownerLogin.call('POST', '/auth/totp/enroll/confirm', { challenge, code: totpCode(setup.body.secret) });
  assert.equal(enrolled.status, 200, JSON.stringify({ body: enrolled.body, codeLength: totpCode(setup.body.secret).length }));

  const owner = ownerLogin;
  const registration = await owner.call('POST', '/me/mfa/passkeys/register/options', {});
  assert.equal(registration.status, 200);
  assert.equal(registration.body.rp.id, 'localhost');
  assert.ok(registration.body.challenge);
  assert.deepEqual(registration.body.excludeCredentials, []);

  const ownerNext = client();
  const nextLogin = await ownerNext.call('POST', '/auth/login', { email: ownerEmail, password: ownerPassword });
  assert.equal(nextLogin.status, 202);
  assert.equal(nextLogin.body.enrollmentRequired, false);
  assert.equal(nextLogin.body.passkeyAvailable, false);
  const fallback = await ownerNext.call('POST', '/auth/totp/verify', {
    challenge: nextLogin.body.challenge,
    code: totpCode(setup.body.secret, Date.now() + 30_000),
  });
  assert.equal(fallback.status, 200);
  const replay = await ownerNext.call('POST', '/auth/totp/verify', {
    challenge: nextLogin.body.challenge,
    code: totpCode(setup.body.secret, Date.now() + 30_000),
  });
  assert.equal(replay.status, 401);
});
