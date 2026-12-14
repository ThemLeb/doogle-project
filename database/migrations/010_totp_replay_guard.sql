\set ON_ERROR_STOP on
ALTER TABLE user_totp_factors
  ADD COLUMN IF NOT EXISTS pending_attempts smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_used_step bigint;
ALTER TABLE user_totp_factors
  ADD CONSTRAINT user_totp_pending_attempts_range CHECK (pending_attempts BETWEEN 0 AND 5);
