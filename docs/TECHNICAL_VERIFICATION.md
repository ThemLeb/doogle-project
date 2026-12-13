# Doogle technical verification checklist

**Snapshot:** 13 December 2026  
**Purpose:** Separate code-level wiring from checks that require a running application, database, provider accounts, or deployment.

## Current check results

| Area | Status | Evidence / remaining work |
| --- | --- | --- |
| Next.js user pages | **Connected in source; runtime not verified** | Auth, job search/details/apply, profile, poster dashboard, messages, notifications, privacy requests, support, and safety pages call matching API paths or are static guidance pages. |
| API proxy and session flow | **Configured in source; runtime not verified** | `web/next.config.mjs` rewrites `/api/*` to `API_URL`; API checks `ALLOWED_ORIGIN` and uses a SameSite session cookie. Start both services and test browser requests to confirm the configured values match. |
| Backend environment loading | **Configured in source; runtime not verified** | `npm run dev` and `npm start` now pass Node's `--env-file=.env` option. The local `.env` file is absent in this checkout, so neither command has been started here. |
| Staff UI | **Added in source; runtime not verified** | `/admin` is role-gated and calls the existing moderation, report, support-ticket, and analytics endpoints. Staff actions need a seeded staff account and database-backed end-to-end testing. |
| Support UI | **Added in source; runtime not verified** | `/support` submits requests and lists a signed-in user's requests. Staff status changes are in the admin screen; replies still happen outside the app. |
| Database schema and migrations | **Present; current database state unknown** | Five migrations and reference seeds exist. No database process answered on port 5432 during this check, and there is no `backend/.env` in this checkout. Do not assume a schema was applied or that its data is correct. |
| Database security and row-level access | **Designed in code/SQL; live behavior not verified** | RLS, non-owner API role, public-safe views, and transaction context are implemented. Verify with a real PostgreSQL instance and tests under both normal and staff accounts. |
| Current API/web build | **Not verified** | `node_modules` is absent. Installing locked dependencies previously failed because `registry.npmjs.org` could not be resolved. The new support/admin UI and production static-route change have not been type-checked or built. |
| Existing automated tests | **Historical result only** | The README records 40 backend tests passing against PostgreSQL 16 on 8 Dec 2026. Those results predate recent changes and do not establish current correctness. |
| Live application checks | **Unavailable in this workspace** | No process responded on ports 3000, 4001, 4002, or 5432. The former test setup script was found to drop a fixed database and change the cluster-wide `postgres` password. It has now been replaced with helpers that create a unique disposable test database and temporary roles; those scripts still need a run in WSL against a local PostgreSQL instance. |
| Production integrations | **Not configured** | Real email is not implemented, real SMS has not been verified, Turnstile keys are absent, and no production hosting, TLS, monitoring, backups, or restore drill is configured. |

## Page and API map

- **Registration and login:** `/auth/register`, `/auth/verify`, `/auth/resend`, `/auth/login`, `/auth/logout`; password recovery uses `/auth/password-reset/request` and `/auth/password-reset/confirm`.
- **Jobs and applications:** `/jobs`, `/jobs/:id`, `/jobs/:id/apply`, `/jobs` creation for posters, `/my/jobs`, `/my/jobs/:id/applications`, and `/applications/:id` status changes.
- **Profiles and dashboard:** `/me`, `/me/profile`, `/me/matches`, `/me/applications`, `/me/notifications`, plus poster job and applicant endpoints.
- **Chat and safety:** `/conversations`, `/conversations/:id/messages`, `/blocks`, `/reports`, and `/support`.
- **Privacy:** `/me/export`, `/me/data-requests`, and `/me/support`.
- **Staff:** review queue and moderation, report status, support-ticket status, user management, audit log, and analytics endpoints. The UI currently covers listing review, reports, support status, and analytics; it does not cover every staff endpoint.

## Known missing technical features

- Separate sponsor/advertiser portal and ad/sponsor APIs.
- Staff user search/suspend screens, verification review screens, matching configuration screens, and a message-report investigation workflow with carefully controlled access.
- In-app support reply thread; staff currently must reply using an external support channel.
- Email adapter and queued delivery of job/application alerts; notifications in the site are in-app polling only.
- A user-facing editor for email/SMS preferences, account deletion execution, and scheduled retention cleanup.
- Production ID verification, secure document storage, malware scanning, and delivery/monitoring of provider webhooks.
- The current terms and privacy documents are drafts. They are not linked as approved public policies.

## Safe path to a verifiable local build

1. Create local `.env` and `.env.local` files from the examples. Keep real credentials out of chat, source control, and the project ZIP.
2. Provision a **new, disposable PostgreSQL test database** and dedicated temporary roles with `backend/tests/setup_test_db.sh` from Bash/WSL. Run `backend/tests/cleanup_test_db.sh` after test processes exit.
3. Install from lockfiles when npm registry access is available: run `npm ci` in `backend/` and `web/`.
4. Run backend and website type-check/build commands. Run API tests only against the isolated test database, and run database smoke tests against a disposable database.
5. Start both services and verify: health/readiness, register, receive and verify codes, login/logout, password reset, profile save, search/details, post/apply, poster decision, notification, messaging, report, support, privacy export/request, and staff moderation.
6. Repeat the critical workflows against a staging deployment with the real configured email/SMS and Turnstile providers, then test backup and restore before any public launch.
