\set ON_ERROR_STOP on
-- Link out to a worker's existing portfolio; Doogle does not host uploaded work.
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS portfolio_url text,
  ADD COLUMN IF NOT EXISTS portfolio_public boolean NOT NULL DEFAULT false;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_profiles_portfolio_url_https') THEN
    ALTER TABLE user_profiles ADD CONSTRAINT user_profiles_portfolio_url_https
      CHECK (portfolio_url IS NULL OR (char_length(portfolio_url) <= 500 AND portfolio_url ~* '^https://'));
  END IF;
END $$;

CREATE OR REPLACE VIEW v_public_profiles AS
SELECT p.user_id, split_part(p.full_name, ' ', 1) || COALESCE(' ' || left(NULLIF(regexp_replace(p.full_name, '^\S+\s*', ''), ''), 1) || '.', '') AS display_name,
  p.photo_key, p.bio, pr.name AS province, p.languages,
  ARRAY(SELECT s.name::text FROM user_skills us JOIN skills s ON s.id = us.skill_id WHERE us.user_id = p.user_id) AS skills,
  v.basic AS basic_verified, v.identity_verified, v.skills_verified, v.work_history_verified,
  r.review_count, r.communication, r.reliability, r.professionalism, r.quality_of_work, r.punctuality,
  CASE WHEN p.portfolio_public THEN p.portfolio_url END AS portfolio_url
FROM user_profiles p JOIN users u ON u.id = p.user_id AND u.status = 'active' AND u.deleted_at IS NULL
LEFT JOIN provinces pr ON pr.id = p.province_id LEFT JOIN v_user_verification v ON v.user_id = p.user_id LEFT JOIN v_user_ratings r ON r.user_id = p.user_id;
