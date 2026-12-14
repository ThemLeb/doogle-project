\set ON_ERROR_STOP on
-- Public-safe views: no contact details, no precise coordinates, no documents.
CREATE VIEW v_public_jobs AS
SELECT j.id, j.title, j.description, j.category_id, c.name AS category_name, j.payment_structure, j.budget_min, j.budget_max, j.currency,
  j.est_duration_hours, j.start_date, j.workers_needed, j.required_experience_years, j.application_deadline, j.status,
  pr.name AS province, j.area_label, j.lat_public, j.lng_public, j.published_at,
  (u.email_verified_at IS NOT NULL AND u.mobile_verified_at IS NOT NULL) AS poster_basic_verified,
  COALESCE(v.identity_verified, false) AS poster_identity_verified,
  (j.organisation_id IS NOT NULL) AS poster_is_organisation,
  ARRAY(SELECT s.name::text FROM job_requirements r JOIN skills s ON s.id = r.skill_id WHERE r.job_id = j.id) AS required_skills
FROM job_listings j
JOIN job_categories c ON c.id = j.category_id JOIN provinces pr ON pr.id = j.province_id
JOIN users u ON u.id = j.poster_id LEFT JOIN v_user_verification v ON v.user_id = j.poster_id
WHERE j.status IN ('published','applications_open') AND j.deleted_at IS NULL;

CREATE VIEW v_public_profiles AS
SELECT p.user_id, split_part(p.full_name, ' ', 1) || COALESCE(' ' || left(NULLIF(regexp_replace(p.full_name, '^\S+\s*', ''), ''), 1) || '.', '') AS display_name,
  p.photo_key, p.bio, pr.name AS province, p.languages,
  ARRAY(SELECT s.name::text FROM user_skills us JOIN skills s ON s.id = us.skill_id WHERE us.user_id = p.user_id) AS skills,
  v.basic AS basic_verified, v.identity_verified, v.skills_verified, v.work_history_verified,
  r.review_count, r.communication, r.reliability, r.professionalism, r.quality_of_work, r.punctuality
FROM user_profiles p JOIN users u ON u.id = p.user_id AND u.status = 'active' AND u.deleted_at IS NULL
LEFT JOIN provinces pr ON pr.id = p.province_id LEFT JOIN v_user_verification v ON v.user_id = p.user_id LEFT JOIN v_user_ratings r ON r.user_id = p.user_id;

-- Roles. The API connects as a LOGIN role that is a member of doogle_app; public read replicas use doogle_public_reader.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'doogle_app') THEN CREATE ROLE doogle_app NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'doogle_public_reader') THEN CREATE ROLE doogle_public_reader NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'doogle_system') THEN CREATE ROLE doogle_system NOLOGIN; END IF;
END $$;
GRANT doogle_app TO doogle_system;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO doogle_app, doogle_public_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO doogle_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO doogle_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO doogle_app;
REVOKE UPDATE, DELETE ON audit_logs, consent_records FROM doogle_app;                         -- append-only
REVOKE DELETE ON users, job_listings, job_applications, reviews, verification_records FROM doogle_app;   -- soft delete only
GRANT SELECT ON v_public_jobs, v_public_profiles TO doogle_public_reader;
GRANT EXECUTE ON FUNCTION haversine_km(numeric, numeric, numeric, numeric) TO doogle_public_reader;

-- Row level security. The API must run, per transaction:
--   SELECT set_config('app.user_id', '<uuid>', true);  and for staff: set_config('app.is_staff','on',true)
--   (system jobs such as registration or notification workers: set_config('app.is_system','on',true)).
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['users','user_profiles','documents','notifications','saved_jobs','verification_records','consent_records','job_listings','job_applications',
    'conversations','conversation_participants','messages','user_blocks','reviews','reports','support_tickets','data_requests','matching_records'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); END LOOP; END $$;

