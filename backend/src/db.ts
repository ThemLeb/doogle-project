import pg from 'pg';
export type Ctx = { userId?: string; staff?: boolean; role?: string };
export const makePool = (url: string) => new pg.Pool({ connectionString: url, max: 10 });
async function run<T>(pool: pg.Pool, ctx: Ctx, system: boolean, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(
      `SELECT set_config('app.user_id',$1,true), set_config('app.is_staff',$2,true), set_config('app.is_system',$3,true), set_config('app.actor_role',$4,true)`,
      [ctx.userId ?? '', ctx.staff ? 'on' : 'off', system ? 'on' : 'off', ctx.role ?? ''],
    );
    if (system) {
      const identity = await c.query(`SELECT pg_catalog.pg_has_role(session_user, 'doogle_system', 'member') AS allowed, public.app_is_system() AS active`);
      if (identity.rows[0]?.allowed !== true || identity.rows[0]?.active !== true) throw new Error('SYSTEM_DATABASE_URL is not authenticated as a doogle_system member');
    }
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** User transactions always clear the system flag; callers cannot request system access through Ctx. */
export const tx = <T>(pool: pg.Pool, ctx: Ctx, fn: (c: pg.PoolClient) => Promise<T>) => run(pool, ctx, false, fn);
/** System transactions must use the separate pool backed by a doogle_system login. */
export const systemTx = <T>(systemPool: pg.Pool, ctx: Ctx, fn: (c: pg.PoolClient) => Promise<T>) => run(systemPool, ctx, true, fn);
