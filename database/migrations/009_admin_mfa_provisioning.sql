\set ON_ERROR_STOP on
BEGIN;

-- TOTP is mandatory for every super_admin session. Secret ciphertext uses
-- AES-256-GCM with a key held only by the API/operator secret store.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS two_factor_pending_secret_enc bytea,
  ADD COLUMN IF NOT EXISTS two_factor_last_step bigint;
ALTER TABLE public.user_sessions
  ADD COLUMN IF NOT EXISTS mfa_verified_at timestamptz;
GRANT UPDATE (two_factor_pending_secret_enc, two_factor_enabled,
  two_factor_secret_enc, two_factor_last_step) ON public.users TO doogle_system;

CREATE TABLE IF NOT EXISTS public.user_mfa_recovery_codes (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz,
  PRIMARY KEY (user_id, code_hash)
);
ALTER TABLE public.user_mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mfa_recovery_system_only ON public.user_mfa_recovery_codes;
CREATE POLICY mfa_recovery_system_only ON public.user_mfa_recovery_codes
  FOR ALL USING (public.app_is_system()) WITH CHECK (public.app_is_system());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_mfa_recovery_codes TO doogle_app;

-- Provisioning is an offline/operator action. The runtime role cannot call this
-- function or mutate user_roles; this bootstrap function can grant only the
-- owner's named account and only when no super_admin exists yet.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'doogle_admin_provisioner') THEN
    CREATE ROLE doogle_admin_provisioner NOLOGIN;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO doogle_admin_provisioner;

CREATE OR REPLACE FUNCTION public.provision_initial_super_admin(
  p_email public.citext,
  p_encrypted_totp_secret bytea,
  p_totp_step bigint,
  p_recovery_code_hashes text[]
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE target_id uuid;
BEGIN
  IF lower(p_email::text) <> 'lebesethemba@yahoo.com'
     OR NOT pg_catalog.pg_has_role(session_user, 'doogle_admin_provisioner', 'member') THEN
    RAISE EXCEPTION 'initial super_admin must be provisioned for Themba through the dedicated operator login';
  END IF;
  IF octet_length(p_encrypted_totp_secret) < 29 OR octet_length(p_encrypted_totp_secret) > 512 THEN
    RAISE EXCEPTION 'invalid encrypted TOTP secret';
  END IF;
  IF p_totp_step < floor(extract(epoch FROM clock_timestamp()) / 30)::bigint - 1
     OR p_totp_step > floor(extract(epoch FROM clock_timestamp()) / 30)::bigint + 1 THEN
    RAISE EXCEPTION 'TOTP confirmation is outside the accepted time window';
  END IF;
  IF cardinality(p_recovery_code_hashes) <> 10 OR EXISTS (
    SELECT 1 FROM unnest(p_recovery_code_hashes) AS code_hash WHERE code_hash !~ '^[0-9a-f]{64}$'
  ) THEN
    RAISE EXCEPTION 'exactly ten hashed recovery codes are required';
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles WHERE role = 'super_admin') THEN
    RAISE EXCEPTION 'a super_admin is already provisioned';
  END IF;

  SELECT id INTO target_id FROM public.users
   WHERE email = p_email AND status = 'active' AND email_verified_at IS NOT NULL
     AND deleted_at IS NULL FOR UPDATE;
  IF target_id IS NULL THEN
    RAISE EXCEPTION 'the verified active personal account must exist before provisioning';
  END IF;
  UPDATE public.users SET account_type = 'admin', two_factor_enabled = true,
    two_factor_secret_enc = p_encrypted_totp_secret,
    two_factor_pending_secret_enc = NULL, two_factor_last_step = p_totp_step
   WHERE id = target_id;
  INSERT INTO public.user_roles(user_id, role, granted_by)
    VALUES (target_id, 'super_admin', NULL);
  INSERT INTO public.user_mfa_recovery_codes(user_id, code_hash)
    SELECT target_id, code_hash FROM unnest(p_recovery_code_hashes) AS code_hash;
  INSERT INTO public.audit_logs(actor_id, actor_role, action, entity_type, entity_id, after_state)
    VALUES (NULL, 'bootstrap_operator', 'admin_role_grant', 'user_roles', target_id::text,
      jsonb_build_object('role', 'super_admin', 'operator_db_role', session_user::text, 'mfa', 'totp'));
  RETURN target_id;
END;
$$;
REVOKE ALL ON FUNCTION public.provision_initial_super_admin(public.citext, bytea, bigint, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.provision_initial_super_admin(public.citext, bytea, bigint, text[]) FROM doogle_app;
GRANT EXECUTE ON FUNCTION public.provision_initial_super_admin(public.citext, bytea, bigint, text[]) TO doogle_admin_provisioner;

COMMIT;
