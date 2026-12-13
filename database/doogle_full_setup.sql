-- DOOGLE: complete database setup in ONE file (PostgreSQL 15 or newer).
-- Run it ONCE, against an EMPTY database, as an administrator (for example the postgres user).
-- It works in psql, pgAdmin and DBeaver (no psql-only commands). It runs as a single transaction:
-- if anything fails, nothing is created, and the error message tells you why. Fix it and run the whole file again.
BEGIN;
DO $$ BEGIN
  IF current_setting('server_version_num')::int < 150000 THEN
    RAISE EXCEPTION 'Doogle needs PostgreSQL 15 or newer. This server is %', current_setting('server_version');
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'users') THEN
    RAISE EXCEPTION 'This database already has Doogle tables. Use a new, empty database (CREATE DATABASE doogle2;) or drop the old one first.';
  END IF;
END $$;
-- ===== migrations/001_schema.sql =====
-- DOOGLE database schema (PostgreSQL 15+). Run files in order: 001 -> 004, then seeds/.
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------- Enumerations ----------
CREATE TYPE account_type      AS ENUM ('job_seeker','job_poster','admin');
CREATE TYPE account_status    AS ENUM ('pending','active','suspended','deleted');
CREATE TYPE admin_role        AS ENUM ('super_admin','security_admin','verification_officer','content_moderator','support_agent','commercial_manager');
CREATE TYPE poster_kind       AS ENUM ('individual','organisation');
CREATE TYPE org_kind          AS ENUM ('poster_business','sponsor','partner');
CREATE TYPE verification_kind AS ENUM ('email','mobile','identity','qualification','work_history');
CREATE TYPE verification_state AS ENUM ('pending','approved','rejected','expired');
CREATE TYPE job_status        AS ENUM ('draft','pending_review','published','applications_open','in_progress','completed','cancelled','expired','suspended');
CREATE TYPE payment_structure AS ENUM ('fixed','hourly','daily','negotiable','volunteer');
CREATE TYPE application_status AS ENUM ('submitted','under_review','shortlisted','interview_requested','accepted','declined','withdrawn','completed');
CREATE TYPE notif_type        AS ENUM ('new_match','application_received','application_shortlisted','application_accepted','application_declined','new_message','verification_update','job_reminder','job_completion','security_alert');
CREATE TYPE notif_channel     AS ENUM ('in_app','email','sms','whatsapp');
CREATE TYPE notif_status      AS ENUM ('queued','sent','delivered','failed','read');
CREATE TYPE report_target     AS ENUM ('user','job','message','review');
CREATE TYPE report_urgency    AS ENUM ('low','normal','high','emergency');
CREATE TYPE case_status       AS ENUM ('open','in_review','resolved','dismissed');
CREATE TYPE consent_kind      AS ENUM ('terms','privacy','operational_notifications','marketing','location','whatsapp');
CREATE TYPE campaign_kind     AS ENUM ('display_ad','sponsored_category','regional_sponsorship','corporate_campaign','institutional_partnership','affiliate','sponsored_skills','community_initiative');
CREATE TYPE campaign_status   AS ENUM ('draft','scheduled','active','paused','ended');
CREATE TYPE doc_scan_state    AS ENUM ('pending','clean','infected','failed');

-- ---------- Reference data ----------
CREATE TABLE provinces (id smallint PRIMARY KEY, code text UNIQUE NOT NULL, name text UNIQUE NOT NULL);
CREATE TABLE places (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  province_id smallint NOT NULL REFERENCES provinces(id),
  parent_id bigint REFERENCES places(id),
  kind text NOT NULL CHECK (kind IN ('municipality','city','town','suburb')),
  name text NOT NULL, lat numeric(9,6), lng numeric(9,6)
);
CREATE INDEX places_province_idx ON places(province_id, kind);
CREATE TABLE job_categories (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, slug text UNIQUE NOT NULL, name text NOT NULL,
  sort_order int NOT NULL DEFAULT 0, is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE skills (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name citext UNIQUE NOT NULL,
  category_id int REFERENCES job_categories(id), is_active boolean NOT NULL DEFAULT true
);

-- ---------- Users and authentication ----------
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL,
  mobile text NOT NULL CHECK (mobile ~ '^\+?[0-9]{9,15}$'),
  password_hash text NOT NULL,                 -- argon2id/bcrypt hash produced by the API; never plain text
  account_type account_type NOT NULL,
  status account_status NOT NULL DEFAULT 'pending',
  email_verified_at timestamptz, mobile_verified_at timestamptz,
  two_factor_enabled boolean NOT NULL DEFAULT false,
  two_factor_secret_enc bytea,                 -- encrypted by the API before storage
  failed_login_count int NOT NULL DEFAULT 0, locked_until timestamptz,
  last_login_at timestamptz, risk_score int NOT NULL DEFAULT 0 CHECK (risk_score BETWEEN 0 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
CREATE UNIQUE INDEX users_email_uq  ON users(email)  WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX users_mobile_uq ON users(mobile) WHERE deleted_at IS NULL;
CREATE INDEX users_type_status_idx ON users(account_type, status) WHERE deleted_at IS NULL;

CREATE TABLE user_roles (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, role admin_role NOT NULL,
  granted_by uuid REFERENCES users(id), granted_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, role)
);
CREATE TABLE user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE, ip inet, user_agent text, device_label text,
  created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL, revoked_at timestamptz
);
CREATE INDEX user_sessions_user_idx ON user_sessions(user_id) WHERE revoked_at IS NULL;
CREATE TABLE otp_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('email_verify','mobile_verify','login_2fa','password_reset')),
  code_hash text NOT NULL, attempts smallint NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL, consumed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX otp_user_idx ON otp_codes(user_id, purpose, created_at DESC);
