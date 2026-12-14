\set ON_ERROR_STOP on
CREATE TABLE IF NOT EXISTS owner_passkeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id text NOT NULL UNIQUE,
  public_key bytea NOT NULL,
  counter bigint NOT NULL DEFAULT 0 CHECK (counter >= 0),
  transports text[] NOT NULL DEFAULT '{}',
  device_type text NOT NULL CHECK (device_type IN ('singleDevice','multiDevice')),
  backed_up boolean NOT NULL DEFAULT false,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS owner_passkeys_user_active_idx
  ON owner_passkeys(user_id, created_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS owner_webauthn_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge text NOT NULL UNIQUE,
  purpose text NOT NULL CHECK (purpose IN ('registration','authentication')),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS owner_webauthn_challenges_expiry
  ON owner_webauthn_challenges(expires_at);

ALTER TABLE owner_passkeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_webauthn_challenges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS owner_passkeys_system_only ON owner_passkeys;
CREATE POLICY owner_passkeys_system_only ON owner_passkeys
  USING (current_setting('app.is_system', true) = 'on')
  WITH CHECK (current_setting('app.is_system', true) = 'on');
DROP POLICY IF EXISTS owner_webauthn_challenges_system_only ON owner_webauthn_challenges;
CREATE POLICY owner_webauthn_challenges_system_only ON owner_webauthn_challenges
  USING (current_setting('app.is_system', true) = 'on')
  WITH CHECK (current_setting('app.is_system', true) = 'on');
GRANT SELECT, INSERT, UPDATE, DELETE ON owner_passkeys, owner_webauthn_challenges TO doogle_app;
