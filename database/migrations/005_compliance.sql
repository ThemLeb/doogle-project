\set ON_ERROR_STOP on
-- Compliance support (Employment Services Act and POPIA). PostgreSQL 15+ (uses security_invoker views).
-- Retention values below are starting points taken from the Act's wording and MUST be confirmed by an attorney.

-- 1. Adults only: an account cannot become active until the person confirmed they are 18 or older.
ALTER TABLE users ADD COLUMN adult_confirmed_at timestamptz;
ALTER TABLE users ADD CONSTRAINT users_adult_required CHECK (status <> 'active' OR adult_confirmed_at IS NOT NULL OR account_type = 'admin');

-- 2. Retention settings
CREATE TABLE retention_policies (
  entity text PRIMARY KEY, retain_days int NOT NULL CHECK (retain_days >= 0), basis text NOT NULL,
  legal_review text NOT NULL DEFAULT 'unreviewed' CHECK (legal_review IN ('unreviewed','reviewed')), updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO retention_policies(entity, retain_days, basis) VALUES
 ('placement_records', 1095, 'Employment Services Act: registered agencies keep placement records for at least 3 years'),
 ('identity_document_after_decision', 7, 'Employment Services Act: agencies may not keep original ID documents; 7-day grace for disputes is a design choice');
CREATE TRIGGER trg_retention_updated BEFORE UPDATE ON retention_policies FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 3. Identity documents are scheduled for deletion once verification is decided; the backend deletes the stored file for every key returned.
ALTER TABLE documents ADD COLUMN delete_after timestamptz;
CREATE FUNCTION schedule_identity_document_deletion() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE documents SET delete_after = COALESCE(delete_after, now() + make_interval(days => (SELECT retain_days FROM retention_policies WHERE entity = 'identity_document_after_decision')))
  WHERE id = NEW.document_id AND kind = 'identity';
  RETURN NEW;
END $$;
CREATE TRIGGER trg_identity_doc_cleanup AFTER INSERT OR UPDATE OF state ON verification_records
  FOR EACH ROW WHEN (NEW.kind = 'identity' AND NEW.state IN ('approved','rejected') AND NEW.document_id IS NOT NULL) EXECUTE FUNCTION schedule_identity_document_deletion();
CREATE FUNCTION purge_expired_documents() RETURNS SETOF text LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE documents SET deleted_at = now() WHERE delete_after IS NOT NULL AND delete_after <= now() AND deleted_at IS NULL RETURNING storage_key $$;

-- 4. Placement register (who was placed with whom, and when), respecting row-level security of the caller.
CREATE VIEW v_placement_register WITH (security_invoker = true) AS
SELECT a.id AS application_id, a.job_id, j.poster_id, a.seeker_id, a.status, a.updated_at AS status_changed_at, j.title
FROM job_applications a JOIN job_listings j ON j.id = a.job_id WHERE a.status IN ('accepted','completed');

-- 5. Registrations Doogle itself must obtain. Both start as not_registered.
CREATE TABLE compliance_registrations (
  kind text PRIMARY KEY CHECK (kind IN ('esa_private_employment_agency','popia_information_officer')),
  status text NOT NULL DEFAULT 'not_registered' CHECK (status IN ('not_registered','applied','registered','not_required_per_legal_advice')),
  reference text, notes text, updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO compliance_registrations(kind) VALUES ('esa_private_employment_agency'), ('popia_information_officer');
CREATE TRIGGER trg_compliance_updated BEFORE UPDATE ON compliance_registrations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_audit_compliance AFTER UPDATE ON compliance_registrations FOR EACH ROW EXECUTE FUNCTION audit_change();
CREATE VIEW v_launch_blockers AS SELECT kind, status FROM compliance_registrations WHERE status NOT IN ('registered','not_required_per_legal_advice');

-- Grants for the new objects
GRANT SELECT, INSERT, UPDATE, DELETE ON retention_policies, compliance_registrations, v_placement_register, v_launch_blockers TO doogle_app;
REVOKE EXECUTE ON FUNCTION schedule_identity_document_deletion(), purge_expired_documents() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_expired_documents() TO doogle_app;
