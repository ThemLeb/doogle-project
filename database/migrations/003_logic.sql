\set ON_ERROR_STOP on
-- ---------- Session helpers (set per request by the API with set_config(..., true)) ----------
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;
-- Session flags are hints only. Staff is derived from the protected role table;
-- system access requires both the explicit transaction flag and membership in
-- the separately provisioned doogle_system database role.
CREATE FUNCTION has_admin_role(p_user uuid, p_roles admin_role[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user AND role = ANY (p_roles))
$$;
CREATE FUNCTION app_is_staff() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT public.has_admin_role(public.app_user_id(), enum_range(NULL::public.admin_role))
$$;
CREATE FUNCTION app_is_system() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT COALESCE(current_setting('app.is_system', true), 'off') = 'on'
     AND COALESCE(pg_catalog.pg_has_role(session_user, 'doogle_system', 'member'), false)
$$;

-- ---------- Generic triggers ----------
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name='updated_at' LOOP
    EXECUTE format('CREATE TRIGGER trg_%s_updated BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t, t);
  END LOOP; END $$;

CREATE FUNCTION prevent_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER trg_audit_append_only BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_mutation();
CREATE TRIGGER trg_consent_append_only BEFORE UPDATE OR DELETE ON consent_records FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

-- Audit trail for privileged / trust-relevant tables. Secrets and precise locations are stripped.
CREATE FUNCTION audit_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE strip text[] := ARRAY['password_hash','two_factor_secret_enc','exact_address_enc','lat','lng','lat_exact','lng_exact'];
        b jsonb; a jsonb; k text; eid text;
BEGIN
  b := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END; a := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  FOREACH k IN ARRAY strip LOOP b := b - k; a := a - k; END LOOP;
  eid := COALESCE(a ->> 'id', b ->> 'id', a ->> 'user_id', b ->> 'user_id');
  INSERT INTO audit_logs(actor_id, actor_role, action, entity_type, entity_id, before_state, after_state)
  VALUES (app_user_id(), current_setting('app.actor_role', true), lower(TG_OP), TG_TABLE_NAME, eid, b, a);
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER trg_audit_users AFTER UPDATE OF status, account_type, risk_score ON users FOR EACH ROW EXECUTE FUNCTION audit_change();
CREATE TRIGGER trg_audit_roles AFTER INSERT OR UPDATE OR DELETE ON user_roles FOR EACH ROW EXECUTE FUNCTION audit_change();
CREATE TRIGGER trg_audit_verif AFTER INSERT OR UPDATE ON verification_records FOR EACH ROW EXECUTE FUNCTION audit_change();
CREATE TRIGGER trg_audit_jobs AFTER UPDATE OF status ON job_listings FOR EACH ROW EXECUTE FUNCTION audit_change();
CREATE TRIGGER trg_audit_matchcfg AFTER INSERT OR UPDATE ON matching_config FOR EACH ROW EXECUTE FUNCTION audit_change();
CREATE TRIGGER trg_audit_campaigns AFTER INSERT OR UPDATE OR DELETE ON sponsorship_campaigns FOR EACH ROW EXECUTE FUNCTION audit_change();
CREATE TRIGGER trg_audit_ads AFTER INSERT OR UPDATE OR DELETE ON advertisements FOR EACH ROW EXECUTE FUNCTION audit_change();
CREATE TRIGGER trg_audit_orgs AFTER UPDATE OF verified_at ON organisations FOR EACH ROW EXECUTE FUNCTION audit_change();

-- ---------- Verification levels (never granted automatically) ----------
CREATE VIEW v_user_verification AS
SELECT u.id AS user_id,
  (u.email_verified_at IS NOT NULL AND u.mobile_verified_at IS NOT NULL) AS basic,
  EXISTS (SELECT 1 FROM verification_records v WHERE v.user_id = u.id AND v.kind = 'identity' AND v.state = 'approved' AND (v.expires_at IS NULL OR v.expires_at > now())) AS identity_verified,
  EXISTS (SELECT 1 FROM verification_records v WHERE v.user_id = u.id AND v.kind = 'qualification' AND v.state = 'approved' AND (v.expires_at IS NULL OR v.expires_at > now())) AS skills_verified,
  EXISTS (SELECT 1 FROM verification_records v WHERE v.user_id = u.id AND v.kind = 'work_history' AND v.state = 'approved') AS work_history_verified
FROM users u WHERE u.deleted_at IS NULL;

-- ---------- Geography ----------
CREATE FUNCTION haversine_km(lat1 numeric, lng1 numeric, lat2 numeric, lng2 numeric) RETURNS double precision LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT 2 * 6371 * asin(sqrt(power(sin(radians((lat2 - lat1)::float8) / 2), 2) +
    cos(radians(lat1::float8)) * cos(radians(lat2::float8)) * power(sin(radians((lng2 - lng1)::float8) / 2), 2))) $$;

-- ---------- Fraud / risk scoring for listings ----------
CREATE FUNCTION score_listing_risk(p_title text, p_desc text, p_pay payment_structure, p_budget numeric, p_poster uuid, OUT score int, OUT flags text[]) LANGUAGE plpgsql STABLE AS $$
DECLARE t text := lower(coalesce(p_title,'') || ' ' || coalesce(p_desc,'')); s int := 0; f text[] := '{}'; created timestamptz;
BEGIN
  IF t ~ '(registration|application|admin|training|processing|starter kit|uniform|joining) fee|pay (to|before) (apply|start|work)|deposit (is )?required|send (me )?money|western union|moneygram|e-?wallet|cash ?send|bitcoin|crypto' THEN s := s + 50; f := array_append(f, 'upfront_fee_request'::text); END IF;
  IF t ~ '(id (copy|number)|bank (details|account|pin)|passport|\motp\M|password|card number)' THEN s := s + 40; f := array_append(f, 'requests_sensitive_info'::text); END IF;
  IF t ~ 'https?://|www\.|bit\.ly|tinyurl' THEN s := s + 25; f := array_append(f, 'contains_link'::text); END IF;
  IF t ~ '(whatsapp|telegram|\+?27[0-9 ]{9}|0[6-8][0-9][ -]?[0-9]{3}[ -]?[0-9]{4})' THEN s := s + 15; f := array_append(f, 'contact_details_in_text'::text); END IF;
  IF (p_pay = 'hourly' AND p_budget > 2000) OR (p_pay = 'daily' AND p_budget > 10000) OR (p_pay = 'fixed' AND p_budget > 200000) THEN s := s + 20; f := array_append(f, 'unrealistic_pay'::text); END IF;
  SELECT created_at INTO created FROM users WHERE id = p_poster;
  IF created > now() - interval '7 days' THEN s := s + 15; f := array_append(f, 'new_poster'::text); END IF;
  score := LEAST(s, 100); flags := f;
END $$;

-- ---------- Job listing rules: eligibility, risk routing, publish bookkeeping ----------
CREATE FUNCTION job_listing_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; poster users;
BEGIN
  SELECT * INTO r FROM score_listing_risk(NEW.title, NEW.description, NEW.payment_structure, NEW.budget_max, NEW.poster_id);
  NEW.risk_score := r.score; NEW.risk_flags := r.flags;
  IF NEW.status IN ('pending_review','published','applications_open') THEN
    SELECT * INTO poster FROM users WHERE id = NEW.poster_id;
    IF poster.account_type <> 'job_poster' OR poster.status <> 'active' OR poster.email_verified_at IS NULL OR poster.mobile_verified_at IS NULL THEN
      RAISE EXCEPTION 'poster must be an active job_poster with verified email and mobile';
    END IF;
  END IF;
  IF NEW.status IN ('published','applications_open') AND COALESCE(current_setting('app.moderation_override', true), 'off') <> 'on'
     AND (TG_OP = 'INSERT' OR OLD.status NOT IN ('published','applications_open')) AND NEW.risk_score >= 30 THEN
    NEW.status := 'pending_review';    -- high-risk listings wait for a moderator
  END IF;
  IF NEW.status IN ('published','applications_open') AND NEW.published_at IS NULL THEN
    NEW.published_at := now(); NEW.expires_at := COALESCE(NEW.expires_at, now() + interval '30 days');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_job_rules BEFORE INSERT OR UPDATE OF title, description, status, payment_structure, budget_max ON job_listings FOR EACH ROW EXECUTE FUNCTION job_listing_rules();

CREATE FUNCTION expire_old_listings() RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n int; BEGIN
  UPDATE job_listings SET status = 'expired' WHERE status IN ('published','applications_open') AND ((expires_at IS NOT NULL AND expires_at < now()) OR (application_deadline IS NOT NULL AND application_deadline < now()));
  GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$;

CREATE FUNCTION moderate_listing(p_job uuid, p_moderator uuid, p_action text, p_reason text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT has_admin_role(p_moderator, ARRAY['content_moderator','super_admin']::admin_role[]) THEN RAISE EXCEPTION 'not permitted'; END IF;
  IF p_action NOT IN ('approve','reject','suspend') THEN RAISE EXCEPTION 'unknown action'; END IF;
  PERFORM set_config('app.user_id', p_moderator::text, true);
  PERFORM set_config('app.moderation_override', 'on', true);
  UPDATE job_listings SET status = CASE p_action WHEN 'approve' THEN 'published'::job_status WHEN 'reject' THEN 'draft'::job_status ELSE 'suspended'::job_status END WHERE id = p_job;
  INSERT INTO moderation_records(target_type, target_id, action, reason, moderator_id) VALUES ('job', p_job::text, p_action, p_reason, p_moderator);
  PERFORM set_config('app.moderation_override', 'off', true);
END $$;

-- ---------- Applications ----------
CREATE FUNCTION application_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE j job_listings; s users;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO j FROM job_listings WHERE id = NEW.job_id AND deleted_at IS NULL;
    SELECT * INTO s FROM users WHERE id = NEW.seeker_id;
    IF j.id IS NULL OR j.status NOT IN ('published','applications_open') THEN RAISE EXCEPTION 'job is not open for applications'; END IF;
    IF j.application_deadline IS NOT NULL AND j.application_deadline < now() THEN RAISE EXCEPTION 'application deadline has passed'; END IF;
    IF s.account_type <> 'job_seeker' OR s.status <> 'active' OR s.email_verified_at IS NULL OR s.mobile_verified_at IS NULL THEN RAISE EXCEPTION 'applicant must be an active, verified job seeker'; END IF;
    IF NEW.seeker_id = j.poster_id THEN RAISE EXCEPTION 'cannot apply to your own job'; END IF;
    SELECT score INTO NEW.match_score FROM matching_records WHERE job_id = NEW.job_id AND seeker_id = NEW.seeker_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_application_rules BEFORE INSERT ON job_applications FOR EACH ROW EXECUTE FUNCTION application_rules();

-- ---------- Messaging safety ----------
CREATE FUNCTION is_conversation_member(p_conv uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM conversation_participants WHERE conversation_id = p_conv AND user_id = app_user_id()) $$;
CREATE FUNCTION message_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t text := lower(NEW.body); reasons text[] := '{}';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM conversation_participants WHERE conversation_id = NEW.conversation_id AND user_id = NEW.sender_id) THEN RAISE EXCEPTION 'sender is not in this conversation'; END IF;
  IF EXISTS (SELECT 1 FROM conversation_participants cp JOIN user_blocks b ON (b.blocker_id = cp.user_id AND b.blocked_id = NEW.sender_id) WHERE cp.conversation_id = NEW.conversation_id) THEN RAISE EXCEPTION 'message blocked by recipient'; END IF;
  IF t ~ 'https?://|www\.|bit\.ly|tinyurl' THEN reasons := array_append(reasons, 'suspicious_link'::text); END IF;
  IF t ~ '(registration|application|admin|training|joining) fee|pay (to|before) (apply|start)|send (me )?money|western union|e-?wallet|bitcoin' THEN reasons := array_append(reasons, 'payment_request'::text); END IF;
  IF t ~ '(\motp\M|password|bank pin|card number)' THEN reasons := array_append(reasons, 'sensitive_info_request'::text); END IF;
  IF array_length(reasons, 1) IS NOT NULL THEN NEW.flagged_reason := array_to_string(reasons, ','); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_message_rules BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION message_rules();

-- ---------- Reviews: only genuine, completed jobs ----------
CREATE FUNCTION review_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE j job_listings; ok boolean;
BEGIN
  SELECT * INTO j FROM job_listings WHERE id = NEW.job_id;
  IF j.status <> 'completed' THEN RAISE EXCEPTION 'reviews are only allowed for completed jobs'; END IF;
  SELECT EXISTS (SELECT 1 FROM job_applications WHERE job_id = NEW.job_id AND status IN ('accepted','completed') AND
     ((seeker_id = NEW.reviewer_id AND j.poster_id = NEW.reviewee_id) OR (seeker_id = NEW.reviewee_id AND j.poster_id = NEW.reviewer_id))) INTO ok;
  IF NOT ok THEN RAISE EXCEPTION 'reviewer and reviewee must be the poster and an accepted worker of this job'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_review_rules BEFORE INSERT ON reviews FOR EACH ROW EXECUTE FUNCTION review_rules();
CREATE VIEW v_user_ratings AS
SELECT reviewee_id AS user_id, count(*) AS review_count, round(avg(communication),2) AS communication, round(avg(reliability),2) AS reliability,
  round(avg(professionalism),2) AS professionalism, round(avg(quality_of_work),2) AS quality_of_work, round(avg(punctuality),2) AS punctuality
FROM reviews WHERE status = 'published' GROUP BY reviewee_id;

-- ---------- Matching engine ----------
CREATE FUNCTION match_job(p_job_id uuid) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE cfg matching_config; n int;
BEGIN
  SELECT * INTO cfg FROM matching_config WHERE is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'no active matching_config'; END IF;
  WITH j AS (SELECT * FROM job_listings WHERE id = p_job_id AND status IN ('published','applications_open') AND deleted_at IS NULL),
  cand AS (
    SELECT j.id AS job_id, j.category_id, u.id AS seeker_id, p.years_experience AS yrs, p.expected_rate_min AS rate_min, p.rate_basis,
           j.required_experience_years AS req_yrs, j.payment_structure AS pay, j.budget_max, j.start_date,
           haversine_km(p.lat, p.lng, j.lat_exact, j.lng_exact) AS dist,
           LEAST(COALESCE(p.radius_km, 25), COALESCE(j.max_distance_km, 100))::float8 AS eff
    FROM j JOIN user_profiles p ON TRUE JOIN users u ON u.id = p.user_id
    WHERE u.account_type = 'job_seeker' AND u.status = 'active' AND u.deleted_at IS NULL
      AND u.email_verified_at IS NOT NULL AND u.mobile_verified_at IS NOT NULL
      AND u.id <> j.poster_id AND p.lat IS NOT NULL AND p.lng IS NOT NULL
      AND abs(p.lat - j.lat_exact) <= COALESCE(p.radius_km, 25) / 111.0
  ),
  scored AS (
    SELECT c.*,
      (SELECT count(*) FROM job_requirements r WHERE r.job_id = c.job_id) AS tr,
      (SELECT count(*) FROM job_requirements r JOIN user_skills us ON us.skill_id = r.skill_id AND us.user_id = c.seeker_id WHERE r.job_id = c.job_id) AS ms,
      EXISTS (SELECT 1 FROM seeker_availability a WHERE a.user_id = c.seeker_id) AS has_av,
      EXISTS (SELECT 1 FROM seeker_availability a WHERE a.user_id = c.seeker_id AND c.start_date IS NOT NULL AND a.day_of_week = extract(dow FROM c.start_date)) AS av_ok,
      EXISTS (SELECT 1 FROM user_preferred_categories pc WHERE pc.user_id = c.seeker_id) AS has_pref,
      EXISTS (SELECT 1 FROM user_preferred_categories pc WHERE pc.user_id = c.seeker_id AND pc.category_id = c.category_id) AS pref_ok,
      EXISTS (SELECT 1 FROM verification_records v WHERE v.user_id = c.seeker_id AND v.kind = 'qualification' AND v.state = 'approved') AS has_qual
    FROM cand c WHERE c.dist <= c.eff
  ),
  parts AS (
    SELECT s.*,
      CASE WHEN tr = 0 THEN 0.5 ELSE ms::numeric / tr END AS sk,
      GREATEST(0, 1 - s.dist / s.eff)::numeric AS lo,
      CASE WHEN s.start_date IS NULL OR NOT s.has_av THEN 0.5 WHEN s.av_ok THEN 1 ELSE 0 END AS av,
      CASE WHEN NOT s.has_pref THEN 0.5 WHEN s.pref_ok THEN 1 ELSE 0 END AS ct,
      CASE WHEN s.pay = 'negotiable' THEN 0.7
           WHEN s.pay = 'volunteer' THEN CASE WHEN COALESCE(s.rate_min, 0) > 0 THEN 0 ELSE 0.5 END
           WHEN s.rate_min IS NULL OR s.rate_basis IS DISTINCT FROM s.pay THEN 0.5
           WHEN s.budget_max >= s.rate_min THEN 1 ELSE s.budget_max / s.rate_min END AS cp,
      0.7 * CASE WHEN COALESCE(s.req_yrs, 0) = 0 THEN 1 ELSE LEAST(COALESCE(s.yrs, 0) / s.req_yrs, 1) END + 0.3 * CASE WHEN s.has_qual THEN 1 ELSE 0 END AS ex
    FROM scored s
  ),
  final AS (
    SELECT p.*, round((cfg.w_skills * sk + cfg.w_location * lo + cfg.w_availability * av + cfg.w_preferences * (0.6 * ct + 0.4 * cp) + cfg.w_experience * ex)::numeric, 2) AS score
    FROM parts p
  )
  INSERT INTO matching_records(job_id, seeker_id, config_id, score, breakdown, reasons)
  SELECT f.job_id, f.seeker_id, cfg.id, f.score,
    jsonb_build_object('skills', round(f.sk, 3), 'location', round(f.lo, 3), 'availability', round(f.av, 3), 'preferences', round(0.6 * f.ct + 0.4 * f.cp, 3), 'experience', round(f.ex, 3), 'distance_km', round(f.dist::numeric, 1)),
    array_remove(ARRAY[
      CASE WHEN f.tr > 0 THEN format('Matches %s of %s required skills', f.ms, f.tr) END,
      format('%s km from you', round(f.dist::numeric, 1)),
      CASE WHEN f.av = 1 THEN 'Available on the start date' END,
      CASE WHEN f.ct = 1 THEN 'In a category you prefer' END,
      CASE WHEN f.cp = 1 THEN 'Pay meets your expected rate' END,
      CASE WHEN f.req_yrs > 0 AND f.ex >= 0.7 THEN 'Meets the experience required' END], NULL)
  FROM final f WHERE f.score >= cfg.min_match_score
  ON CONFLICT (job_id, seeker_id) DO UPDATE SET score = EXCLUDED.score, breakdown = EXCLUDED.breakdown, reasons = EXCLUDED.reasons, config_id = EXCLUDED.config_id, computed_at = now();
  GET DIAGNOSTICS n = ROW_COUNT; RETURN n;
END $$;

CREATE FUNCTION queue_match_notifications(p_job_id uuid) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n int;
BEGIN
  CREATE TEMP TABLE _todo ON COMMIT DROP AS
  SELECT m.id AS mid, m.seeker_id, m.score, m.reasons, j.title, j.id AS job_id
  FROM matching_records m JOIN job_listings j ON j.id = m.job_id JOIN matching_config c ON c.is_active
  WHERE m.job_id = p_job_id AND m.notified_at IS NULL AND m.score >= c.notify_min_score
    AND NOT EXISTS (SELECT 1 FROM notification_preferences np WHERE np.user_id = m.seeker_id AND np.category = 'operational' AND np.channel = 'in_app' AND np.enabled = false)
    AND (SELECT count(*) FROM notifications x WHERE x.user_id = m.seeker_id AND x.type = 'new_match' AND x.created_at >= now() - interval '1 day') < c.max_notifications_per_day;
  INSERT INTO notifications(user_id, type, channel, title, body, data)
  SELECT t.seeker_id, 'new_match', 'in_app', round(t.score)::text || '% Match: ' || t.title, array_to_string(t.reasons, '. '), jsonb_build_object('job_id', t.job_id, 'score', t.score) FROM _todo t;
  INSERT INTO notifications(user_id, type, channel, title, body, data)       -- email/SMS/WhatsApp only when the user explicitly opted in
  SELECT t.seeker_id, 'new_match', np.channel, round(t.score)::text || '% Match: ' || t.title, array_to_string(t.reasons, '. '), jsonb_build_object('job_id', t.job_id, 'score', t.score)
  FROM _todo t JOIN notification_preferences np ON np.user_id = t.seeker_id AND np.category = 'operational' AND np.enabled AND np.channel <> 'in_app';
  UPDATE matching_records SET notified_at = now() WHERE id IN (SELECT mid FROM _todo);
  GET DIAGNOSTICS n = ROW_COUNT; DROP TABLE _todo; RETURN n;
END $$;
