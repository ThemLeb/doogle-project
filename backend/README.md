# Doogle backend (Node.js 20+, TypeScript, Express, PostgreSQL)

## Run
    npm install
    cp .env.example .env            # fill in OTP_SECRET (openssl rand -hex 32); dev/start load it using Node's --env-file option
    # database: see ../database/README.md, then create separate API/system logins (db/dev_roles.sql, use different random passwords)
    npm run dev
    # In Bash/WSL: create an isolated database, run tests, then clean it up.
    source <(bash ./tests/setup_test_db.sh)
    npm test
    bash ./tests/cleanup_test_db.sh

## Historical verification status

The 40-test result below was recorded against PostgreSQL 16 on 8 Dec 2026. It does not cover the 12–13 Dec UI/API changes, and this checkout has not been re-built or re-tested since those changes.

## What was covered by those earlier tests (40 tests pass against a real PostgreSQL 16: 17 API integration, 16 community/admin, 2 BulkSMS adapter, 4 SMSPortal adapter, 1 delivery-failure)
Register (18+ confirmation, terms/privacy consent records, strong password, CAPTCHA hook), email + mobile one-time codes (hashed, expiring, attempt-limited),
login with lockout after 5 failures, suspicious-new-network alert, secure cookie sessions (stored hashed), logout / logout-all, password reset,
profile and preferences, job posting with automatic fraud screening and moderator queue, public job search (approximate locations only),
automatic matching and in-app notifications on publish, applications, applicant lists without contact details, shortlist/accept/decline,
admin review queue and moderation, in-app messaging (started by the poster from a real application, scam-pattern flagging, rate limited), blocking,
reports, job completion and reviews (completed jobs only), support tickets, your-data export and correction/deletion/complaint requests,
and staff screens for users (suspend/restore), reports, support tickets, audit log and analytics. Row-level security requires non-owner API and system logins; app/system context is set by `src/db.ts`, while system authority is verified against PostgreSQL role membership.

## Website
The backend serves legacy `../web` HTML/JS only in development/test, so no CORS is configured or needed for the same-origin API. Production should serve the modern Next.js app and proxy `/api/*` to the API. Legacy forms are disabled in production because they do not render the configured Turnstile widget. Helmet's default CSP applies; `upgrade-insecure-requests` is removed outside production. `WEB_DIR` can override the static folder in development. `tests/web.test.ts` covers the legacy static routes and needs no database.

## Endpoints
Auth: POST /auth/register, /verify, /resend, /login, /logout, /logout-all, /password-reset/request, /password-reset/confirm
Me: GET /me, PUT /me/profile, GET /me/matches, /me/applications, /me/notifications, POST /me/notifications/:id/read
Jobs: POST /jobs, POST /jobs/:id/publish, GET /jobs, GET /jobs/:id, POST /jobs/:id/apply, POST /applications/:id/withdraw
Poster: GET /my/jobs, GET /my/jobs/:id/applications, PATCH /applications/:id
Admin: GET /admin/review-queue, POST /admin/listings/:id/moderate
Reference lists: GET /reference (provinces, categories, skills; public)
Messaging: POST /conversations (poster, from an application), GET /conversations, GET + POST /conversations/:id/messages
Safety: GET /blocks, PUT + DELETE /blocks/:userId, POST /reports
Reviews: POST /my/jobs/:id/complete, POST /jobs/:id/reviews, GET /users/:id/ratings
Support and your data: POST /support (logged in or out), GET /me/support, GET /me/export, POST + GET /me/data-requests
Staff: GET /admin/users, POST /admin/users/:id/status, GET + PATCH /admin/reports, GET + PATCH /admin/support-tickets, GET /admin/audit-log, GET /admin/analytics
Staff access is by admin role (see src/app.ts); opening user lists and ticket lists is itself written to the audit log.

SMS: BulkSMS adapter (`src/bulksms.ts`) is wired in when `BULKSMS_TOKEN_ID` and `BULKSMS_TOKEN_SECRET` are set; verified only with a simulated server.

## Admin MFA and provisioning

Super-admin sign-in requires a password plus a replay-protected TOTP code, or one single-use recovery code. Email password recovery uses the admin account's personal email (`lebesethemba@yahoo.com`) but never disables or replaces MFA. Recovery codes are issued once and stored only as hashes. The admin security page can rotate codes or re-enroll TOTP after a recent MFA-backed super-admin session; a lost authenticator requires a saved recovery code first.

The only bootstrap grant is `npm run provision:super-admin`, an operator-run command using `ADMIN_PROVISIONING_DATABASE_URL` for a login in `doogle_admin_provisioner` only (not `doogle_app`). It accepts only the personal admin address, displays a TOTP secret for authenticator setup, verifies a live code, then calls a narrowly scoped SQL function that grants the initial `super_admin` and records the grant. It never creates passwords or assigns roles through an HTTP route. Do not run against staging until the exact action has been reviewed and approved.

## Try it by hand
Start the server with `npm run dev 2>&1 | tee ~/doogle-server.log`, then in a second window run `bash scripts/live-check.sh`. It registers a seeker and a poster, verifies both with the dev codes, posts a job and lists it.

## NOT built yet (do not treat as working)
Document upload with malware scanning and signed downloads; sending of queued email/SMS/WhatsApp notifications (only in-app notifications are delivered);
staff endpoints to review identity/qualification verifications; ad and sponsorship endpoints and a separate organisation/sponsor login (the sponsor portal design has no backend yet);
actually carrying out account deletion/anonymisation and the retention/purge scheduler (deletion requests are only recorded for a person to handle);
staff review of reported messages (staff cannot read messages today, so a report about a message carries only its id) and a way to dispute or remove a review (the database supports it, no endpoint yet);
automatic alerts to staff for emergency reports; support tickets have no reply thread (staff reply by email outside the system); matching-engine admin screens. Real email, SMS and ID-verification providers are not connected
(see ../docs/INTEGRATIONS.md); the server refuses to start in production until they are. Behind a reverse proxy, set Express `trust proxy` so client IPs are correct.
In-memory rate limits suit one server; use a shared store if you run several. Set `TRUST_PROXY_HOPS` to the exact trusted proxy count behind a reverse proxy. `/health` is liveness; `/ready` checks database connectivity.

The modern Next.js login and registration pages include Turnstile when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is configured; matching server validation uses the private `TURNSTILE_SECRET`. Signup records operational email/SMS consent only when explicitly selected; outbound job alerts are not yet sent. Password reset has a user page at `/forgot-password`.
