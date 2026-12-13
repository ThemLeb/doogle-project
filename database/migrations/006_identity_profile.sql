-- Personal details and identity-verification metadata.
-- Identity documents are NOT stored by this migration. Only the ID type, the consent
-- the user gave, and the review result are recorded in verification_records.
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS preferred_name text CHECK (char_length(preferred_name) <= 50);

ALTER TABLE verification_records ADD COLUMN IF NOT EXISTS id_type text
  CHECK (id_type IS NULL OR id_type IN ('sa_id_card','sa_id_book','passport','drivers_licence','refugee_or_asylum_document','other'));
ALTER TABLE verification_records ADD COLUMN IF NOT EXISTS consent_version text;
ALTER TABLE verification_records ADD COLUMN IF NOT EXISTS consent_at timestamptz;
