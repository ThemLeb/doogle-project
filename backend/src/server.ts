import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { makePool } from './db.js';
import { BulkSmsSender } from './bulksms.js';
import { ConsoleNotifier, allowAllCaptcha, turnstile, type Notifier } from './providers.js';
const config = loadConfig();
const pool = makePool(config.DATABASE_URL);
const systemPool = makePool(config.SYSTEM_DATABASE_URL);
const dev = new ConsoleNotifier();
const sms = config.BULKSMS_TOKEN_ID && config.BULKSMS_TOKEN_SECRET ? new BulkSmsSender(config.BULKSMS_TOKEN_ID, config.BULKSMS_TOKEN_SECRET) : undefined;
// SMS goes through BulkSMS when its token is set. Email is not connected yet (console only), so production still refuses to start.
const notifier: Notifier = { sendEmail: (to, subject, text) => dev.sendEmail(to, subject, text), sendSms: (to, text) => (sms ? sms.sendSms(to, text) : dev.sendSms(to, text)) };
if (config.NODE_ENV === 'production') throw new Error('Connect a real email provider (Amazon SES) before running in production');
createApp({ pool, systemPool, config, notifier, captcha: config.TURNSTILE_SECRET ? turnstile(config.TURNSTILE_SECRET) : allowAllCaptcha })
  .listen(config.PORT, () => console.log(`Doogle API listening on ${config.PORT}${sms ? ' (BulkSMS enabled)' : ' (SMS in dev console mode)'}`));
