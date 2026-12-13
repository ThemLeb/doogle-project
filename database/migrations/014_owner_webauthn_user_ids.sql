\set ON_ERROR_STOP on
CREATE TABLE IF NOT EXISTS owner_webauthn_user_ids (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  webauthn_user_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE owner_webauthn_user_ids ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS owner_webauthn_user_ids_system_only ON owner_webauthn_user_ids;
CREATE POLICY owner_webauthn_user_ids_system_only ON owner_webauthn_user_ids
  USING (current_setting('app.is_system', true) = 'on')
  WITH CHECK (current_setting('app.is_system', true) = 'on');
GRANT SELECT, INSERT, UPDATE, DELETE ON owner_webauthn_user_ids TO doogle_app;
