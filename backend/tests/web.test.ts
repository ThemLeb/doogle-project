// Needs no database: static files and security headers never touch PostgreSQL (the pool only connects when a query runs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { makePool } from '../src/db.js';
import { MemoryNotifier, allowAllCaptcha } from '../src/providers.js';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web');
const base = { DATABASE_URL: 'postgres://nobody:nothing@127.0.0.1:1/none', SYSTEM_DATABASE_URL: 'postgres://nobody:nothing@127.0.0.1:1/none', MFA_ENCRYPTION_KEY: 'ab'.repeat(32), OTP_SECRET: 'x'.repeat(40), AUTH_RATE_MAX: '1000' };
const pool = makePool(base.DATABASE_URL);
const systemPool = makePool(base.SYSTEM_DATABASE_URL);
let dev: Server, prod: Server, devUrl = '', prodUrl = '';
const start = (env: Record<string, string>) => new Promise<Server>((ok) => { const s = createApp({ pool, systemPool, config: loadConfig({ ...base, ...env } as NodeJS.ProcessEnv), notifier: new MemoryNotifier(), captcha: allowAllCaptcha }).listen(0, () => ok(s)); });

before(async () => {
  dev = await start({ NODE_ENV: 'development' }); devUrl = `http://127.0.0.1:${(dev.address() as AddressInfo).port}`;
  prod = await start({ NODE_ENV: 'production', TURNSTILE_SECRET: 'test-secret' }); prodUrl = `http://127.0.0.1:${(prod.address() as AddressInfo).port}`;
});
after(async () => { dev.close(); prod.close(); await pool.end(); await systemPool.end(); });

test('the four pages and their assets are served by the API server', async () => {
  for (const [p, type] of [['/register.html', 'text/html'], ['/login.html', 'text/html'], ['/find.html', 'text/html'], ['/job.html', 'text/html'], ['/css/doogle.css', 'text/css'], ['/js/doogle.js', 'javascript'], ['/js/find.js', 'javascript']] as const) {
    const r = await fetch(devUrl + p);
    assert.equal(r.status, 200, p);
    assert.ok((r.headers.get('content-type') ?? '').includes(type), `${p} content-type`);
  }
  assert.equal((await fetch(devUrl + '/health')).status, 200);
});

test('API routes still win over static files and unknown paths are JSON 404s', async () => {
  const r = await fetch(devUrl + '/nope');
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: 'Not found' });
});

test('static serving cannot reach files outside the web folder', async () => {
  for (const p of ['/%2e%2e/backend/.env.example', '/..%2fbackend%2fpackage.json', '/%2e%2e/%2e%2e/etc/passwd']) assert.notEqual((await fetch(devUrl + p)).status, 200, p);
});

test('CSP: scripts only from this origin; upgrade-insecure-requests only in production', async () => {
  const d = (await fetch(devUrl + '/find.html')).headers.get('content-security-policy') ?? '';
  const p = (await fetch(prodUrl + '/find.html')).headers.get('content-security-policy') ?? '';
  assert.match(d, /script-src 'self'/); assert.match(d, /script-src-attr 'none'/);
  assert.doesNotMatch(d, /upgrade-insecure-requests/, 'dev servers on plain http must not upgrade sub-resources to https');
  assert.match(p, /upgrade-insecure-requests/);
  assert.match(p, /script-src 'self'/);
});

test('no page uses inline scripts, inline event handlers or javascript: URLs (the CSP would block them)', () => {
  const pages = readdirSync(WEB).filter((f) => f.endsWith('.html'));
  assert.ok(pages.length >= 5);
  for (const f of pages) {
    const html = readFileSync(path.join(WEB, f), 'utf8');
    for (const m of html.matchAll(/<script\b([^>]*)>/gi)) assert.match(m[1], /\bsrc="/, `${f}: <script> without src`);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${f}: inline event handler`);
    assert.doesNotMatch(html, /javascript:/i, `${f}: javascript: URL`);
    for (const m of html.matchAll(/(?:src|href)="((?:css|js)\/[^"]+)"/g)) assert.ok(existsSync(path.join(WEB, m[1])), `${f}: missing ${m[1]}`);
  }
});
