\set ON_ERROR_STOP on
ALTER TABLE owner_webauthn_challenges
  DROP CONSTRAINT IF EXISTS owner_webauthn_challenges_purpose_check;
ALTER TABLE owner_webauthn_challenges
  ADD CONSTRAINT owner_webauthn_challenges_purpose_check
  CHECK (purpose IN ('registration','authentication','owner_proof'));
