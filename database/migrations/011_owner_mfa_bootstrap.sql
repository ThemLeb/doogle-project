\set ON_ERROR_STOP on
-- Distinguish normal MFA logins from the narrowly scoped, password-verified
-- first-time authenticator enrollment challenge.
ALTER TABLE mfa_login_challenges
  ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'login';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'mfa_login_challenges_purpose_check'
      AND conrelid = 'mfa_login_challenges'::regclass
  ) THEN
    ALTER TABLE mfa_login_challenges
      ADD CONSTRAINT mfa_login_challenges_purpose_check
      CHECK (purpose IN ('login', 'enrollment'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS mfa_login_challenges_user_purpose_expiry
  ON mfa_login_challenges(user_id, purpose, expires_at);
