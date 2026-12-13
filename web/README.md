# Doogle website (`web/`)

This folder contains the current Next.js website in `app/` and the older static HTML pages at its root. The current website uses the API through a same-origin `/api` proxy.

## Run the current Next.js website

Use two terminals. First, create `backend/.env` from `backend/.env.example`, set `DATABASE_URL` to your local PostgreSQL database, and generate an `OTP_SECRET` with `openssl rand -hex 32`. Then start the API:

```sh
cd backend
npm ci
npm run dev
```

The example backend config listens on port `4001` and allows the website at `http://localhost:4002`. In a second terminal:

```sh
cd web
npm ci
cp .env.example .env.local
npm run dev
```

Open `http://localhost:4002`. The Next app routes include `/`, `/jobs`, `/login`, `/register`, `/profile`, `/post`, `/dashboard`, `/messages`, `/forgot-password`, `/account/privacy`, `/safety`, `/support`, and `/admin` (staff roles only).

Signed-in users have a notification bell for new matched jobs, applications, accepted applications, and messages. It refreshes in the background while the tab is visible. Conversations are private to people linked by an application: posters start a conversation from an applicant in the dashboard, and both participants can continue it on `/messages`. Messages refresh while the page is open; this is in-app polling, not push notifications, SMS, or live socket delivery.

`/account/privacy` supports data export and submits human-reviewed correction/deletion/complaint requests. `/safety` provides user guidance; signed-in visitors can report a listing on its details page. Paid listings can include estimated hours. Configure `NEXT_PUBLIC_TURNSTILE_SITE_KEY` with the matching backend `TURNSTILE_SECRET` for login/signup bot protection. Registration asks separately for optional marketing and operational email/SMS consent.

## Run the older static pages

In development, the API also serves the legacy HTML site from its own port. With the API running, open `http://localhost:4001/find.html`. If using this legacy site, set `ALLOWED_ORIGIN` in `backend/.env` to exactly `http://localhost:4001` instead of the Next.js origin. The API deliberately does not serve those legacy forms in production because they do not include the configured Turnstile widget; serve the modern Next.js app as the public site.

`ALLOWED_ORIGIN` must exactly match the browser address (scheme, host and port) for sign-in and registration.

## Legacy pages (connected to the API)
| File | Design | API calls |
| --- | --- | --- |
| `register.html` | Register.dc.html | GET /reference, POST /auth/register, /auth/verify, /auth/resend |
| `login.html` | Login.dc.html | POST /auth/login, GET /me |
| `find.html` | Find.dc.html | GET /reference, GET /jobs, GET /me, GET /me/matches |
| `job.html?id=…` | Job.dc.html | GET /jobs/:id, GET /me, GET /me/matches, POST /jobs/:id/apply |

Shared: `css/doogle.css` (styles from the designs), `js/doogle.js` (API wrapper, header, formatting, location helper).

## Rules these pages follow (the server enforces them with a Content-Security-Policy)
- No inline `<script>`, no `onclick=` style handlers, no `javascript:` links. Scripts are separate `.js` files.
- All data from the API is put on the page with `textContent`, never `innerHTML`, so a job title or description can never run code.
- Only same-site page names are accepted in `?next=` after login (no open redirect).
- `backend/tests/web.test.ts` checks these rules and runs without a database.

## Differences from the designs (on purpose)
- **Registration:** the single "I accept" box is split in two because the API records them separately: "I am 18 or older" and "I accept Terms and Privacy". A province picker replaces the free-text Location (the API takes a province id). An optional "use my location" button sends coordinates, which the matching engine needs. A verify-codes step was added, because the account stays inactive until both codes are entered.
- **Login:** no "Keep me signed in" (sessions are always 7 days); account recovery is at `/forgot-password`.
- **Find:** "Where?" is a province list (the API cannot search by suburb text yet). Distance works only after "Use my location". Left out because the API has no matching parameter: payment type, start date, verified-posters-only, matches-my-skills. The sponsored card is left out because there is no ads backend.
- **Job:** no poster name or review count, because the public listing deliberately does not contain them. No "Save job" (no endpoint).

## Known limits
- **Location needs https or localhost.** Browsers refuse geolocation on plain `http://<ip>`. Over plain http, distance filtering and registration location are switched off and the pages say so.
- The Turnstile widget appears only when a site key is configured. Use matching production keys and domain; see `../docs/PRODUCTION_OPERATIONS.md`.
- No email/SMS alert delivery, operational-preference editor, account deletion executor, retention scheduler, emergency report paging or staff support reply thread yet. Privacy Policy and Terms remain drafts.
- The Terms and Privacy Policy are named in the registration form but not linked: the only copies are drafts in `docs/legal/`, and should not be published until completed and approved.