CREATE TABLE login_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  ip inet, user_agent text, success boolean NOT NULL, suspicious boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_events_user_idx ON login_events(user_id, created_at DESC);

-- ---------- Organisations and profiles ----------
CREATE TABLE organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind org_kind NOT NULL, name text NOT NULL,
  registration_number text, owner_user_id uuid REFERENCES users(id), logo_key text, website text,
  verified_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
CREATE TABLE user_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  full_name text NOT NULL, photo_key text, bio text CHECK (char_length(bio) <= 1000),
  province_id smallint REFERENCES provinces(id), place_id bigint REFERENCES places(id),
  lat numeric(9,6), lng numeric(9,6),          -- private; never exposed publicly
  poster_kind poster_kind, organisation_id uuid REFERENCES organisations(id),
  radius_km int CHECK (radius_km IN (5,10,25,50,100)) DEFAULT 25,
  years_experience numeric(4,1) CHECK (years_experience >= 0),
  expected_rate_min numeric(10,2) CHECK (expected_rate_min >= 0), rate_basis payment_structure,
  languages text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_profiles_geo_idx ON user_profiles(lat, lng) WHERE lat IS NOT NULL;
CREATE TABLE seeker_availability (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),   -- 0 = Sunday
  start_time time NOT NULL DEFAULT '00:00', end_time time NOT NULL DEFAULT '23:59', CHECK (end_time > start_time)
);
CREATE INDEX seeker_availability_idx ON seeker_availability(user_id, day_of_week);
CREATE TABLE user_skills (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, skill_id int NOT NULL REFERENCES skills(id),
  years numeric(4,1), PRIMARY KEY (user_id, skill_id)
);
CREATE INDEX user_skills_skill_idx ON user_skills(skill_id);
CREATE TABLE user_preferred_categories (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, category_id int NOT NULL REFERENCES job_categories(id),
  PRIMARY KEY (user_id, category_id)
);
CREATE TABLE work_experience (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL, employer text, started_on date, ended_on date, description text, deleted_at timestamptz
);
CREATE TABLE qualifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('qualification','certification')), title text NOT NULL, issuer text, issued_on date, deleted_at timestamptz
);
CREATE TABLE documents (                          -- private object-storage records; never publicly readable
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('identity','qualification','certificate','company_registration','reference','cv','other')),
  storage_key text NOT NULL UNIQUE, mime_type text NOT NULL, size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  scan_status doc_scan_state NOT NULL DEFAULT 'pending', created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
CREATE TABLE verification_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind verification_kind NOT NULL, state verification_state NOT NULL DEFAULT 'pending',
  provider text, provider_ref text, document_id uuid REFERENCES documents(id), note text,
  reviewed_by uuid REFERENCES users(id), reviewed_at timestamptz, expires_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (state <> 'approved' OR reviewed_at IS NOT NULL OR provider_ref IS NOT NULL)
);
CREATE INDEX verification_user_idx ON verification_records(user_id, kind, state);
CREATE INDEX verification_queue_idx ON verification_records(created_at) WHERE state = 'pending';


