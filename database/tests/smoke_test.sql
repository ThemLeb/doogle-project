-- Smoke tests. Run after migrations + seeds on an EMPTY database; everything is rolled back at the end.
\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA t;
CREATE FUNCTION t.ok(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', label; END IF; RAISE NOTICE 'PASS: %', label; END $$;
CREATE FUNCTION t.fails(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS: % (%)', label, left(SQLERRM, 70); RETURN; END;
  RAISE EXCEPTION 'FAIL: % (expected an error)', label; END $$;

-- Fixtures
INSERT INTO users(id,email,mobile,password_hash,account_type,status,email_verified_at,mobile_verified_at,created_at,adult_confirmed_at) VALUES
 ('00000000-0000-0000-0000-0000000000a1','poster@test.local','+27820000001','h','job_poster','active',now(),now(),now()-interval '30 days',now()),
 ('00000000-0000-0000-0000-0000000000a2','newposter@test.local','+27820000002','h','job_poster','active',now(),now(),now(),now()),
 ('00000000-0000-0000-0000-0000000000a3','unverified@test.local','+27820000003','h','job_poster','pending',NULL,NULL,now()-interval '30 days',now()),
 ('00000000-0000-0000-0000-0000000000b1','s1@test.local','+27820000011','h','job_seeker','active',now(),now(),now(),now()),
 ('00000000-0000-0000-0000-0000000000b2','s2@test.local','+27820000012','h','job_seeker','active',now(),now(),now(),now()),
 ('00000000-0000-0000-0000-0000000000b3','s3@test.local','+27820000013','h','job_seeker','active',now(),now(),now(),now()),
 ('00000000-0000-0000-0000-0000000000c1','mod@test.local','+27820000021','h','admin','active',now(),now(),now(),now()),
 ('00000000-0000-0000-0000-0000000000c2','plainadmin@test.local','+27820000022','h','admin','active',now(),now(),now(),now());
INSERT INTO user_roles(user_id, role) VALUES ('00000000-0000-0000-0000-0000000000c1','content_moderator');
INSERT INTO user_profiles(user_id, full_name, lat, lng, radius_km, years_experience, expected_rate_min, rate_basis, province_id) VALUES
 ('00000000-0000-0000-0000-0000000000b1','Thabo Mokoena',-26.1467, 28.0436, 25, 3, 100, 'hourly', 3),   -- Rosebank
 ('00000000-0000-0000-0000-0000000000b2','Lerato Dlamini',-33.9249, 18.4241, 25, 5, 100, 'hourly', 9),  -- Cape Town
 ('00000000-0000-0000-0000-0000000000b3','Sipho Nkosi',-25.9992, 28.1263, 25, 0, NULL, NULL, 3),        -- Midrand
 ('00000000-0000-0000-0000-0000000000a1','Poster One',-26.1076, 28.0567, 25, NULL, NULL, NULL, 3);
INSERT INTO user_skills(user_id, skill_id) SELECT '00000000-0000-0000-0000-0000000000b1', id FROM skills WHERE name IN ('Lawn mowing','Garden maintenance');
INSERT INTO user_skills(user_id, skill_id) SELECT '00000000-0000-0000-0000-0000000000b2', id FROM skills WHERE name IN ('Lawn mowing','Garden maintenance');
INSERT INTO user_preferred_categories SELECT '00000000-0000-0000-0000-0000000000b1', id FROM job_categories WHERE slug='gardening';
INSERT INTO seeker_availability(user_id, day_of_week) VALUES ('00000000-0000-0000-0000-0000000000b1', 6);

-- 1. Matching engine
INSERT INTO job_listings(id,poster_id,category_id,title,description,status,payment_structure,budget_max,start_date,required_experience_years,province_id,area_label,lat_exact,lng_exact)
SELECT '00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000a1', id, 'Gardening Assistant',
 'Help with weekly lawn mowing and garden maintenance at a home in Sandton. Tools are provided on site.','published','hourly',120,'2026-12-05',1,3,'Sandton',-26.1076,28.0567
FROM job_categories WHERE slug='gardening';
INSERT INTO job_requirements(job_id, skill_id) SELECT '00000000-0000-0000-0000-00000000f001', id FROM skills WHERE name IN ('Lawn mowing','Garden maintenance');
SELECT t.ok('published clean listing stays published', (SELECT status FROM job_listings WHERE id='00000000-0000-0000-0000-00000000f001') = 'published');
SELECT t.ok('match_job returns only the nearby, skilled seeker', match_job('00000000-0000-0000-0000-00000000f001') = 1);
SELECT t.ok('seeker 1 scores about 91%', (SELECT score FROM matching_records WHERE seeker_id='00000000-0000-0000-0000-0000000000b1') BETWEEN 88 AND 94);
SELECT t.ok('far seeker (Cape Town) is not matched', NOT EXISTS (SELECT 1 FROM matching_records WHERE seeker_id='00000000-0000-0000-0000-0000000000b2'));
SELECT t.ok('low-skill seeker is below the threshold', NOT EXISTS (SELECT 1 FROM matching_records WHERE seeker_id='00000000-0000-0000-0000-0000000000b3'));
SELECT t.ok('match explains its reasons', (SELECT cardinality(reasons) >= 4 FROM matching_records WHERE seeker_id='00000000-0000-0000-0000-0000000000b1'));
SELECT t.ok('one notification queued', queue_match_notifications('00000000-0000-0000-0000-00000000f001') = 1);
SELECT t.ok('notification title shows percentage', (SELECT title LIKE '9_% Match: Gardening Assistant' OR title LIKE '9_%' FROM notifications WHERE user_id='00000000-0000-0000-0000-0000000000b1'));
SELECT t.ok('no repeat notification on re-run', queue_match_notifications('00000000-0000-0000-0000-00000000f001') = 0);
SELECT t.fails('weights must total 100', $$INSERT INTO matching_config(w_skills,w_location,w_availability,w_preferences,w_experience) VALUES (30,25,15,15,10)$$);

-- 2. Fraud screening and moderation
INSERT INTO job_listings(id,poster_id,category_id,title,description,status,payment_structure,budget_max,province_id,lat_exact,lng_exact)
SELECT '00000000-0000-0000-0000-00000000f002','00000000-0000-0000-0000-0000000000a1', id,'Easy money no experience',
 'Pay a registration fee of R200 to start working today. Send money via eWallet first and share your bank details.','published','fixed',5000,3,-26.1,28.05 FROM job_categories WHERE slug='other';
SELECT t.ok('scam-like listing is held for review', (SELECT status FROM job_listings WHERE id='00000000-0000-0000-0000-00000000f002') = 'pending_review');
SELECT t.ok('risk flags recorded', (SELECT risk_flags @> ARRAY['upfront_fee_request','requests_sensitive_info'] FROM job_listings WHERE id='00000000-0000-0000-0000-00000000f002'));
SELECT t.fails('admin without moderator role cannot approve', $$SELECT moderate_listing('00000000-0000-0000-0000-00000000f002','00000000-0000-0000-0000-0000000000c2','approve')$$);
SELECT moderate_listing('00000000-0000-0000-0000-00000000f002','00000000-0000-0000-0000-0000000000c1','reject','Asks for upfront fee');
SELECT t.ok('moderator rejection logged and listing returned to draft', (SELECT status FROM job_listings WHERE id='00000000-0000-0000-0000-00000000f002') = 'draft'
   AND EXISTS (SELECT 1 FROM moderation_records WHERE target_id='00000000-0000-0000-0000-00000000f002' AND action='reject'));
SELECT t.fails('unverified poster cannot publish', $$INSERT INTO job_listings(poster_id,category_id,title,description,status,payment_structure,budget_max,province_id,lat_exact,lng_exact)
   VALUES ('00000000-0000-0000-0000-0000000000a3',1,'Garden help needed','Need help in the garden for two hours on Saturday morning please.','published','fixed',300,3,-26.1,28.05)$$);
SELECT t.fails('volunteer listing cannot carry a budget', $$INSERT INTO job_listings(poster_id,category_id,title,description,payment_structure,budget_max,province_id,lat_exact,lng_exact)
   VALUES ('00000000-0000-0000-0000-0000000000a1',1,'Community clean-up','Join us to clean the park this weekend, volunteers welcome.','volunteer',100,3,-26.1,28.05)$$);
SELECT t.fails('fixed listing requires a budget', $$INSERT INTO job_listings(poster_id,category_id,title,description,payment_structure,province_id,lat_exact,lng_exact)
   VALUES ('00000000-0000-0000-0000-0000000000a1',1,'Fix my fence','Need my garden fence repaired on the weekend, materials supplied.','fixed',3,-26.1,28.05)$$);

-- 3. Applications
SELECT t.fails('poster cannot apply to own job', $$INSERT INTO job_applications(job_id,seeker_id) VALUES ('00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000a1')$$);
INSERT INTO job_applications(job_id,seeker_id,intro) VALUES ('00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000b1','I can start Saturday.');
SELECT t.ok('application copies the match score', (SELECT match_score FROM job_applications WHERE seeker_id='00000000-0000-0000-0000-0000000000b1') > 80);
SELECT t.fails('duplicate application rejected', $$INSERT INTO job_applications(job_id,seeker_id) VALUES ('00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000b1')$$);
SELECT t.fails('cannot apply to a draft job', $$INSERT INTO job_applications(job_id,seeker_id) VALUES ('00000000-0000-0000-0000-00000000f002','00000000-0000-0000-0000-0000000000b3')$$);

-- 4. Reviews only after genuine completed jobs
SELECT t.fails('no review before completion', $$INSERT INTO reviews(job_id,reviewer_id,reviewee_id,communication,reliability,professionalism,quality_of_work,punctuality) VALUES ('00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1',5,5,5,5,5)$$);
UPDATE job_applications SET status='accepted' WHERE seeker_id='00000000-0000-0000-0000-0000000000b1';
UPDATE job_listings SET status='completed' WHERE id='00000000-0000-0000-0000-00000000f001';
INSERT INTO reviews(job_id,reviewer_id,reviewee_id,communication,reliability,professionalism,quality_of_work,punctuality) VALUES ('00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1',5,4,5,5,4);
SELECT t.ok('poster can review accepted worker after completion', (SELECT review_count FROM v_user_ratings WHERE user_id='00000000-0000-0000-0000-0000000000b1') = 1);
SELECT t.fails('duplicate review rejected', $$INSERT INTO reviews(job_id,reviewer_id,reviewee_id,communication,reliability,professionalism,quality_of_work,punctuality) VALUES ('00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1',1,1,1,1,1)$$);
SELECT t.fails('unrelated user cannot review', $$INSERT INTO reviews(job_id,reviewer_id,reviewee_id,communication,reliability,professionalism,quality_of_work,punctuality) VALUES ('00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000b3','00000000-0000-0000-0000-0000000000a1',1,1,1,1,1)$$);
SELECT t.fails('self-review rejected', $$INSERT INTO reviews(job_id,reviewer_id,reviewee_id,communication,reliability,professionalism,quality_of_work,punctuality) VALUES ('00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b1',5,5,5,5,5)$$);

-- 5. Messaging safety
INSERT INTO conversations(id, job_id, created_by) VALUES ('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000a1');
INSERT INTO conversation_participants(conversation_id,user_id) VALUES ('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-0000000000b1');
INSERT INTO messages(conversation_id,sender_id,body) VALUES ('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-0000000000a1','Please click http://bit.ly/x and send me money for the uniform');
SELECT t.ok('suspicious link and payment request are flagged', (SELECT flagged_reason LIKE '%suspicious_link%' AND flagged_reason LIKE '%payment_request%' FROM messages ORDER BY id DESC LIMIT 1));
SELECT t.fails('outsider cannot post into a conversation', $$INSERT INTO messages(conversation_id,sender_id,body) VALUES ('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-0000000000b3','hello')$$);
INSERT INTO user_blocks(blocker_id,blocked_id) VALUES ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1');
SELECT t.fails('blocked user cannot message', $$INSERT INTO messages(conversation_id,sender_id,body) VALUES ('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-0000000000a1','are you there?')$$);

-- 6. Verification is never automatic; audit and consent are append-only
SELECT t.ok('fresh seeker has no identity verification', NOT (SELECT identity_verified FROM v_user_verification WHERE user_id='00000000-0000-0000-0000-0000000000b3'));
SELECT t.fails('approval needs a reviewer or provider reference', $$INSERT INTO verification_records(user_id,kind,state) VALUES ('00000000-0000-0000-0000-0000000000b3','identity','approved')$$);
INSERT INTO verification_records(user_id,kind,state,reviewed_by,reviewed_at) VALUES ('00000000-0000-0000-0000-0000000000b3','identity','approved','00000000-0000-0000-0000-0000000000c1',now());
SELECT t.ok('reviewed approval sets identity_verified', (SELECT identity_verified FROM v_user_verification WHERE user_id='00000000-0000-0000-0000-0000000000b3'));
SELECT t.ok('status changes were audited', (SELECT count(*) FROM audit_logs WHERE entity_type IN ('job_listings','verification_records')) >= 3);
SELECT t.fails('audit log cannot be altered', $$UPDATE audit_logs SET action='x'$$);
INSERT INTO consent_records(user_id,kind,document_version,granted) VALUES ('00000000-0000-0000-0000-0000000000b1','privacy','v1',true);
SELECT t.fails('consent record cannot be altered', $$DELETE FROM consent_records$$);

-- 7. Listing expiry
UPDATE job_listings SET status='published', expires_at=now()-interval '1 day' WHERE id='00000000-0000-0000-0000-00000000f001';
SELECT expire_old_listings() AS expired \gset
SELECT t.ok('expire_old_listings expires overdue listings', :expired >= 1 AND (SELECT status FROM job_listings WHERE id='00000000-0000-0000-0000-00000000f001')='expired');
UPDATE job_listings SET status='published', expires_at=now()+interval '10 days' WHERE id='00000000-0000-0000-0000-00000000f001';

-- 8. Row level security and public exposure (executed as the limited application role)
INSERT INTO documents(id,owner_id,kind,storage_key,mime_type,size_bytes) VALUES
 ('00000000-0000-0000-0000-00000000d001','00000000-0000-0000-0000-0000000000b1','identity','k/1','application/pdf',1000),
 ('00000000-0000-0000-0000-00000000d002','00000000-0000-0000-0000-0000000000b2','identity','k/2','application/pdf',1000);
DO $$ DECLARE c int; c2 int; BEGIN
  EXECUTE 'SET LOCAL ROLE doogle_app';
  PERFORM set_config('app.user_id','00000000-0000-0000-0000-0000000000b1', true);
  SELECT count(*) INTO c FROM documents;                       SELECT count(*) INTO c2 FROM users;
  EXECUTE 'RESET ROLE';
  PERFORM t.ok('seeker sees only their own documents', c = 1);
  PERFORM t.ok('seeker sees only their own user row', c2 = 1);
  EXECUTE 'SET LOCAL ROLE doogle_app';
  PERFORM set_config('app.user_id','00000000-0000-0000-0000-0000000000a1', true);
  SELECT count(*) INTO c FROM documents;  SELECT count(*) INTO c2 FROM job_applications;
  EXECUTE 'RESET ROLE';
  PERFORM t.ok('poster cannot see identity documents', c = 0);
  PERFORM t.ok('poster can see applications to their own job', c2 = 1);
  EXECUTE 'SET LOCAL ROLE doogle_app';
  PERFORM set_config('app.user_id','00000000-0000-0000-0000-0000000000b3', true);
  SELECT count(*) INTO c FROM job_applications;  SELECT count(*) INTO c2 FROM messages;
  EXECUTE 'RESET ROLE';
  PERFORM t.ok('unrelated seeker cannot see others'' applications', c = 0);
  PERFORM t.ok('unrelated seeker cannot read others'' messages', c2 = 0);
END $$;
SELECT t.fails('seeker cannot post a listing as someone else', $$SET LOCAL ROLE doogle_app; SELECT set_config('app.user_id','00000000-0000-0000-0000-0000000000b1', true);
   INSERT INTO job_listings(poster_id,category_id,title,description,payment_structure,budget_max,province_id,lat_exact,lng_exact)
   VALUES ('00000000-0000-0000-0000-0000000000a1',1,'Impersonated listing','This should not be allowed because the poster is not the caller.','fixed',100,3,-26.1,28.05)$$);
RESET ROLE;
SELECT t.fails('public reader cannot read users', $$SET LOCAL ROLE doogle_public_reader; SELECT * FROM users$$);
RESET ROLE;
SELECT t.fails('public reader cannot read exact job coordinates', $$SET LOCAL ROLE doogle_public_reader; SELECT lat_exact FROM job_listings$$);
RESET ROLE;
DO $$ DECLARE c int; cols int; BEGIN
  EXECUTE 'SET LOCAL ROLE doogle_public_reader';
  SELECT count(*) INTO c FROM v_public_jobs;
  EXECUTE 'RESET ROLE';
  SELECT count(*) INTO cols FROM information_schema.columns WHERE table_name='v_public_jobs' AND column_name IN ('lat_exact','lng_exact','poster_id','exact_address_enc');
  PERFORM t.ok('public view lists open jobs only', c = 1);
  PERFORM t.ok('public view hides exact location and poster id', cols = 0);
END $$;
SELECT t.ok('public profile shows abbreviated name', (SELECT display_name FROM v_public_profiles WHERE user_id='00000000-0000-0000-0000-0000000000b1') = 'Thabo M.');

-- 9. Compliance additions
SELECT t.fails('active account requires 18+ confirmation', $$INSERT INTO users(email,mobile,password_hash,account_type,status,email_verified_at,mobile_verified_at) VALUES ('kid@test.local','+27820000099','h','job_seeker','active',now(),now())$$);
INSERT INTO documents(id,owner_id,kind,storage_key,mime_type,size_bytes) VALUES ('00000000-0000-0000-0000-00000000d003','00000000-0000-0000-0000-0000000000b2','identity','k/3','application/pdf',1000);
INSERT INTO verification_records(user_id,kind,state,document_id,reviewed_by,reviewed_at) VALUES ('00000000-0000-0000-0000-0000000000b2','identity','approved','00000000-0000-0000-0000-00000000d003','00000000-0000-0000-0000-0000000000c1',now());
SELECT t.ok('ID document is scheduled for deletion about 7 days after the decision', (SELECT delete_after BETWEEN now()+interval '6 days' AND now()+interval '8 days' FROM documents WHERE id='00000000-0000-0000-0000-00000000d003'));
UPDATE documents SET delete_after = now() - interval '1 day' WHERE id='00000000-0000-0000-0000-00000000d003';
SELECT count(*) AS purged FROM purge_expired_documents() \gset
SELECT t.ok('purge returns the storage key and marks the document deleted', :purged = 1 AND (SELECT deleted_at IS NOT NULL FROM documents WHERE id='00000000-0000-0000-0000-00000000d003'));
SELECT t.ok('placement records are kept for 3 years by default', (SELECT retain_days FROM retention_policies WHERE entity='placement_records') = 1095);
SELECT t.ok('both registrations start as launch blockers', (SELECT count(*) FROM v_launch_blockers) = 2);
DO $$ DECLARE c1 int; c2 int; c3 int; BEGIN
  EXECUTE 'SET LOCAL ROLE doogle_app';
  PERFORM set_config('app.user_id','00000000-0000-0000-0000-0000000000b1', true);  SELECT count(*) INTO c1 FROM v_placement_register;
  PERFORM set_config('app.user_id','00000000-0000-0000-0000-0000000000b3', true);  SELECT count(*) INTO c2 FROM v_placement_register;
  PERFORM set_config('app.user_id','00000000-0000-0000-0000-0000000000a1', true);  SELECT count(*) INTO c3 FROM v_placement_register;
  EXECUTE 'RESET ROLE';
  PERFORM t.ok('placement register: worker sees own placement', c1 = 1);
  PERFORM t.ok('placement register: unrelated seeker sees nothing', c2 = 0);
  PERFORM t.ok('placement register: poster sees own placements', c3 = 1);
END $$;
ROLLBACK;
