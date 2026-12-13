\set ON_ERROR_STOP on
-- A separate audit guard makes owner provisioning one-time at the database level.
CREATE TABLE IF NOT EXISTS owner_provisioning_guard (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  owner_user_id uuid NOT NULL REFERENCES users(id),
  identity_case_reference text NOT NULL,
  provisioned_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE owner_provisioning_guard ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON owner_provisioning_guard FROM PUBLIC, doogle_app;