-- ===== migrations/002_marketplace.sql =====
CREATE TABLE matching_config (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, is_active boolean NOT NULL DEFAULT false,
  w_skills int NOT NULL, w_location int NOT NULL, w_availability int NOT NULL, w_preferences int NOT NULL, w_experience int NOT NULL,
  min_match_score int NOT NULL DEFAULT 50 CHECK (min_match_score BETWEEN 0 AND 100),
  notify_min_score int NOT NULL DEFAULT 70 CHECK (notify_min_score BETWEEN 0 AND 100),
  max_notifications_per_day int NOT NULL DEFAULT 5 CHECK (max_notifications_per_day > 0),
  updated_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (w_skills >= 0 AND w_location >= 0 AND w_availability >= 0 AND w_preferences >= 0 AND w_experience >= 0),
  CHECK (w_skills + w_location + w_availability + w_preferences + w_experience = 100)
);
CREATE UNIQUE INDEX matching_config_one_active ON matching_config(is_active) WHERE is_active;

CREATE TABLE job_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poster_id uuid NOT NULL REFERENCES users(id), organisation_id uuid REFERENCES organisations(id),
  category_id int NOT NULL REFERENCES job_categories(id),
  title text NOT NULL CHECK (char_length(title) BETWEEN 5 AND 120),
  description text NOT NULL CHECK (char_length(description) >= 30),
  status job_status NOT NULL DEFAULT 'draft',
  payment_structure payment_structure NOT NULL, budget_min numeric(10,2) CHECK (budget_min >= 0), budget_max numeric(10,2) CHECK (budget_max >= 0),
  currency char(3) NOT NULL DEFAULT 'ZAR', est_duration_hours numeric(6,1) CHECK (est_duration_hours > 0),
  start_date date, completion_date date, workers_needed int NOT NULL DEFAULT 1 CHECK (workers_needed BETWEEN 1 AND 100),
  required_experience_years numeric(4,1) NOT NULL DEFAULT 0 CHECK (required_experience_years >= 0),
  additional_requirements text, application_deadline timestamptz, expires_at timestamptz,
  contact_preference text NOT NULL DEFAULT 'in_app' CHECK (contact_preference IN ('in_app','after_acceptance')),
  max_distance_km int CHECK (max_distance_km IN (5,10,25,50,100)),
  province_id smallint NOT NULL REFERENCES provinces(id), place_id bigint REFERENCES places(id), area_label text,
  lat_exact numeric(9,6) NOT NULL, lng_exact numeric(9,6) NOT NULL,
  lat_public numeric(8,2) GENERATED ALWAYS AS (round(lat_exact, 2)) STORED,
  lng_public numeric(8,2) GENERATED ALWAYS AS (round(lng_exact, 2)) STORED,
  exact_address_enc bytea,
  risk_score int NOT NULL DEFAULT 0 CHECK (risk_score BETWEEN 0 AND 100), risk_flags text[] NOT NULL DEFAULT '{}',
  published_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  CONSTRAINT job_pay_valid CHECK (
    (payment_structure = 'volunteer' AND budget_min IS NULL AND budget_max IS NULL)
    OR payment_structure = 'negotiable'
    OR (payment_structure IN ('fixed','hourly','daily') AND budget_max IS NOT NULL AND budget_max > 0)),
  CONSTRAINT job_budget_order CHECK (budget_min IS NULL OR budget_max IS NULL OR budget_min <= budget_max),
  CONSTRAINT job_dates_valid CHECK (completion_date IS NULL OR start_date IS NULL OR completion_date >= start_date)
);
CREATE INDEX job_listings_feed_idx ON job_listings(status, category_id, published_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX job_listings_geo_idx  ON job_listings(lat_exact, lng_exact) WHERE deleted_at IS NULL;
CREATE INDEX job_listings_poster_idx ON job_listings(poster_id) WHERE deleted_at IS NULL;
CREATE INDEX job_listings_review_idx ON job_listings(risk_score DESC) WHERE status = 'pending_review';
CREATE INDEX job_listings_expiry_idx ON job_listings(expires_at) WHERE status IN ('published','applications_open');
CREATE TABLE job_requirements (
  job_id uuid NOT NULL REFERENCES job_listings(id) ON DELETE CASCADE, skill_id int NOT NULL REFERENCES skills(id),
  is_required boolean NOT NULL DEFAULT true, PRIMARY KEY (job_id, skill_id)
);
CREATE INDEX job_requirements_skill_idx ON job_requirements(skill_id);
CREATE TABLE job_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid NOT NULL REFERENCES job_listings(id), seeker_id uuid NOT NULL REFERENCES users(id),
  status application_status NOT NULL DEFAULT 'submitted', intro text CHECK (char_length(intro) <= 1000), match_score numeric(5,2),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (job_id, seeker_id)
);
CREATE INDEX job_applications_seeker_idx ON job_applications(seeker_id, status);
CREATE INDEX job_applications_job_idx ON job_applications(job_id, status);
CREATE TABLE application_documents (
  application_id uuid NOT NULL REFERENCES job_applications(id) ON DELETE CASCADE, document_id uuid NOT NULL REFERENCES documents(id),
  PRIMARY KEY (application_id, document_id)
);
CREATE TABLE saved_jobs (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, job_id uuid NOT NULL REFERENCES job_listings(id) ON DELETE CASCADE,
  saved_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, job_id)
);
CREATE TABLE matching_records (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, job_id uuid NOT NULL REFERENCES job_listings(id) ON DELETE CASCADE,
  seeker_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, config_id int NOT NULL REFERENCES matching_config(id),
  score numeric(5,2) NOT NULL CHECK (score BETWEEN 0 AND 100), breakdown jsonb NOT NULL, reasons text[] NOT NULL DEFAULT '{}',
  computed_at timestamptz NOT NULL DEFAULT now(), notified_at timestamptz, UNIQUE (job_id, seeker_id)
);
CREATE INDEX matching_seeker_idx ON matching_records(seeker_id, score DESC);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type notif_type NOT NULL, channel notif_channel NOT NULL DEFAULT 'in_app', title text NOT NULL, body text,
  data jsonb NOT NULL DEFAULT '{}', status notif_status NOT NULL DEFAULT 'queued', provider_ref text, error text,
  created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz, read_at timestamptz
);
CREATE INDEX notifications_user_idx ON notifications(user_id, created_at DESC);
CREATE INDEX notifications_queue_idx ON notifications(created_at) WHERE status = 'queued';
CREATE TABLE notification_preferences (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, category text NOT NULL CHECK (category IN ('operational','marketing')),
  channel notif_channel NOT NULL, enabled boolean NOT NULL, PRIMARY KEY (user_id, category, channel)
);

CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid REFERENCES job_listings(id), created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE conversation_participants (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at timestamptz, PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX conv_part_user_idx ON conversation_participants(user_id);
CREATE TABLE messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES users(id), body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  flagged_reason text, created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
CREATE INDEX messages_conv_idx ON messages(conversation_id, created_at);
CREATE TABLE user_blocks (
  blocker_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (blocker_id, blocked_id), CHECK (blocker_id <> blocked_id)
);

CREATE TABLE reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid NOT NULL REFERENCES job_listings(id),
  reviewer_id uuid NOT NULL REFERENCES users(id), reviewee_id uuid NOT NULL REFERENCES users(id),
  communication smallint NOT NULL CHECK (communication BETWEEN 1 AND 5), reliability smallint NOT NULL CHECK (reliability BETWEEN 1 AND 5),
  professionalism smallint NOT NULL CHECK (professionalism BETWEEN 1 AND 5), quality_of_work smallint NOT NULL CHECK (quality_of_work BETWEEN 1 AND 5),
  punctuality smallint NOT NULL CHECK (punctuality BETWEEN 1 AND 5), comment text CHECK (char_length(comment) <= 1500),
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published','disputed','removed')), created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, reviewer_id, reviewee_id), CHECK (reviewer_id <> reviewee_id)
);
CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid REFERENCES users(id), target_type report_target NOT NULL, target_id text NOT NULL,
  reason text NOT NULL, details text, urgency report_urgency NOT NULL DEFAULT 'normal', status case_status NOT NULL DEFAULT 'open',
  assigned_to uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz
);
CREATE INDEX reports_queue_idx ON reports(urgency, created_at) WHERE status IN ('open','in_review');
CREATE TABLE moderation_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), target_type report_target NOT NULL, target_id text NOT NULL,
  action text NOT NULL CHECK (action IN ('approve','reject','suspend','remove','warn','restore')), reason text,
  moderator_id uuid NOT NULL REFERENCES users(id), report_id uuid REFERENCES reports(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id), contact_email citext, subject text NOT NULL, body text NOT NULL,
  status case_status NOT NULL DEFAULT 'open', assigned_to uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id IS NOT NULL OR contact_email IS NOT NULL)
);

