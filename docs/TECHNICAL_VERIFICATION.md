# Doogle technical verification checklist

**Snapshot:** 14 December 2026
**Purpose:** Separate code-level wiring from checks that require a running application, database, provider accounts, or deployment.

## Current check results

| Area | Status | Evidence / remaining work |
| --- | --- | --- |
| Next.js user pages | **Connected in source; runtime not verified** | Auth, job search/details/apply, profile, poster dashboard, messages, notifications, privacy requests, support, and safety pages call matching API paths or are static guidance pages. |
| API proxy and session flow | **Configured in source; runtime not verified** | `web/next.config.mjs` rewrites `/api/*` to `API_URL`; API checks `ALLOWED_ORIGIN` and uses a SameSite session cookie. Start both services and test browser requests to confirm the configured values match. |
| Backend environment loading | **Configured in source; runtime not verified** | `npm run dev` and `npm start` now pass Node's `--env-file=.env` option. The local `.env` file is absent in this checkout, so neither command has been started here. |
| Staff UI | **Added in source; runtime not verified** | `/admin` is role-gated and calls the existing moderation, report, support-ticket, and analytics endpoints. Staff actions need a seeded staff account and database-backed end-to-end testing. |
| Support UI | **Added in source; runtime not verified** | `/support` submits requests and lists a signed-in user's requests. Staff status changes are in the admin screen; replies still happen outside the app. |
| Database schema and migrations | **Applied only to disposable local test databases** | Migrations 001–009 and seeds were applied successfully to fresh PostgreSQL 18 disposable databases during the focused test runs. Staging and production schema state remain unknown; no persistent deployment database was touched. |
| Database security and row-level access | **Focused local integration checks pass** | Tests confirm caller-set `app.is_system` and `app.is_staff` do not grant access, ordinary API credentials cannot mutate `user_roles` or MFA fields, user reads remain scoped, and only the separate `doogle_system` login gains system context. No staging runtime identity has been inspected. |
| Admin provisioning and MFA | **Implemented and verified locally; no account provisioned** | The one-time offline provisioner is restricted to `lebesethemba@yahoo.com`, audits the grant, and rejects the shared support address. Super-admin login requires replay-protected TOTP or a single-use recovery code; password reset does not bypass MFA. The integration account was created only in a disposable test DB. |
| Current API/web checks | **Passed locally** | Backend typecheck and 32 tests pass against disposable PostgreSQL 18. MFA/RLS unit and integration checks pass. Web typecheck and production build pass. `npm audit` reports zero vulnerabilities after upgrading Zod to 4.6.7. |
| Live application and deployment checks | **Not verified** | No staging or production deployment was inspected or changed. Provider delivery, hosting, TLS, backups, monitoring, and current database roles still require operator setup and staging verification. |
| Production integrations | **Not configured** | Real email is not implemented, real SMS has not been verified, Turnstile keys are absent, and no production hosting, TLS, monitoring, backups, or restore drill is configured. Email-based password recovery therefore needs a real provider before use. |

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
- Staging must be manually configured with separate API and system DB login secrets, `MFA_ENCRYPTION_KEY` (32 random bytes, 64 hex characters, also available to the provisioning operator), and real email delivery. The staging bootstrap refuses pending migrations unless `APPLY_STAGING_MIGRATIONS=true` is explicitly set.
- No admin account has been provisioned. The initial verified account and authenticator must be enrolled using `npm run provision:super-admin` with a dedicated `doogle_admin_provisioner` login. Store recovery codes securely. Never use `support@atlastechnologygroup.co.za` as admin login/recovery; Themba's personal address is `lebesethemba@yahoo.com`.

## Safe path to a verifiable local build

1. Create local `.env` and `.env.local` files from the examples. Keep real credentials out of chat, source control, and the project ZIP.
2. Provision a **new, disposable PostgreSQL test database** and dedicated temporary roles with `backend/tests/setup_test_db.sh` from Bash/WSL. Run `backend/tests/cleanup_test_db.sh` after test processes exit.
3. Install from lockfiles when npm registry access is available: run `npm ci` in `backend/` and `web/`.
4. Run backend and website type-check/build commands. Run API tests only against the isolated test database, and run database smoke tests against a disposable database.
5. Start both services and verify: health/readiness, register, receive and verify codes, login/logout, password reset, profile save, search/details, post/apply, poster decision, notification, messaging, report, support, privacy export/request, and staff moderation.
6. Repeat the critical workflows against a staging deployment with the real configured email/SMS and Turnstile providers, then test backup and restore before any public launch.
