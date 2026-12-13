# Doogle database (PostgreSQL 15+)

A relational schema for the Doogle platform, built from sections 8, 12, 15, 18 and 22 of the project specification.

## Run it
    createdb doogle   # PostgreSQL 15 or newer
    DATABASE_URL=postgres://postgres@localhost/doogle ./migrate.sh --with-tests   # run tests on an empty DB only

Files: `migrations/001_schema.sql` tables and enums, `005_compliance.sql` adult confirmation, ID-document deletion, retention settings, placement register, `002_marketplace.sql` jobs, matching, messaging, ads, compliance,
`003_logic.sql` triggers, fraud scoring and matching engine, `004_security.sql` views, roles and row-level security,
`seeds/001_reference_data.sql` provinces, the 17 categories, starter skills and the 35/25/15/15/10 matching weights.

## What it already does (and is tested)
56 automated checks pass on PostgreSQL 16 (`tests/smoke_test.sql`):
- **Matching:** `match_job(job_id)` scores nearby verified seekers with the weighted model, stores the breakdown and plain-language reasons.
  `queue_match_notifications(job_id)` creates in-app notifications (email/SMS/WhatsApp only for users who opted in), skips repeats and caps per day.
  Weights and thresholds live in `matching_config` (editable by admin). No protected characteristics exist in the schema, so they cannot be used.
- **Fraud screening:** listings are risk-scored (upfront fees, requests for sensitive info, links, off-platform contact, unrealistic pay, brand-new poster).
  Risky listings go to `pending_review`; `moderate_listing()` requires a moderator role and writes a moderation record.
- **Rules enforced in the database:** poster must be an active, verified `job_poster`; paid/volunteer rules; one application per seeker; no applying to your own
  or closed jobs; reviews only after a completed job between the poster and an accepted worker, once each; message flags for links and payment requests; blocking.
- **Privacy:** exact coordinates are private (public listings show a ~1 km rounded location); `v_public_jobs` / `v_public_profiles` hide contact details;
  row-level security keeps documents, applications, messages and profiles to their owners; audit log and consent records are append-only.
- **Verification:** `v_user_verification` derives levels from approved records only. Nothing is verified automatically.

The integration test helper is `backend/tests/setup_test_db.sh`. It creates a uniquely named disposable database and temporary roles without changing a shared password or dropping an existing database. Source its exports in Bash/WSL, run the backend tests, then run `backend/tests/cleanup_test_db.sh` after test processes have exited. The database smoke test in `database/tests/smoke_test.sql` should also be run only against an empty disposable database.

## Compliance support (005) - starting points, to be confirmed by an attorney
- Accounts cannot become active without `adult_confirmed_at` (18+). Accounts for under-18s are not supported.
- Identity documents get `delete_after` (7 days after a decision, see `retention_policies`); a worker calls `purge_expired_documents()` and deletes each returned file from storage.
- `retention_policies` (placement records 3 years, marked unreviewed) and `v_placement_register` for the Employment Services Act records.
- `compliance_registrations` starts as not_registered for the agency registration and the POPIA Information Officer; `v_launch_blockers` lists what is still open.

## How the API must connect
Connect as a login role that is a member of `doogle_app` (not the table owner, or RLS is bypassed). In each transaction run:
`SELECT set_config('app.user_id','<uuid>',true)`; for admin users also `set_config('app.is_staff','on',true)` and `app.actor_role`;
for system workers (registration, notification sender) `set_config('app.is_system','on',true)`.
After a listing becomes published, a worker should call `match_job()` then `queue_match_notifications()`; call `expire_old_listings()` on a schedule.

## NOT done yet (needs building or your decisions)
- The backend API and the real login flow (password hashing with argon2id, sessions, rate limiting, CAPTCHA, 2FA) and wiring the designs to it.
- Providers and credentials: email, SMS/OTP, WhatsApp Business, identity verification, malware scanning, object storage for documents, hosting.
- Places data: only the 9 provinces are seeded. Municipalities, cities, towns and suburbs still need a data source.
- Data-retention periods and deletion jobs (POPIA), and a legal review, including whether Doogle must register as a private employment agency.
- Admin staff reading reported messages (deliberately not allowed yet; needs a controlled function), and review disputes.
- Matching uses plain latitude/longitude maths. It is fine for early scale; consider PostGIS later.
