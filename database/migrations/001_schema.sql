-- DOOGLE database schema (PostgreSQL 15+). Run files in order: 001 -> 004, then seeds/.
\set ON_ERROR_STOP on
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
