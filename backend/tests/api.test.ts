import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { makePool, systemTx } from '../src/db.js';
import { hashPassword } from '../src/security.js';
import { MemoryNotifier, allowAllCaptcha } from '../src/providers.js';
import { encryptTotpSecret, newRecoveryCodes, newTotpSecret, recoveryCodeHash, totpAt } from '../src/mfa.js';

const ORIGIN = 'http://localhost:3000';
const env = { NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL!, SYSTEM_DATABASE_URL: process.env.TEST_SYSTEM_DATABASE_URL!, MFA_ENCRYPTION_KEY: 'ab'.repeat(32), OTP_SECRET: 'x'.repeat(40), AUTH_RATE_MAX: '1000', ALLOWED_ORIGIN: ORIGIN } as NodeJS.ProcessEnv;
const notifier = new MemoryNotifier();
const pool = makePool(env.DATABASE_URL!);
const systemPool = makePool(env.SYSTEM_DATABASE_URL!);
const admin = new pg.Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
const provisioner = new pg.Pool({ connectionString: process.env.TEST_PROVISIONING_DATABASE_URL });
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
const superAdminEmail = 'lebesethemba@yahoo.com';
let adminTotpSecret = '';
let adminRecoveryCodes: string[] = [];

before(async () => {
  const cfg = loadConfig(env);
  server = createApp({ pool, systemPool, config: cfg, notifier, captcha: allowAllCaptcha }).listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  limited = createApp({ pool, systemPool, config: loadConfig({ ...env, AUTH_RATE_MAX: '3' }), notifier, captcha: allowAllCaptcha }).listen(0);
  limitedBase = `http://127.0.0.1:${(limited.address() as AddressInfo).port}`;
  ids.category = (await admin.query(`SELECT id FROM job_categories WHERE slug='gardening'`)).rows[0].id;
  ids.lawn = (await admin.query(`SELECT id FROM skills WHERE name='Lawn mowing'`)).rows[0].id;
  ids.garden = (await admin.query(`SELECT id FROM skills WHERE name='Garden maintenance'`)).rows[0].id;
});
after(async () => { server.close(); limited.close(); await pool.end(); await systemPool.end(); await admin.end(); await provisioner.end(); });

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
  const s = createApp({ pool, systemPool, config: loadConfig(env), notifier: broken, captcha: allowAllCaptcha }).listen(0);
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

test('caller-set system/staff flags do not grant RLS access; only the separate DB identity does', async () => {
  const target = (await admin.query('SELECT id FROM users WHERE email=$1', [seekerEmail])).rows[0].id as string;
  const appClient = await pool.connect();
  try {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.user_id',$1,true), set_config('app.is_staff','on',true), set_config('app.is_system','on',true)", [target]);
    const flags = await appClient.query('SELECT public.app_is_staff() AS staff, public.app_is_system() AS system');
    assert.deepEqual(flags.rows[0], { staff: false, system: false });
    const privileges = await appClient.query("SELECT has_table_privilege(current_user,'user_roles','INSERT') AS can_grant, has_column_privilege(current_user,'users','two_factor_enabled','UPDATE') AS can_edit_mfa, has_function_privilege(current_user,'public.provision_initial_super_admin(public.citext,bytea,bigint,text[])','EXECUTE') AS can_provision");
    assert.deepEqual(privileges.rows[0], { can_grant: false, can_edit_mfa: false, can_provision: false });
    const own = await appClient.query('SELECT id FROM users');
    assert.deepEqual(own.rows.map((r) => r.id), [target]);
    assert.equal((await appClient.query('SELECT count(*)::int AS n FROM user_roles')).rows[0].n, 0);
    await assert.rejects(appClient.query(`INSERT INTO user_roles(user_id,role) VALUES($1,'support_agent')`, [target]), (e: any) => e.code === '42501');
    await appClient.query('ROLLBACK');
  } finally { appClient.release(); }
  const trusted = await systemTx(systemPool, {}, (c) => c.query('SELECT public.app_is_system() AS system'));
  assert.equal(trusted.rows[0].system, true);
});

