\set ON_ERROR_STOP on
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
