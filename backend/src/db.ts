import pg from 'pg';
export type Ctx = { userId?: string; staff?: boolean; system?: boolean; role?: string };
export const makePool = (url: string) => new pg.Pool({ connectionString: url, max: 10 });
/** Runs fn in a transaction with the row-level-security session settings the database expects. */
export async function tx<T>(pool: pg.Pool, ctx: Ctx, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(
      `SELECT set_config('app.user_id',$1,true), set_config('app.is_staff',$2,true), set_config('app.is_system',$3,true), set_config('app.actor_role',$4,true)`,
      [ctx.userId ?? '', ctx.staff ? 'on' : 'off', ctx.system ? 'on' : 'off', ctx.role ?? ''],
    );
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
