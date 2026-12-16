# Infinity DataLab 1.4.0 | GitHub → Supabase → GoDaddy

## 1. Upload the repository

Extract the ZIP. In the existing GitHub repo `bhaigyabanibs-lab/unique-biscochitos-ce2484`, create a new branch `datalab-auth-supabase` from main. Upload the CONTENTS of this folder at the repository root (including hidden `.github`, `.gitignore` and `.env.example` files). GitHub web upload may not include hidden files: Git CLI or GitHub Desktop is recommended. Remove obsolete static `index.html`, `Netlify.toml` / `netlify.toml`, `_redirects` and other legacy deployment files from the new branch only. Do NOT replace the live main branch or static publish directory yet. Make the source repository private. Do not publish `private/`, `home.html` or any HTML directly using static hosting; these are server templates, not standalone public pages.

CI runs the syntax checks and local/mock tests on Node 22 and 24. It does not publish or require any production secrets. A host must run `npm start` and serve the HTTP app, not a static directory. The old Netlify or GitHub Pages connection cannot serve this Node server as-is. Repoint any existing static connection only after the authenticated Node deployment is tested; otherwise it can bypass the login UI.

## 2. Supabase (server database)

Create a dedicated project in https://supabase.com/dashboard. Open SQL Editor, paste `supabase/setup.sql`, and run. It creates `datalab_users`, `datalab_workspaces`, and `datalab_activity`. RLS is enabled and no browser roles are granted access. Keep the Data API enabled with public schema exposed for the server; only service_role can access these tables. In the project's API settings copy the Project URL and a **secret** (`sb_secret_...`) API key. Use hosting secrets, never the browser or GitHub. Legacy service_role key is also supported using `SUPABASE_SERVICE_ROLE_KEY` instead of `SUPABASE_SECRET_KEY`; prefer the new secret key. The secret bypasses RLS, so server-side role and owner checks are essential. Review grants and Supabase security advisors before production.

This release uses the existing custom server authentication (scrypt hashes, Resend email OTP, in-memory sessions) with Supabase PostgreSQL storage. It does NOT use Supabase Auth's managed identity accounts, SMTP, Auth user list or Storage buckets. All data is in the three tables, with workspace snapshots encrypted before transfer. Names, account emails, company names, workspace metadata and activity are not application-encrypted; treat them as confidential. Sales/Appointment targets still use account-scoped browser storage. One Node instance only; in-memory login sessions, rate limits and pending email verification codes reset on process restart. Verified pending accounts and saved projects persist in Supabase. Use a separate project for staging if testing with live data; ideally test with fake datasets only.

## 3. GoDaddy Node.js Hosting

In the GoDaddy Hosting dashboard, create a Node.js app and use GitHub as the source; select the new branch, not main. Verify the plan supports Node.js and a custom domain. Use Node.js 22.13+ (or 24), root `package.json`, `npm ci`, and `npm start` (entry `app.js`). No build command required. Leave PORT to hosting. The app binds to `0.0.0.0` unless explicitly configured otherwise. Never enable `DATALAB_LOCAL_HTTP` in hosted production. Set the variables below in the hosting app's private environment/secrets settings (not a committed .env file). Set the preview HTTPS hostname as `DATALAB_ORIGIN` initially; later change it to the live origin, or allow both exact origins via `DATALAB_EXTRA_ORIGINS`. Do not use wildcard origins.

| Setting | Value |
|---|---|
| DATALAB_STORAGE | supabase |
| SUPABASE_URL | Project URL from Supabase |
| SUPABASE_SECRET_KEY | Secret API key, server-only |
| DATALAB_USERNAME | Your chosen administrator email |
| DATALAB_ADMIN_PASSWORD | Strong unique password (12–256 chars) |
| DATALAB_DATA_KEY | Random 64-character hexadecimal encryption key |
| DATALAB_ORIGIN | Exact HTTPS preview URL or https://infinitydatalab.com |
| DATALAB_EXTRA_ORIGINS | Optional comma-separated exact HTTPS origins |
| RESEND_API_KEY | Private Resend API key |
| DATALAB_OTP_FROM | Sender from a verified Resend domain |

Generate the encryption key locally: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Store it securely and back it up separately from the DB. Replacing it makes existing workspace contents unreadable. Admin password can instead be provided using `DATALAB_PASSWORD_HASH` (existing hash takes precedence). Existing admin email must not collide with a reviewer account. `npm run setup` is a LOCAL SQLite setup helper only. The server creates the first configured admin at startup after validating settings; other admins are not self-registerable. Registration is unavailable until email delivery is configured. No real credentials are included.

## 4. Verify before publish

1. GET `/healthz` returns 200 after successful database initialization.
2. Open `/`: login appears, unauthenticated dashboard/report/API requests are rejected.
3. Create an account using a test work email; verify the actual email code. Before admin approval both login methods must fail. Approve under Admin Dashboard and sign in.
4. Upload a synthetic CRM CSV, enable saving, check/edit records, sign out and resume. Restart the host and verify saved progress survives (sessions must be recreated).
5. Make a second reviewer, verify it cannot read/edit the first reviewer's workspace, and cannot access admin. Confirm rejected and disabled accounts cannot sign in. Check Supabase tables directly for encrypted snapshot content and permissions. Test actual email delivery, payload limits and browser/mobile experience.
6. Back up data/key, verify restore, complete security and privacy review and decide retention before uploading actual CRM customer data. Recognized payment data is redacted, but detection is not a guarantee: never upload card numbers, CVV or other payment credentials. Server stores snapshots only after the user enables server saving.

## 5. Connect the domain

In GoDaddy Node.js Hosting, publish the tested app and attach `infinitydatalab.com`. Follow the exact DNS records the host provides; do not guess IPs or CNAME values. Remove outdated Netlify forwarding/redirect records only after verifying the replacement and preserve unrelated MX/TXT email records. Add www if required and use HTTPS; match the origin setting and canonical redirect. Test the domain, OTP, cookies and autosave again. Then make the chosen GitHub branch the deployment source and merge to main only if appropriate. DNS and hosting changes must be performed by an authorized account owner.

## Existing SQLite data

This is a new database backend, not an automated migration. If an existing SQLite deployment already has accounts/workspaces, back up the SQLite database (including WAL safely via SQLite backup) and DATALAB_DATA_KEY, then arrange a verified migration before switching storage. Do not assume saved data will automatically appear in Supabase. Keep the previous branch and database until migration is verified. The same AES-GCM format is retained, but no importer is provided.

## References

- Supabase API keys: https://supabase.com/docs/guides/getting-started/api-keys
- Supabase Data API: https://supabase.com/docs/guides/api
- GoDaddy GitHub sync: https://www.godaddy.com/en-uk/help/sync-my-app-to-github-using-node-js-hosting-43135
- GoDaddy Node.js hosting: https://www.godaddy.com/en-in/hosting/nodejs