CREATE POLICY users_rw ON users FOR ALL USING (id = app_user_id() OR app_is_staff() OR app_is_system()) WITH CHECK (id = app_user_id() OR app_is_staff() OR app_is_system());
CREATE POLICY profiles_rw ON user_profiles FOR ALL USING (user_id = app_user_id() OR app_is_staff() OR app_is_system()) WITH CHECK (user_id = app_user_id() OR app_is_staff() OR app_is_system());
CREATE POLICY documents_rw ON documents FOR ALL USING (owner_id = app_user_id() OR app_is_staff() OR app_is_system()) WITH CHECK (owner_id = app_user_id() OR app_is_staff() OR app_is_system());
CREATE POLICY notif_rw ON notifications FOR ALL USING (user_id = app_user_id() OR app_is_system()) WITH CHECK (user_id = app_user_id() OR app_is_system());
CREATE POLICY saved_rw ON saved_jobs FOR ALL USING (user_id = app_user_id()) WITH CHECK (user_id = app_user_id());
CREATE POLICY verif_sel ON verification_records FOR SELECT USING (user_id = app_user_id() OR app_is_staff() OR app_is_system());
CREATE POLICY verif_ins ON verification_records FOR INSERT WITH CHECK ((user_id = app_user_id() AND state = 'pending') OR app_is_staff() OR app_is_system());
CREATE POLICY verif_upd ON verification_records FOR UPDATE USING (app_is_staff() OR app_is_system()) WITH CHECK (app_is_staff() OR app_is_system());
CREATE POLICY consent_sel ON consent_records FOR SELECT USING (user_id = app_user_id() OR app_is_staff() OR app_is_system());
CREATE POLICY consent_ins ON consent_records FOR INSERT WITH CHECK (user_id = app_user_id() OR app_is_system());
CREATE POLICY jobs_sel ON job_listings FOR SELECT USING ((status IN ('published','applications_open') AND deleted_at IS NULL) OR poster_id = app_user_id() OR app_is_staff() OR app_is_system());
CREATE POLICY jobs_ins ON job_listings FOR INSERT WITH CHECK (poster_id = app_user_id() OR app_is_system());
CREATE POLICY jobs_upd ON job_listings FOR UPDATE USING (poster_id = app_user_id() OR app_is_staff() OR app_is_system()) WITH CHECK (poster_id = app_user_id() OR app_is_staff() OR app_is_system());
CREATE POLICY apps_sel ON job_applications FOR SELECT USING (seeker_id = app_user_id() OR app_is_staff() OR app_is_system()
  OR EXISTS (SELECT 1 FROM job_listings j WHERE j.id = job_id AND j.poster_id = app_user_id()));
CREATE POLICY apps_ins ON job_applications FOR INSERT WITH CHECK (seeker_id = app_user_id() OR app_is_system());
CREATE POLICY apps_upd ON job_applications FOR UPDATE USING (seeker_id = app_user_id() OR app_is_staff() OR app_is_system()
  OR EXISTS (SELECT 1 FROM job_listings j WHERE j.id = job_id AND j.poster_id = app_user_id()));
CREATE POLICY conv_sel ON conversations FOR SELECT USING (created_by = app_user_id() OR is_conversation_member(id));
CREATE POLICY conv_ins ON conversations FOR INSERT WITH CHECK (created_by = app_user_id());
CREATE POLICY cp_sel ON conversation_participants FOR SELECT USING (is_conversation_member(conversation_id));
CREATE POLICY cp_ins ON conversation_participants FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM conversations c WHERE c.id = conversation_id AND c.created_by = app_user_id()));
CREATE POLICY cp_upd ON conversation_participants FOR UPDATE USING (user_id = app_user_id()) WITH CHECK (user_id = app_user_id());
CREATE POLICY msg_sel ON messages FOR SELECT USING (is_conversation_member(conversation_id));
CREATE POLICY msg_ins ON messages FOR INSERT WITH CHECK (sender_id = app_user_id() AND is_conversation_member(conversation_id));
CREATE POLICY blocks_rw ON user_blocks FOR ALL USING (blocker_id = app_user_id()) WITH CHECK (blocker_id = app_user_id());
CREATE POLICY rev_sel ON reviews FOR SELECT USING (status = 'published' OR reviewer_id = app_user_id() OR reviewee_id = app_user_id() OR app_is_staff());
CREATE POLICY rev_ins ON reviews FOR INSERT WITH CHECK (reviewer_id = app_user_id());
CREATE POLICY rev_upd ON reviews FOR UPDATE USING (app_is_staff()) WITH CHECK (app_is_staff());
CREATE POLICY rep_sel ON reports FOR SELECT USING (reporter_id = app_user_id() OR app_is_staff());
CREATE POLICY rep_ins ON reports FOR INSERT WITH CHECK (reporter_id = app_user_id() OR app_is_system());
CREATE POLICY rep_upd ON reports FOR UPDATE USING (app_is_staff()) WITH CHECK (app_is_staff());
CREATE POLICY tix_sel ON support_tickets FOR SELECT USING (user_id = app_user_id() OR app_is_staff());
CREATE POLICY tix_ins ON support_tickets FOR INSERT WITH CHECK (user_id = app_user_id() OR app_is_system());
CREATE POLICY tix_upd ON support_tickets FOR UPDATE USING (app_is_staff()) WITH CHECK (app_is_staff());
CREATE POLICY dr_sel ON data_requests FOR SELECT USING (user_id = app_user_id() OR app_is_staff());
CREATE POLICY dr_ins ON data_requests FOR INSERT WITH CHECK (user_id = app_user_id());
CREATE POLICY dr_upd ON data_requests FOR UPDATE USING (app_is_staff()) WITH CHECK (app_is_staff());
CREATE POLICY mr_sel ON matching_records FOR SELECT USING (seeker_id = app_user_id() OR app_is_staff() OR app_is_system());
