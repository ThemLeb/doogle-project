\set ON_ERROR_STOP on
-- Enforce at most one super_admin assignment. This does not grant the role to anyone.
-- If duplicate owner assignments already exist, stop and resolve them through an audited
-- out-of-band review; this migration intentionally does not choose or remove an account.
DO $$
BEGIN
  IF (SELECT count(*) FROM user_roles WHERE role::text = 'super_admin') > 1 THEN
    RAISE EXCEPTION 'Multiple super_admin assignments exist; resolve them through an audited owner-identity review before applying migration 008';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS user_roles_single_super_admin
  ON user_roles ((role::text))
  WHERE role::text = 'super_admin';

COMMENT ON INDEX user_roles_single_super_admin IS
  'At most one account may hold the super_admin role. Provision only after verifying the owner identity.';
