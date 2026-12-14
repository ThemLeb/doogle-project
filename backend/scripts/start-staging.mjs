import pg from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.NODE_ENV === 'production') {
  throw new Error('The staging bootstrap is restricted to non-production environments.');
}

const adminUrl = process.env.DATABASE_ADMIN_URL;
const apiPassword = process.env.DOOGLE_API_DB_PASSWORD;
const systemPassword = process.env.DOOGLE_SYSTEM_DB_PASSWORD;
if (!adminUrl || !apiPassword || apiPassword.length < 32 || !systemPassword || systemPassword.length < 32) {
  throw new Error('Set DATABASE_ADMIN_URL and separate 32+ character API and system database passwords in the staging secret store.');
}
const applyMigrations = process.env.APPLY_STAGING_MIGRATIONS === 'true';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(scriptDir, '..', '..');
const migrationDir = join(projectRoot, 'database', 'migrations');
const seedDir = join(projectRoot, 'database', 'seeds');
const client = new pg.Client({ connectionString: adminUrl });

try {
  await client.connect();
  const files = [
    ...(await readdir(migrationDir)).filter((name) => name.endsWith('.sql')).map((name) => join(migrationDir, name)),
    ...(await readdir(seedDir)).filter((name) => name.endsWith('.sql')).map((name) => join(seedDir, name)),
  ].sort((a, b) => a.localeCompare(b));

  const registry = await client.query("SELECT to_regclass('public.doogle_schema_migrations') IS NOT NULL AS exists");
  let registryExists = registry.rows[0].exists;
  if (!registryExists && !applyMigrations) throw new Error('Staging schema is not initialized. Stop here and review the exact pending migration set before an operator authorizes it.');
  let applied = new Set(registryExists ? (await client.query('SELECT filename FROM public.doogle_schema_migrations')).rows.map((r) => r.filename) : []);
  let pending = files.filter((file) => !applied.has(file.slice(projectRoot.length + 1).replaceAll('\\', '/')));
  if (pending.length && !applyMigrations) {
    throw new Error(`Staging migrations are not auto-applied. Explicit operator approval is required for: ${pending.map((f) => f.slice(projectRoot.length + 1).replaceAll('\\', '/')).join(', ')}`);
  }

  if (pending.length) {
    await client.query("SELECT pg_advisory_lock(hashtext('doogle-staging-migrations'))");
    try {
      registryExists = (await client.query("SELECT to_regclass('public.doogle_schema_migrations') IS NOT NULL AS exists")).rows[0].exists;
      if (!registryExists) await client.query(`CREATE TABLE public.doogle_schema_migrations (
        filename text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
      applied = new Set((await client.query('SELECT filename FROM public.doogle_schema_migrations')).rows.map((r) => r.filename));
      pending = files.filter((file) => !applied.has(file.slice(projectRoot.length + 1).replaceAll('\\', '/')));
      for (const file of pending) {
        const filename = file.slice(projectRoot.length + 1).replaceAll('\\', '/');
        const sql = (await readFile(file, 'utf8')).replace(/^\s*\\set[^\n]*\n/gm, '').replace(/^(?:BEGIN|COMMIT)\s*;\s*$/gim, '');
        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query('INSERT INTO public.doogle_schema_migrations (filename) VALUES ($1)', [filename]);
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext('doogle-staging-migrations'))");
    }
  }

  const existingRole = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'doogle_api'");
  const quotedPassword = await client.query('SELECT quote_literal($1) AS value', [apiPassword]);
  // Render's admin user is not a superuser, so it may not name SUPERUSER-level attributes
  // (even NO* ones). New roles default to all of them off; we verify that below instead.
  const passwordLiteral = quotedPassword.rows[0].value;
  if (existingRole.rowCount) {
    await client.query(`ALTER ROLE doogle_api LOGIN PASSWORD ${passwordLiteral}`);
  } else {
    await client.query(`CREATE ROLE doogle_api LOGIN PASSWORD ${passwordLiteral}`);
  }
  const roleCheck = await client.query(
    "SELECT rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = 'doogle_api'",
  );
  const roleFlags = roleCheck.rows[0];
  if (!roleFlags || roleFlags.rolsuper || roleFlags.rolcreatedb || roleFlags.rolcreaterole || roleFlags.rolbypassrls) {
    throw new Error('doogle_api must not have superuser, createdb, createrole or bypassrls privileges');
  }
  await client.query('GRANT doogle_app TO doogle_api');
  const systemRole = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'doogle_system_api'");
  const systemPasswordLiteral = (await client.query('SELECT quote_literal($1) AS value', [systemPassword])).rows[0].value;
  if (systemRole.rowCount) await client.query(`ALTER ROLE doogle_system_api LOGIN PASSWORD ${systemPasswordLiteral}`);
  else await client.query(`CREATE ROLE doogle_system_api LOGIN PASSWORD ${systemPasswordLiteral} IN ROLE doogle_system`);
  await client.query('GRANT doogle_system TO doogle_system_api');
  const systemFlags = (await client.query("SELECT rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname='doogle_system_api'")).rows[0];
  const membership = (await client.query("SELECT pg_has_role('doogle_api','doogle_system','member') AS api_is_system")).rows[0];
  if (!systemFlags || systemFlags.rolsuper || systemFlags.rolcreatedb || systemFlags.rolcreaterole || systemFlags.rolbypassrls || membership.api_is_system) {
    throw new Error('Database identity roles must be non-superuser/non-owner/non-BYPASSRLS; doogle_api must not be a doogle_system member.');
  }
  await client.query("SELECT pg_advisory_unlock(hashtext('doogle-staging-migrations'))");
} finally {
  await client.end();
}

const apiUrl = new URL(adminUrl);
apiUrl.username = 'doogle_api';
apiUrl.password = apiPassword;
process.env.DATABASE_URL = apiUrl.toString();
const systemUrl = new URL(adminUrl);
systemUrl.username = 'doogle_system_api';
systemUrl.password = systemPassword;
process.env.SYSTEM_DATABASE_URL = systemUrl.toString();
delete process.env.DATABASE_ADMIN_URL;
delete process.env.DOOGLE_API_DB_PASSWORD;
delete process.env.DOOGLE_SYSTEM_DB_PASSWORD;
delete process.env.APPLY_STAGING_MIGRATIONS;
console.log('Staging schema is ready; starting the API with the restricted doogle_api role.');
await import('../dist/server.js');

