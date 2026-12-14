# Production operations and release checklist

This is a deployment preparation guide. A real deployment is not configured by this source folder alone.

## Before exposing the service

1. Choose a supported host and South African data location where practical. Put the Next.js site behind HTTPS and proxy `/api/*` privately to the API. Do not expose PostgreSQL to the public internet.
2. Create distinct PostgreSQL runtime logins: the API login is a member of `doogle_app`; the system login is a member of `doogle_system`. Neither may own tables or be superuser, create roles/databases, or bypass RLS. The API login must not be a member of `doogle_system`. Apply migrations once using a separately controlled migration role, not a runtime login.
3. Set private secrets in the host secret store: `DATABASE_URL`, distinct `SYSTEM_DATABASE_URL`, `OTP_SECRET` (at least 32 random characters), `MFA_ENCRYPTION_KEY` (32 random bytes / 64 hex characters), `TURNSTILE_SECRET`, and chosen SMS/email credentials. Never put private keys in `web/.env*`, source control, images, or logs. Set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` at web build time.
4. Set `NODE_ENV=production`, `ALLOWED_ORIGIN` to the exact public origin, `API_URL` to the private API address, and `TRUST_PROXY_HOPS` to the actual number of trusted proxies. Do not trust arbitrary forwarded IP headers.
5. Use a real email adapter and deliverability-tested SMS account. The current server intentionally refuses to start in production because email is not connected. SMS credentials alone do not make signup/recovery operational.
6. Configure persistent, encrypted off-site backups and alert on backup failure. Example database dump (store the file only in an access-controlled encrypted backup destination):

   ```sh
   umask 077
   pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl --file="doogle-$(date -u +%Y%m%dT%H%M%SZ).dump"
   ```

7. Test restores into a separate temporary database before launch and periodically afterwards. Never validate a restore by overwriting production. Include uploaded-file storage and encryption keys in the backup/restore plan if those are introduced.
8. Add external uptime monitoring for `/health` and database readiness monitoring for `/ready`; alert on errors, disk/connection pressure, queue backlog, failed delivery, and report backlog. `/health` is liveness only; `/ready` performs `SELECT 1`.
9. Use a shared rate-limit store if running multiple API instances. Configure process supervision, log rotation, dependency/security update review, incident contacts, and a rollback procedure.
10. Run account creation, email/SMS verification, sign-in, password reset, posting, applying, acceptance, messaging, notification, report, export, and support flows against staging with real-like test providers. Confirm accessibility and mobile layouts.
11. Use `support@atlastechnologygroup.co.za` as Doogle's public contact address. Admin login and recovery must use Themba's personal address `lebesethemba@yahoo.com`; do not use the shared support mailbox for either purpose.
12. After an owner reviews and explicitly authorizes the exact staging migration set, apply migrations there with a dedicated migration login. Then create a separate non-login `doogle_admin_provisioner` member login, available only to the authorized operator. After a verified active personal account exists and staging mail delivery is configured, the operator may run `npm run provision:super-admin` interactively, enroll an authenticator, verify the live TOTP, and store the one-time recovery codes offline. The command does not use the app or system login. Do not run it until the exact staging action has been reviewed and approved. Never perform this setup on production under this change.

## Explicit launch blockers in this source tree

- No production email adapter, real provider credentials, verified sending domain, or delivery monitoring.
- Turnstile UI and server validation are present, but real site and secret keys/domain configuration must be supplied. The server-side verification call is mandatory; see [Cloudflare's integration guide](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/).
- No production host, TLS certificate, database instance/role, backups, restore drill, monitoring, or incident on-call path is provisioned here.
- Deletion requests are queued for a person; no deletion/anonymization or retention scheduler is implemented.
- Emergency reports do not page staff; reports and support tickets need staffed queues and response targets.
- Draft Terms and Privacy Policy contain placeholders and require the business owner to complete names/contacts/data flows and obtain the requested professional review before publication.
- Worker-law applicability, pay, and listing safeguards must be confirmed for Doogle's actual operating model. The app provides a disclosure reminder only; it does not calculate or guarantee legal wage compliance.
- Migrations 008 and 009 have passed disposable local PostgreSQL checks only. No staging or production migration was applied, and no deployed admin account was provisioned. Staging remains unverified until an owner authorizes the exact pending migration list and operators verify the resulting roles, secret configuration, email delivery, MFA enrollment, and audit records. The staging bootstrap refuses pending migrations unless `APPLY_STAGING_MIGRATIONS=true` is deliberately set; that setting must only be used for an approved staging action. Never run these migrations or provision an account in production under this change.
- If Themba loses both the authenticator and all recovery codes, there is no self-service MFA reset. Recovery requires a separately reviewed operator process; the personal email can recover the password but does not bypass MFA.
