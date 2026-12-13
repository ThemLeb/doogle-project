import pg from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.NODE_ENV === 'production') {
  throw new Error('The staging bootstrap is restricted to non-production environments.');
}

const adminUrl = process.env.DATABASE_ADMIN_URL;
const apiPassword = process.env.DOOGLE_API_DB_PASSWORD;
if (!adminUrl || !apiPassword || apiPassword.length < 32) {
  throw new Error('Set DATABASE_ADMIN_URL and a 32+ character DOOGLE_API_DB_PASSWORD in the staging environment.');
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(scriptDir, '..', '..');
const migrationDir = join(projectRoot, 'database', 'migrations');
const seedDir = join(projectRoot, 'database', 'seeds');
const client = new pg.Client({ connectionString: adminUrl });

try {
  await client.connect();
  await client.query("SELECT pg_advisory_lock(hashtext('doogle-staging-migrations'))");
  await client.query(`CREATE TABLE IF NOT EXISTS public.doogle_schema_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);

  const files = [
    ...(await readdir(migrationDir)).filter((name) => name.endsWith('.sql')).map((name) => join(migrationDir, name)),
    ...(await readdir(seedDir)).filter((name) => name.endsWith('.sql')).map((name) => join(seedDir, name)),
  ].sort((a, b) => a.localeCompare(b));

  for (const file of files) {
    const filename = file.slice(projectRoot.length + 1).replaceAll('\\', '/');
    const applied = await client.query('SELECT 1 FROM public.doogle_schema_migrations WHERE filename = $1', [filename]);
    if (applied.rowCount) continue;

    const sql = (await readFile(file, 'utf8')).replace(/^\s*\\set[^\n]*\n/gm, '');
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
  await client.query("SELECT pg_advisory_unlock(hashtext('doogle-staging-migrations'))");
} finally {
  await client.end();
}

const apiUrl = new URL(adminUrl);
apiUrl.username = 'doogle_api';
apiUrl.password = apiPassword;
process.env.DATABASE_URL = apiUrl.toString();
delete process.env.DATABASE_ADMIN_URL;
delete process.env.DOOGLE_API_DB_PASSWORD;
console.log('Staging schema is ready; starting the API with the restricted doogle_api role.');
await import('../dist/server.js');

