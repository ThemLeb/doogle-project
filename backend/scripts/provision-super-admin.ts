import pg from 'pg';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { encryptTotpSecret, newRecoveryCodes, newTotpSecret, recoveryCodeHash, verifyTotp } from '../src/mfa.js';

const email = process.env.PROVISION_ADMIN_EMAIL?.trim().toLowerCase();
const databaseUrl = process.env.ADMIN_PROVISIONING_DATABASE_URL;
const key = process.env.MFA_ENCRYPTION_KEY;
if (email !== 'lebesethemba@yahoo.com') throw new Error('Set PROVISION_ADMIN_EMAIL to Themba’s personal address lebesethemba@yahoo.com. The shared support mailbox is not an admin identity.');
if (!databaseUrl) throw new Error('Set ADMIN_PROVISIONING_DATABASE_URL to the restricted provisioning login; never use the application or system connection string.');
if (!key || !/^[a-f0-9]{64}$/i.test(key)) throw new Error('Set MFA_ENCRYPTION_KEY to a private 32-byte hex key from the secret manager.');

const db = new pg.Client({ connectionString: databaseUrl });
const rl = createInterface({ input: stdin, output: stdout });
try {
  await db.connect();
  const access = await db.query(`SELECT pg_catalog.pg_has_role(session_user,'doogle_admin_provisioner','member') AS allowed,
    pg_catalog.pg_has_role(session_user,'doogle_app','member') AS app_role`);
  if (access.rows[0]?.allowed !== true || access.rows[0]?.app_role === true) {
    throw new Error('Provisioning connection must have doogle_admin_provisioner only, not doogle_app.');
  }
  const secret = newTotpSecret();
  const label = encodeURIComponent(`Doogle:${email}`);
  stdout.write('\nAdd this account to an authenticator app before continuing. Keep the secret private.\n');
  stdout.write(`Account: ${email}\nSecret: ${secret}\nURI: otpauth://totp/${label}?secret=${secret}&issuer=Doogle&algorithm=SHA1&digits=6&period=30\n\n`);
  const code = (await rl.question('Enter the current six-digit code from the authenticator: ')).trim();
  const step = verifyTotp(secret, code);
  if (step === null) throw new Error('Authenticator code was not accepted; no role was granted. Start over with a new secret.');

  const recoveryCodes = newRecoveryCodes();
  const result = await db.query(`SELECT public.provision_initial_super_admin($1,$2,$3,$4) AS user_id`, [
    email, encryptTotpSecret(secret, key), step, recoveryCodes.map(recoveryCodeHash),
  ]);
  stdout.write(`\nProvisioned the verified account ${email} as super_admin (user ${result.rows[0].user_id}).\n`);
  stdout.write('Save these ten one-time recovery codes in a secure offline password manager. They will not be shown again:\n');
  stdout.write(`${recoveryCodes.join('\n')}\n`);
} finally {
  rl.close();
  await db.end();
}