test('offline provisioning login grants only the named personal admin and writes an audit record', async () => {
  adminTotpSecret = newTotpSecret(); adminRecoveryCodes = newRecoveryCodes();
  const created = await admin.query(`INSERT INTO users(email,mobile,password_hash,account_type,status,email_verified_at,mobile_verified_at,adult_confirmed_at)
    VALUES($1,$2,$3,'job_seeker','active',now(),now(),now()) RETURNING id`,
  [superAdminEmail, `+2787${rnd}`, await hashPassword('Str0ngPassw0rd')]);
  const step = Math.floor(Date.now() / 30_000) - 1;
  const privilege = await provisioner.query("SELECT has_function_privilege(current_user,'public.provision_initial_super_admin(public.citext,bytea,bigint,text[])','EXECUTE') AS allowed, pg_has_role(session_user,'doogle_app','member') AS app_role");
  assert.deepEqual(privilege.rows[0], { allowed: true, app_role: false });
  const result = await provisioner.query(`SELECT public.provision_initial_super_admin($1::public.citext,$2::bytea,$3::bigint,$4::text[]) AS user_id`, [
    superAdminEmail, encryptTotpSecret(adminTotpSecret, String(env.MFA_ENCRYPTION_KEY)), step, adminRecoveryCodes.map(recoveryCodeHash),
  ]);
  assert.equal(result.rows[0].user_id, created.rows[0].id);
  const account = await admin.query('SELECT account_type,two_factor_enabled,two_factor_secret_enc IS NOT NULL AS encrypted FROM users WHERE id=$1', [created.rows[0].id]);
  assert.deepEqual(account.rows[0], { account_type: 'admin', two_factor_enabled: true, encrypted: true });
  const audit = await admin.query(`SELECT count(*)::int AS n FROM audit_logs WHERE actor_role='bootstrap_operator'
    AND action='admin_role_grant' AND entity_id=$1 AND after_state->>'operator_db_role'=$2`, [created.rows[0].id, process.env.DOOGLE_TEST_PROVISION_ROLE]);
  assert.equal(audit.rows[0].n, 1);
  await assert.rejects(provisioner.query(`SELECT public.provision_initial_super_admin($1::public.citext,$2::bytea,$3::bigint,$4::text[])`, [
    'support@atlastechnologygroup.co.za', encryptTotpSecret(adminTotpSecret, String(env.MFA_ENCRYPTION_KEY)), step, adminRecoveryCodes.map(recoveryCodeHash),
  ]), (e: any) => e.code === 'P0001');
});

test('super_admin login requires non-replayed TOTP or single-use recovery code; reset email cannot bypass MFA', async () => {
  const email = superAdminEmail, secret = adminTotpSecret, recoveryCodes = adminRecoveryCodes;
  const adminId = (await admin.query('SELECT id FROM users WHERE email=$1', [email])).rows[0].id as string;

  const rootAdmin = client();
  assert.equal((await rootAdmin.call('POST', '/auth/login', { email, password: 'Str0ngPassw0rd' })).status, 401);
  const step = Math.floor(Date.now() / 30_000); const code = totpAt(secret, step);
  const wrongCode = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
  assert.equal((await rootAdmin.call('POST', '/auth/login', { email, password: 'Str0ngPassw0rd', totpCode: wrongCode })).status, 401);
  assert.equal((await rootAdmin.call('POST', '/auth/login', { email, password: 'Str0ngPassw0rd', totpCode: code })).status, 200);
  assert.equal((await rootAdmin.call('GET', '/admin/audit-log')).status, 200);
  const session = await admin.query('SELECT mfa_verified_at FROM user_sessions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1', [adminId]);
  assert.ok(session.rows[0].mfa_verified_at);
  assert.equal((await client().call('POST', '/auth/login', { email, password: 'Str0ngPassw0rd', totpCode: code })).status, 401, 'TOTP step must not be replayable');

  assert.equal((await anon.call('POST', '/auth/password-reset/request', { email })).status, 202);
  const resetCode = codeFor(email, 'email');
  assert.equal((await anon.call('POST', '/auth/password-reset/confirm', { email, code: resetCode, newPassword: 'N3wStrongPassw0rd' })).status, 200);
  assert.equal((await client().call('POST', '/auth/login', { email, password: 'N3wStrongPassw0rd' })).status, 401, 'email password recovery must not remove the second-factor requirement');

  const recovered = client();
  assert.equal((await recovered.call('POST', '/auth/login', { email, password: 'N3wStrongPassw0rd', recoveryCode: recoveryCodes[0] })).status, 200);
  assert.equal((await recovered.call('GET', '/admin/audit-log')).status, 200);
  assert.equal((await client().call('POST', '/auth/login', { email, password: 'N3wStrongPassw0rd', recoveryCode: recoveryCodes[0] })).status, 401, 'a recovery code is one-use');
  assert.equal((await mod.call('GET', '/admin/audit-log')).status, 403, 'ordinary moderator cannot access restricted admin audit');
  assert.equal((await rootAdmin.call('POST', `/admin/users/${adminId}/roles`, { role: 'super_admin' })).status, 404, 'there is no application role-grant route');

  const setup = await recovered.call('POST', '/auth/admin-mfa/setup', {});
  assert.equal(setup.status, 200);
  const nextStep = Math.floor(Date.now() / 30_000);
  const confirmation = await recovered.call('POST', '/auth/admin-mfa/confirm', { code: totpAt(setup.body.secret, nextStep) });
  assert.equal(confirmation.status, 200);
  assert.equal(confirmation.body.recoveryCodes.length, 10);
  assert.equal((await recovered.call('GET', '/admin/audit-log')).status, 401, 'MFA re-enrollment revokes the existing session');
});
