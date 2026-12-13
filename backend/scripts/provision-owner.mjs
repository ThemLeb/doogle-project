import pg from 'pg';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

const { Pool } = pg;
const databaseUrl = process.env.DATABASE_ADMIN_URL;
const encryptionKey = process.env.MFA_ENCRYPTION_KEY;
if (!databaseUrl) throw new Error('DATABASE_ADMIN_URL is required; do not use the public application database role.');
if (!/^[0-9a-fA-F]{64}$/.test(encryptionKey ?? '')) throw new Error('MFA_ENCRYPTION_KEY must be configured privately as 32 bytes of hex before owner provisioning.');
if (process.env.DOOGLE_OWNER_IDENTITY_VERIFIED !== 'true') throw new Error('Set DOOGLE_OWNER_IDENTITY_VERIFIED=true only after completing the documented out-of-band identity verification.');

const rl = createInterface({ input: stdin, output: stdout });
try {
  const email = (await rl.question('Verified owner account email: ')).trim().toLowerCase();
  const legalName = (await rl.question('Verified profile full name: ')).trim();
  const caseReference = (await rl.question('Non-personal identity review case reference: ')).trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('A valid account email is required.');
  if (legalName !== 'Themba Lebese') throw new Error('The profile name does not match the designated owner.');
  if (!/^[A-Z0-9][A-Z0-9._-]{5,63}$/i.test(caseReference)) throw new Error('Use an opaque review reference, not identity-document details or other personal information.');

  const pool = new Pool({ connectionString: databaseUrl, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined, max: 1 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('doogle-owner-provisioning'))");
    await client.query('LOCK TABLE owner_provisioning_guard IN EXCLUSIVE MODE');
    const already = await client.query('SELECT 1 FROM owner_provisioning_guard WHERE singleton=true');
    if (already.rowCount) throw new Error('Owner provisioning has already been consumed. Use the audited recovery procedure; do not rerun this command.');
    const existing = await client.query("SELECT count(*)::int AS count FROM user_roles WHERE role='super_admin'::admin_role");
    if (existing.rows[0].count !== 0) throw new Error('A superuser role already exists. Stop and investigate; this command will not replace it.');

    const result = await client.query(
      "SELECT u.id,p.full_name FROM users u JOIN user_profiles p ON p.user_id=u.id WHERE u.email=$1 AND u.status='active' AND u.deleted_at IS NULL AND u.email_verified_at IS NOT NULL AND u.mobile_verified_at IS NOT NULL FOR UPDATE OF u",
      [email],
    );
    if (!result.rowCount || result.rows[0].full_name !== legalName) throw new Error('No active account matches the verified owner details and both verified contact channels.');
    const ownerId = result.rows[0].id;
    await client.query("INSERT INTO user_roles(user_id,role,granted_by) VALUES ($1,'super_admin'::admin_role,NULL)", [ownerId]);
    await client.query('INSERT INTO owner_provisioning_guard(singleton,owner_user_id,identity_case_reference) VALUES (true,$1,$2)', [ownerId, caseReference]);
    await client.query(
      "INSERT INTO audit_logs(actor_id,actor_role,action,entity_type,entity_id,after_state) VALUES (NULL,'owner_provisioning','super_admin_provisioned','user',$1,jsonb_build_object('verificationCaseSha256',$2))",
      [ownerId, createHash('sha256').update(caseReference).digest('hex')],
    );
    await client.query('COMMIT');
    console.log('Owner role granted once. The owner must complete password-verified TOTP enrollment at sign-in before staff access is available.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
} finally {
  rl.close();
}
