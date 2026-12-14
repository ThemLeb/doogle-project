import type { Express } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { tx } from './db.js';

export const ID_TYPES = ['sa_id_card', 'sa_id_book', 'passport', 'drivers_licence', 'refugee_or_asylum_document', 'other'] as const;
export const CONSENT_VERSION = '2026-12-draft';
const REVIEWERS = ['super_admin', 'verification_officer'];

/* eslint-disable @typescript-eslint/no-explicit-any */
export type IdentityHelpers = {
  pool: pg.Pool;
  auth: (req: any) => any;
  ctxOf: (u: any) => any;
  staff: (req: any, roles: string[]) => any;
  auditStaff: (...args: any[]) => Promise<unknown>;
  h: (fn: (req: any, res: any) => Promise<unknown>) => any;
  uuid: z.ZodTypeAny;
  HttpError: new (status: number, message: string) => Error;
  uploadsEnabled: boolean;
};

export function registerIdentityRoutes(app: Express, k: IdentityHelpers) {
  const { pool, auth, ctxOf, staff, auditStaff, h, uuid, HttpError, uploadsEnabled } = k;

  // ---- personal details ----
  app.get('/me/details', h(async (req: any, res: any) => {
    const u = auth(req);
    const r: any = await tx(pool, ctxOf(u), (c: any) => c.query(
      `SELECT p.full_name AS "fullName", p.preferred_name AS "preferredName", p.languages, p.bio, p.portfolio_url AS "portfolioUrl", p.portfolio_public AS "portfolioPublic", u.email, right(u.mobile, 3) AS "mobileEnd"
       FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id WHERE u.id=$1`, [u.id]));
    res.json(r.rows[0] ?? {});
  }));

  const detailsSchema = z.object({
    fullName: z.string().trim().min(2).max(100).optional(),
    preferredName: z.string().trim().max(50).optional(),
    languages: z.array(z.string().trim().min(2).max(30)).max(11).optional(),
    bio: z.string().max(1000).optional(),
    portfolioUrl: z.union([z.string().trim().max(500).url().refine((value) => new URL(value).protocol === 'https:'), z.literal('')]).optional(),
    portfolioPublic: z.boolean().optional(),
  });
  app.put('/me/details', h(async (req: any, res: any) => {
    const u = auth(req); const b = detailsSchema.parse(req.body);
    await tx(pool, ctxOf(u), (c: any) => c.query(
      `UPDATE user_profiles SET full_name = COALESCE($2, full_name),
         preferred_name = CASE WHEN $3::text IS NULL THEN preferred_name ELSE NULLIF($3::text, '') END,
         languages = COALESCE($4::text[], languages), bio = COALESCE($5, bio),
         portfolio_url = CASE WHEN $6::text IS NULL THEN portfolio_url ELSE NULLIF($6::text, '') END,
         portfolio_public = COALESCE($7, portfolio_public), updated_at = now()
       WHERE user_id=$1`,
      [u.id, b.fullName ?? null, b.preferredName ?? null, b.languages ?? null, b.bio ?? null, b.portfolioUrl ?? null, b.portfolioPublic ?? null]));
    res.json({ ok: true });
  }));

  // ---- identity verification (the user's side) ----
  app.get('/me/identity', h(async (req: any, res: any) => {
    const u = auth(req);
    const r: any = await tx(pool, { system: true }, (c: any) => c.query(
      `SELECT state, id_type AS "idType", CASE WHEN state = 'rejected' THEN note END AS note,
              created_at AS "submittedAt", reviewed_at AS "reviewedAt", expires_at AS "expiresAt"
       FROM verification_records WHERE user_id=$1 AND kind='identity' ORDER BY created_at DESC LIMIT 1`, [u.id]));
    res.json({ uploadsEnabled, idTypes: ID_TYPES, consentVersion: CONSENT_VERSION, record: r.rows[0] ?? null });
  }));

  app.post('/me/identity', h(async (req: any, res: any) => {
    const u = auth(req);
    const b = z.object({ idType: z.enum(ID_TYPES), consent: z.literal(true) }).parse(req.body);
    await tx(pool, { system: true }, async (c: any) => {
      const open = await c.query(
        `SELECT 1 FROM verification_records WHERE user_id=$1 AND kind='identity'
           AND (state='pending' OR (state='approved' AND (expires_at IS NULL OR expires_at > now()))) LIMIT 1`, [u.id]);
      if (open.rowCount) throw new HttpError(409, 'You already have a pending or approved identity check');
      await c.query(
        `INSERT INTO verification_records(user_id, kind, state, provider, id_type, consent_version, consent_at, note)
         VALUES ($1, 'identity', 'pending', 'manual', $2, $3, now(), $4)`,
        [u.id, b.idType, CONSENT_VERSION, uploadsEnabled ? null : 'Test site: no document was stored']);
    });
    res.status(201).json({ ok: true, state: 'pending' });
  }));

  // ---- identity verification (staff side) ----
  app.get('/admin/identity-queue', h(async (req: any, res: any) => {
    const u = staff(req, REVIEWERS);
    const r: any = await tx(pool, ctxOf(u), (c: any) => c.query(
      `SELECT v.id, v.user_id AS "userId", p.full_name AS "fullName", v.id_type AS "idType", v.created_at AS "submittedAt", (v.document_id IS NOT NULL) AS "hasDocument"
       FROM verification_records v LEFT JOIN user_profiles p ON p.user_id = v.user_id
       WHERE v.kind='identity' AND v.state='pending' ORDER BY v.created_at LIMIT 100`));
    await auditStaff(u, req, 'view_identity_queue', 'verification_records', undefined, { returned: r.rowCount });
    res.json({ results: r.rows });
  }));

  app.post('/admin/identity/:id/decision', h(async (req: any, res: any) => {
    const u = staff(req, REVIEWERS); const id = uuid.parse(req.params.id);
    const b = z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(500).optional() })
      .refine((v) => v.decision === 'approved' || (v.note && v.note.length >= 3), { message: 'A reason is required when rejecting' }).parse(req.body);
    await tx(pool, ctxOf(u), async (c: any) => {
      const own = await c.query(`SELECT user_id, document_id FROM verification_records WHERE id=$1 AND kind='identity'`, [id]);
      if (!own.rows[0]) throw new HttpError(404, 'Verification not found');
      if (own.rows[0].user_id === u.id) throw new HttpError(403, 'You cannot review your own identity check');
      if (b.decision === 'approved' && !own.rows[0].document_id) throw new HttpError(422, 'Identity evidence is not available for review');
      const r: any = await c.query(
        `UPDATE verification_records SET state = $2::verification_state, note = COALESCE($3, note), reviewed_by = $4, reviewed_at = now(),
           expires_at = CASE WHEN $5::boolean THEN now() + interval '2 years' ELSE NULL END
         WHERE id=$1 AND kind='identity' AND state='pending' RETURNING id`,
        [id, b.decision, b.note ?? null, u.id, b.decision === 'approved']);
      if (!r.rows[0]) throw new HttpError(409, 'This check has already been reviewed');
    });
    await auditStaff(u, req, 'identity_' + b.decision, 'verification_records', id, { note: b.note ?? null });
    res.json({ ok: true });
  }));
}
