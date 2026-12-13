\set ON_ERROR_STOP on
-- Distinguish normal MFA logins from the narrowly scoped, password-verified
-- first-time authenticator enrollment challenge.
ALTER TABLE mfa_login_challenges
  ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'login';
ALTER TABLE mfa_login_challenges
  ADD CONSTRAINT mfa_login_challenges_purpose_check
  CHECK (purpose IN ('login', 'enrollment'));
CREATE INDEX IF NOT EXISTS mfa_login_challenges_user_purpose_expiry
  ON mfa_login_challenges(user_id, purpose, expires_at);
