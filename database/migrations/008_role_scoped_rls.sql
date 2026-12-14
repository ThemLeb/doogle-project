\set ON_ERROR_STOP on
BEGIN;

-- Role-scoped PostgreSQL row-level security for Doogle.
-- Run as the schema owner after 004_security.sql. The API must not connect as
-- the schema/table owner. app.is_system is only honored when SESSION_USER is a
-- member of doogle_system; the custom setting alone never grants system access.

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'doogle_system') THEN
    CREATE ROLE doogle_system NOLOGIN;
  END IF;
END $$;
ALTER ROLE doogle_system NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOLOGIN;
GRANT doogle_app TO doogle_system;

CREATE OR REPLACE FUNCTION public.app_is_system()
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT COALESCE(current_setting('app.is_system', true), 'off') = 'on'
     AND COALESCE(pg_catalog.pg_has_role(session_user, 'doogle_system', 'member'), false)
$$;
CREATE OR REPLACE FUNCTION public.app_is_staff()
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT public.has_admin_role(public.app_user_id(), enum_range(NULL::public.admin_role))
$$;

CREATE OR REPLACE FUNCTION public.app_has_any_role(required_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = public.app_user_id()
      AND ur.role::text = ANY(required_roles)
  );
$$;
REVOKE ALL ON FUNCTION public.app_has_any_role(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_has_any_role(text[]) TO doogle_app;

-- The application may read role assignments for session construction, but it
-- must never grant or revoke them through its general-purpose DB login.
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_roles_system_select ON public.user_roles;
CREATE POLICY user_roles_system_select ON public.user_roles
  FOR SELECT USING (public.app_is_system());
GRANT SELECT ON public.user_roles TO doogle_app;
REVOKE INSERT, UPDATE, DELETE ON public.user_roles FROM doogle_app;

-- Account creation, authentication counters, and MFA metadata are only changed
-- through the separately authenticated system connection. Staff status changes
-- are performed by staff-authorized backend code using that same connection.
REVOKE INSERT, UPDATE ON public.users FROM doogle_app;
GRANT INSERT ON public.users TO doogle_system;
GRANT UPDATE (email_verified_at, mobile_verified_at, status, failed_login_count,
  locked_until, last_login_at, password_hash)
  ON public.users TO doogle_system;

-- Users: support/security/verification staff can see the limited user list used
-- by the existing admin endpoint. Only security admins and super admins may
-- change account status. Ordinary users only see/edit their own row.
DROP POLICY IF EXISTS users_rw ON public.users;
DROP POLICY IF EXISTS users_select_scoped ON public.users;
DROP POLICY IF EXISTS users_insert_scoped ON public.users;
DROP POLICY IF EXISTS users_update_scoped ON public.users;
CREATE POLICY users_select_scoped ON public.users FOR SELECT USING (
  id = public.app_user_id() OR public.app_is_system() OR
  public.app_has_any_role(ARRAY['super_admin','security_admin','support_agent','verification_officer'])
);
CREATE POLICY users_insert_scoped ON public.users FOR INSERT WITH CHECK (
  id = public.app_user_id() OR public.app_is_system()
);
CREATE POLICY users_update_scoped ON public.users FOR UPDATE
  USING (id = public.app_user_id() OR public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','security_admin']))
  WITH CHECK (id = public.app_user_id() OR public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','security_admin']));

-- Profiles: staff list access is read-only; self-service edits remain available.
DROP POLICY IF EXISTS profiles_rw ON public.user_profiles;
DROP POLICY IF EXISTS profiles_select_scoped ON public.user_profiles;
DROP POLICY IF EXISTS profiles_insert_scoped ON public.user_profiles;
DROP POLICY IF EXISTS profiles_update_scoped ON public.user_profiles;
CREATE POLICY profiles_select_scoped ON public.user_profiles FOR SELECT USING (
  user_id = public.app_user_id() OR public.app_is_system() OR
  public.app_has_any_role(ARRAY['super_admin','security_admin','support_agent','verification_officer'])
);
CREATE POLICY profiles_insert_scoped ON public.user_profiles FOR INSERT WITH CHECK (
  user_id = public.app_user_id() OR public.app_is_system()
);
CREATE POLICY profiles_update_scoped ON public.user_profiles FOR UPDATE
  USING (user_id = public.app_user_id() OR public.app_is_system())
  WITH CHECK (user_id = public.app_user_id() OR public.app_is_system());

-- Identity documents and verification records are restricted to verification
-- officers and super admins. Support agents and content moderators do not get
-- database-level access to uploaded identity documents.
DROP POLICY IF EXISTS documents_rw ON public.documents;
CREATE POLICY documents_rw ON public.documents FOR ALL
  USING (owner_id = public.app_user_id() OR public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','verification_officer']))
  WITH CHECK (owner_id = public.app_user_id() OR public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','verification_officer']));
DROP POLICY IF EXISTS verif_sel ON public.verification_records;
DROP POLICY IF EXISTS verif_ins ON public.verification_records;
DROP POLICY IF EXISTS verif_upd ON public.verification_records;
CREATE POLICY verif_sel ON public.verification_records FOR SELECT USING (
  user_id = public.app_user_id() OR public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','verification_officer'])
);
CREATE POLICY verif_ins ON public.verification_records FOR INSERT WITH CHECK (
  (user_id = public.app_user_id() AND state = 'pending') OR public.app_is_system()
);
CREATE POLICY verif_upd ON public.verification_records FOR UPDATE
  USING (public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','verification_officer']))
  WITH CHECK (public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','verification_officer']));

-- Consent is visible to the user and system jobs. Only security/super admins
-- may inspect other users' consent records; writes remain append-only.
DROP POLICY IF EXISTS consent_sel ON public.consent_records;
CREATE POLICY consent_sel ON public.consent_records FOR SELECT USING (
  user_id = public.app_user_id() OR public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','security_admin'])
);

-- Moderation roles can access listings, but staff privileges do not implicitly
-- grant access to every applicant record.
DROP POLICY IF EXISTS jobs_sel ON public.job_listings;
DROP POLICY IF EXISTS jobs_ins ON public.job_listings;
DROP POLICY IF EXISTS jobs_upd ON public.job_listings;
CREATE POLICY jobs_sel ON public.job_listings FOR SELECT USING (
  (status IN ('published','applications_open') AND deleted_at IS NULL) OR poster_id = public.app_user_id() OR public.app_is_system() OR
  public.app_has_any_role(ARRAY['super_admin','content_moderator'])
);
CREATE POLICY jobs_ins ON public.job_listings FOR INSERT WITH CHECK (
  poster_id = public.app_user_id() OR public.app_is_system()
);
CREATE POLICY jobs_upd ON public.job_listings FOR UPDATE
  USING (poster_id = public.app_user_id() OR public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','content_moderator']))
  WITH CHECK (poster_id = public.app_user_id() OR public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','content_moderator']));

-- Applications remain private to the seeker, the job's poster, and system
-- workflows. Staff do not receive blanket access to applicant data.
DROP POLICY IF EXISTS apps_sel ON public.job_applications;
DROP POLICY IF EXISTS apps_ins ON public.job_applications;
DROP POLICY IF EXISTS apps_upd ON public.job_applications;
CREATE POLICY apps_sel ON public.job_applications FOR SELECT USING (
  seeker_id = public.app_user_id() OR public.app_is_system() OR
  EXISTS (SELECT 1 FROM public.job_listings j WHERE j.id = job_id AND j.poster_id = public.app_user_id())
);
CREATE POLICY apps_ins ON public.job_applications FOR INSERT WITH CHECK (
  seeker_id = public.app_user_id() OR public.app_is_system()
);
CREATE POLICY apps_upd ON public.job_applications FOR UPDATE
  USING (seeker_id = public.app_user_id() OR public.app_is_system() OR
    EXISTS (SELECT 1 FROM public.job_listings j WHERE j.id = job_id AND j.poster_id = public.app_user_id()))
  WITH CHECK (seeker_id = public.app_user_id() OR public.app_is_system() OR
    EXISTS (SELECT 1 FROM public.job_listings j WHERE j.id = job_id AND j.poster_id = public.app_user_id()));

-- Published reviews are public; unpublished reviews stay with their parties.
-- Only super admins/content moderators can change review records.
DROP POLICY IF EXISTS rev_sel ON public.reviews;
DROP POLICY IF EXISTS rev_upd ON public.reviews;
CREATE POLICY rev_sel ON public.reviews FOR SELECT USING (
  status = 'published' OR reviewer_id = public.app_user_id() OR reviewee_id = public.app_user_id() OR public.app_is_system()
);
CREATE POLICY rev_upd ON public.reviews FOR UPDATE
  USING (public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','content_moderator']))
  WITH CHECK (public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','content_moderator']));

-- Matching details are private to the seeker and system matching jobs.
DROP POLICY IF EXISTS mr_sel ON public.matching_records;
CREATE POLICY mr_sel ON public.matching_records FOR SELECT USING (
  seeker_id = public.app_user_id() OR public.app_is_system()
);

-- Staff access follows the existing report/support route role lists.
DROP POLICY IF EXISTS rep_sel ON public.reports;
DROP POLICY IF EXISTS rep_ins ON public.reports;
DROP POLICY IF EXISTS rep_upd ON public.reports;
CREATE POLICY rep_sel ON public.reports FOR SELECT USING (
  reporter_id = public.app_user_id() OR public.app_is_system() OR
  public.app_has_any_role(ARRAY['super_admin','content_moderator','support_agent','security_admin'])
);
CREATE POLICY rep_ins ON public.reports FOR INSERT WITH CHECK (
  reporter_id = public.app_user_id() OR public.app_is_system()
);
CREATE POLICY rep_upd ON public.reports FOR UPDATE
  USING (public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','content_moderator','support_agent','security_admin']))
  WITH CHECK (public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','content_moderator','support_agent','security_admin']));

DROP POLICY IF EXISTS tix_sel ON public.support_tickets;
DROP POLICY IF EXISTS tix_ins ON public.support_tickets;
DROP POLICY IF EXISTS tix_upd ON public.support_tickets;
CREATE POLICY tix_sel ON public.support_tickets FOR SELECT USING (
  user_id = public.app_user_id() OR public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','support_agent'])
);
CREATE POLICY tix_ins ON public.support_tickets FOR INSERT WITH CHECK (
  user_id = public.app_user_id() OR public.app_is_system()
);
CREATE POLICY tix_upd ON public.support_tickets FOR UPDATE
  USING (public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','support_agent']))
  WITH CHECK (public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','support_agent']));

-- Data requests are handled by support or super-admin staff; messages and
-- conversation RLS stay participant-only under their existing policies.
DROP POLICY IF EXISTS dr_sel ON public.data_requests;
DROP POLICY IF EXISTS dr_ins ON public.data_requests;
DROP POLICY IF EXISTS dr_upd ON public.data_requests;
CREATE POLICY dr_sel ON public.data_requests FOR SELECT USING (
  user_id = public.app_user_id() OR public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','support_agent'])
);
CREATE POLICY dr_ins ON public.data_requests FOR INSERT WITH CHECK (
  user_id = public.app_user_id() OR public.app_is_system()
);
CREATE POLICY dr_upd ON public.data_requests FOR UPDATE
  USING (public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','support_agent']))
  WITH CHECK (public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','support_agent']));

-- Restrict audit log reads to the roles already allowed by GET /admin/audit-log;
-- log creation remains system-context-only and existing append-only grants stay.
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_log_select_scoped ON public.audit_logs;
DROP POLICY IF EXISTS audit_log_insert_system ON public.audit_logs;
CREATE POLICY audit_log_select_scoped ON public.audit_logs FOR SELECT USING (
  public.app_is_system() OR public.app_has_any_role(ARRAY['super_admin','security_admin'])
);
CREATE POLICY audit_log_insert_system ON public.audit_logs FOR INSERT WITH CHECK (public.app_is_system());

-- Authentication/session secrets are only touched by authentication system
-- transactions, never by ordinary user or staff queries.
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.otp_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_sessions_system_only ON public.user_sessions;
DROP POLICY IF EXISTS otp_codes_system_only ON public.otp_codes;
DROP POLICY IF EXISTS login_events_system_only ON public.login_events;
CREATE POLICY user_sessions_system_only ON public.user_sessions FOR ALL
  USING (public.app_is_system()) WITH CHECK (public.app_is_system());
CREATE POLICY otp_codes_system_only ON public.otp_codes FOR ALL
  USING (public.app_is_system()) WITH CHECK (public.app_is_system());
CREATE POLICY login_events_system_only ON public.login_events FOR ALL
  USING (public.app_is_system()) WITH CHECK (public.app_is_system());

COMMIT;
