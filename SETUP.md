# Run the Doogle website locally

The current Next.js website and API run in separate terminals so they do not compete for the same port.

## One-time setup

1. Install Node.js 20+ and PostgreSQL 15+.
2. Create a disposable local PostgreSQL database and apply the SQL migrations in `database/` there only. Create the separate API and system login roles described in `backend/db/dev_roles.sql`; use different random passwords. Do not use this setup procedure against staging or production.
3. Copy `backend/.env.example` to `backend/.env`. Set `DATABASE_URL` and `SYSTEM_DATABASE_URL` to their respective roles; generate `OTP_SECRET` and `MFA_ENCRYPTION_KEY` with `openssl rand -hex 32`. Keep all real provider and database credentials private.
4. Copy `web/.env.example` to `web/.env.local`.

## Start the app

Terminal 1:

```sh
cd backend
npm ci
npm run dev
```

Terminal 2:

```sh
cd web
npm ci
npm run dev
```

Open `http://localhost:4002`. The API listens on `http://localhost:4001`; the sample environment files configure the website proxy and allowed origin for these ports.

The older static HTML pages are also available from the API during development at `http://localhost:4001/find.html`. If you use those pages, change `ALLOWED_ORIGIN` in `backend/.env` to `http://localhost:4001` and restart the API. They are disabled in production; production should serve the modern Next.js pages, which include the optional Turnstile widgets.

For registration, SMS/email codes appear in the development server output when development console delivery is enabled. The production SMS/email provider setup is separate. See [web/README.md](web/README.md) and [backend/README.md](backend/README.md) for details.

Production preparation is tracked in [docs/PRODUCTION_OPERATIONS.md](docs/PRODUCTION_OPERATIONS.md). Privacy data flows and procedures are in [docs/PRIVACY_OPERATIONS_WORKSHEET.md](docs/PRIVACY_OPERATIONS_WORKSHEET.md). Both require completion before public launch.

Current technical verification and missing feature work are tracked in [docs/TECHNICAL_VERIFICATION.md](docs/TECHNICAL_VERIFICATION.md). Backend integration tests use a disposable test database; see `backend/README.md` for the safe setup and cleanup commands.

