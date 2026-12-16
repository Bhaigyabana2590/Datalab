# Infinity DataLab 1.4.1

Login-first CRM auditing, individual dashboards, saved workspaces, custom audit rules, Appointments and Sales Performance. This is the complete Node.js source folder, not a static demo.

## Deploy from GitHub

See [DEPLOYMENT.md](DEPLOYMENT.md) for GitHub upload, Supabase setup SQL, private environment variables, GoDaddy hosting and domain attachment. No production credentials are included. Do not serve the repository as static files. Use Node.js 22.13+ or 24.

- `app.js` — HTTP server, password/OTP sign-in, new account registration, session checks.
- `portal.html` — individual and admin dashboards with pending-registration approval/rejection.
- `private/index.html` — full Data Cleaning application.
- `home.html` — protected Appointments and Sales Performance.
- `workspace-api.js` — protected account and workspace endpoints.
- `storage-backend.js`, `supabase-store.js`, `store.js` — selectable Supabase or SQLite database.
- `supabase/setup.sql` — schema for fresh projects only; your Datalab project is already initialized.
- `.env.example` — configuration template with your project URL; set secret values in hosting settings.
- `.github/workflows/check.yml` — GitHub validation checks; no automatic production deployment.

## Local testing

Run `npm ci`, `npm run check`, `npm test`. Tests start an isolated local SQLite instance and use simulated email and Supabase REST responses. The Supabase adapter is not tested against a real project yet. Local SQLite setup is documented in [LOCAL_SQLITE_SETUP.md](LOCAL_SQLITE_SETUP.md). Older notes are in [LEGACY_README.md](LEGACY_README.md); deployment instructions in DEPLOYMENT.md take precedence. To run locally with SQLite use `npm run setup -- your-admin-email`, then `npm start`, and follow the setup output. To enable actual registration and OTP, configure a verified Resend sender and API key privately. Do not use test credentials or test mail preload in production.

## Scope and limitations

Server-side custom authentication (not Supabase Auth), optional Supabase PostgreSQL data storage, one application instance, no public registration access until email verification and admin approval. Supabase schema is initialized and database permissions verified; actual hosted API connectivity and email delivery require live verification. Sales/Appointment targets are browser-local. Shared editing, managed Auth migration, SQLite-to-Supabase migration, and production audit remain outstanding. See DEPLOYMENT.md for further details.
