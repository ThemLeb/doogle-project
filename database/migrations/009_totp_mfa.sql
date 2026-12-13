\set ON_ERROR_STOP on
-- Store authenticator seeds encrypted by the API, and keep login challenges short-lived.
ALTER TABLE user_sessions
  ADD COLUMN IF NOT EXISTS mfa_verified_at timestamptz;

CREATE TABLE IF NOT EXISTS user_totp_factors (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_encrypted text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  pending_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((enabled AND confirmed_at IS NOT NULL) OR NOT enabled)
);

CREATE TABLE IF NOT EXISTS mfa_login_challenges (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mfa_login_challenges_expiry ON mfa_login_challenges(expires_at);

ALTER TABLE user_totp_factors ENABLE ROW LEVEL SECURITY;
ALTER TABLE mfa_login_challenges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_totp_factors_system_only ON user_totp_factors;
CREATE POLICY user_totp_factors_system_only ON user_totp_factors
  USING (current_setting('app.is_system', true) = 'on')
  WITH CHECK (current_setting('app.is_system', true) = 'on');

DROP POLICY IF EXISTS mfa_login_challenges_system_only ON mfa_login_challenges;
CREATE POLICY mfa_login_challenges_system_only ON mfa_login_challenges
  USING (current_setting('app.is_system', true) = 'on')
  WITH CHECK (current_setting('app.is_system', true) = 'on');

GRANT SELECT, INSERT, UPDATE, DELETE ON user_totp_factors, mfa_login_challenges TO doogle_app;