CREATE TABLE sponsorship_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL REFERENCES organisations(id), name text NOT NULL, kind campaign_kind NOT NULL,
  status campaign_status NOT NULL DEFAULT 'draft', starts_on date NOT NULL, ends_on date NOT NULL,
  target_category_ids int[] NOT NULL DEFAULT '{}', target_province_ids smallint[] NOT NULL DEFAULT '{}',
  created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), CHECK (ends_on >= starts_on)
);
CREATE TABLE advertisements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id uuid NOT NULL REFERENCES sponsorship_campaigns(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Sponsored', headline text NOT NULL, creative_key text, click_url text NOT NULL CHECK (click_url ~ '^https://'),
  placement text NOT NULL CHECK (placement IN ('homepage_banner','listing_sidebar','category_page','dashboard_card','email_footer')),
  is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ad_stats (
  ad_id uuid NOT NULL REFERENCES advertisements(id) ON DELETE CASCADE, day date NOT NULL,
  impressions bigint NOT NULL DEFAULT 0, clicks bigint NOT NULL DEFAULT 0, PRIMARY KEY (ad_id, day)
);

CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_id uuid REFERENCES users(id), actor_role text, action text NOT NULL,
  entity_type text NOT NULL, entity_id text, ip inet, user_agent text, before_state jsonb, after_state jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity_idx ON audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX audit_actor_idx ON audit_logs(actor_id, created_at DESC);
CREATE TABLE consent_records (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind consent_kind NOT NULL,
  document_version text NOT NULL, granted boolean NOT NULL, ip inet, source text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX consent_user_idx ON consent_records(user_id, kind, created_at DESC);
CREATE TABLE data_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), kind text NOT NULL CHECK (kind IN ('access','correction','deletion','complaint')),
  details text, status case_status NOT NULL DEFAULT 'open', created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz
);


-- ===== migrations/003_logic.sql =====
-- ---------- Session helpers (set per request by the API with set_config(..., true)) ----------
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;
CREATE FUNCTION app_is_staff() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT COALESCE(current_setting('app.is_staff', true), 'off') = 'on' $$;
CREATE FUNCTION app_is_system() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT COALESCE(current_setting('app.is_system', true), 'off') = 'on' $$;
CREATE FUNCTION has_admin_role(p_user uuid, p_roles admin_role[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = p_user AND role = ANY (p_roles)) $$;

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


-- ===== migrations/004_security.sql =====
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
END $$;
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


-- ===== migrations/005_compliance.sql =====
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


-- ===== seeds/001_reference_data.sql =====
INSERT INTO provinces(id, code, name) VALUES (1,'EC','Eastern Cape'),(2,'FS','Free State'),(3,'GP','Gauteng'),(4,'KZN','KwaZulu-Natal'),(5,'LP','Limpopo'),
  (6,'MP','Mpumalanga'),(7,'NC','Northern Cape'),(8,'NW','North West'),(9,'WC','Western Cape');
INSERT INTO job_categories(slug, name, sort_order) VALUES
 ('gardening','Gardening and Landscaping',1),('cleaning','Cleaning Services',2),('plumbing','Plumbing',3),('electrical','Electrical Work',4),('painting','Painting',5),
 ('construction','Construction Assistance',6),('moving','Moving and Delivery',7),('computer-repairs','Computer Repairs',8),('tech-support','Technical Support',9),
 ('childcare','Childcare',10),('pet-care','Pet Care',11),('handyman','Handyman Services',12),('catering','Catering',13),('events','Events and Promotions',14),
 ('general-labour','General Labour',15),('admin','Administrative Assistance',16),('other','Other Services',17);
INSERT INTO skills(name, category_id) SELECT s.n, c.id FROM (VALUES
 ('Lawn mowing','gardening'),('Garden maintenance','gardening'),('Tree pruning','gardening'),('Home cleaning','cleaning'),('Deep cleaning','cleaning'),
 ('Pipe repair','plumbing'),('Geyser installation','plumbing'),('Wiring','electrical'),('Appliance installation','electrical'),('Interior painting','painting'),
 ('Exterior painting','painting'),('Bricklaying','construction'),('Tiling','construction'),('Furniture moving','moving'),('Courier delivery','moving'),
 ('PC repair','computer-repairs'),('Laptop repair','computer-repairs'),('Network setup','tech-support'),('Software support','tech-support'),('Babysitting','childcare'),
 ('Dog walking','pet-care'),('Pet sitting','pet-care'),('General repairs','handyman'),('Assembly of furniture','handyman'),('Event catering','catering'),
 ('Event staffing','events'),('Loading and offloading','general-labour'),('Data capture','admin'),('Filing and admin','admin')) AS s(n, slug)
 JOIN job_categories c ON c.slug = s.slug;
INSERT INTO matching_config(is_active, w_skills, w_location, w_availability, w_preferences, w_experience) VALUES (true, 35, 25, 15, 15, 10);


COMMIT;
