# Integrations and what still needs to be configured

Doogle will not host user email. Users sign up with their own addresses; Doogle only needs to SEND transactional messages (codes, alerts).

| Need | Status in code | Decision / action needed |
|---|---|---|
| Transactional email sender | Interface only (`Notifier.sendEmail`); dev console stub | Choose a provider and add an adapter; set SPF/DKIM/DMARC on your sending domain |
| SMS / one-time codes | **BulkSMS adapter written** (`backend/src/bulksms.ts`); tested only against a simulated server, never against the real service | Put `BULKSMS_TOKEN_ID` and `BULKSMS_TOKEN_SECRET` in the server's private `.env`, then send one real test message |
| WhatsApp Business | Not built | Optional; needs Meta-approved Business account and templates |
| Bot protection | Server verification and modern Next.js login/signup widgets implemented | Create a Turnstile site for the production domain; set `TURNSTILE_SECRET` privately and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` at web build time; verify challenge and failure behavior in staging |
| Identity verification | Not built (database ready: `verification_records`) | Choose a provider; confirm POPIA treatment of ID numbers and any biometrics (special personal information) |
| Document storage | Not built (database ready: `documents`) | S3-compatible private bucket, signed time-limited links, malware scanning (for example ClamAV) |
| PostgreSQL (self-managed, by you) | Schema and tests ready | PostgreSQL 15+, TLS, firewall, encrypted disk, automated off-server backups with restore tests, a non-owner `doogle_api` login role |
| Hosting and HTTPS | Not built | Reverse proxy with TLS; set `trust proxy`; keep data in South Africa where possible (POPIA section 72) |
| Monitoring and error logging | Not built | Choose tools; do not log personal data |
| Legal registrations | Tracked in `compliance_registrations` | Employment agency registration (if required), POPIA Information Officer: see docs/legal |

## Suggested providers (researched 25 Nov 2026; confirm prices and terms yourself)
- **Email:** Amazon SES, Africa (Cape Town) region. Pay-as-you-go (about $0.10 per 1,000 emails). SMTP is not available in Cape Town, so use the HTTPS API. Verify your sending domain (SPF, DKIM, DMARC) and request production access.
- **SMS:** BulkSMS or SMSPortal (South African, billed in rand; roughly R0.18-R0.30 per SMS in recent comparisons). BulkSMS is a WASPA member. Custom sender names are not available in South Africa. Cost note: one SMS per new user plus resends.
- **Not researched:** WhatsApp Business, ID verification providers, malware scanning, object storage.

## Connecting BulkSMS (done by you, on your server)
1. In your BulkSMS account, create an API token (a token ID and a secret). Use a token, not your account password.
2. On the server, copy `backend/.env.example` to `backend/.env` and fill in `BULKSMS_TOKEN_ID` and `BULKSMS_TOKEN_SECRET`. Never paste them into chat, commit them, or put them in website code.
3. Start the API. The log should say "BulkSMS enabled". Register a test account with your own number and check the code arrives.
4. If a send fails, registration still succeeds and the response says `deliveryFailed: true`, so the app can offer "resend code".
