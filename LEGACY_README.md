# Infinity DataLab — Personal Dashboard Edition

## Deploy (Node.js 22.13+)

This is a full Node.js release, based on the previous password + email OTP edition, with persistent individual accounts, private Data Cleaning projects and an admin dashboard. No npm dependencies; uses Node's built-in `node:sqlite` (experimental in Node 22). Use Node.js 22.13 or newer. Do not serve the application directory as a static document root. Use HTTPS and route all requests to `app.js`; keep `private/` and the database inaccessible to the web server. All three workflows require sign-in. The authenticated personal dashboard provides independent Appointments and Sales Performance tools.

1. Extract the ZIP into the Node.js application directory. Startup file `app.js`; start command `npm start`; build command none. `npm ci` optional. Choose a **persistent volume** outside the public web root. Storage must survive redeployments and restarts. Do not deploy this edition on static-only hosting or serverless/ephemeral disks. Run one Node instance.
2. Choose a unique administrator username (preferably a work email), and a strong password of at least 12 characters. Generate the hash from a terminal:

   ```bash
   read -rs -p 'Choose password: ' PW; echo
   printf '%s' "$PW" | node setup-password.js
   unset PW
   ```

3. Generate an independent 32-byte encryption key: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep this secret and securely back it up. Losing the key makes saved CRM snapshots unreadable. Never use a sample/default key.
4. Configure the following environment variables in the hosting control panel, not in source files or GitHub:

| Variable | Purpose |
|---|---|
| `DATALAB_USERNAME` | Administrator username/email; keep stable across deployments |
| `DATALAB_PASSWORD_HASH` | Generated `scrypt:...` hash |
| `DATALAB_ADMIN_NAME` | Optional administrator display name |
| `DATALAB_DATA_KEY` | 64-character hexadecimal encryption key |
| `DATALAB_DATA_DIR` | Absolute writable path on persistent disk, outside public web root |
| `DATALAB_ORIGIN` | Exact HTTPS origin (e.g. `https://infinitydatalab.com`, no trailing slash) |
| `PORT` | Provided by hosting provider |
| `RESEND_API_KEY` | Optional private email sending API key |
| `DATALAB_OTP_FROM` | Optional verified Resend sender address |
| `DATALAB_OTP_EMAILS` | Optional comma-separated initial reviewer email addresses; bootstrapped once per address |

If `DATALAB_DATA_DIR` is omitted, the database is stored in `storage/` next to app.js. This default is only suitable if that directory is private and persistent. Back up the entire SQLite database consistently using a SQLite backup mechanism or stop the server before copying its database files (including WAL files if present). Keep encrypted backups and the key separately. Restore with the same key. Set restrictive filesystem permissions; avoid shared/public web roots. The startup requires valid administrator credentials and encryption key. Do not change administrator username casually: a new username creates an additional administrator account, not a rename. The environment-configured admin password overrides the stored hash for that account; rotate it in the hosting settings and restart to invalidate sessions.

## Email OTP

Use the existing Resend email integration. Verify a sender domain in Resend, create a private sending key, set `RESEND_API_KEY` and `DATALAB_OTP_FROM` and optionally `DATALAB_OTP_EMAILS` (initial users). OTP works for active registered email addresses, including an email-based administrator. Add additional accounts in the admin dashboard; there is no public signup. Removing an address from the bootstrap list does not disable a registered account: disable that account in the admin dashboard. OTP codes expire after five minutes, are single-use, have five incorrect attempts, and at least 60 seconds between sends; rate limits and sessions are process-local. OTP is an alternative sign-in method, not MFA. Email delivery requires real provider credentials and an outbound network connection. Do not include credentials in a ZIP or GitHub. Hosted delivery is unverified.

## User workflow

- Open the domain → password or Email OTP → My Dashboard. Choose Data Cleaning (new or resume), Appointments, or Sales Performance. Reviewers see only their own saved workspaces; the admin tab is available only to the administrator.
- New workspace → upload a CSV or Excel file. The existing audit workflow remains unchanged. The save panel allows naming the workspace and explicitly enabling server saving. Without enabling it, the data stays in the browser as before.
- After consent, the first save creates a private project and further completed edits/checks/rule changes auto-save (short debounce and 2.5-second polling). “Saved” means the server acknowledged the snapshot. “Save now” forces a save. “My workspaces” and sign-out attempt a final save; a warning appears if changes remain unsaved. On network failure, keep the page open and export your data; no offline durable queue is provided. Closing the tab before an acknowledged save can lose recent changes.
- Resume restores original sanitized source rows, working rows, stable record IDs, checked records, pair decisions, notes/history, field edits and undo, verification entries, custom applied/draft rules, date settings, last view and selected review record. Audit flags are recalculated rather than stored as stale derived results. Unsaved input inside unfinished forms is not restored. Some UI filters are reset.
- To replace the uploaded file, return to My Workspaces and create a new project. Archive or restore projects; delete only when you no longer need them. A revision check rejects stale saves from another tab, avoiding silent overwrites. Export before reopening when a conflict occurs. Each account can store up to 100 workspaces; snapshot request cap 24 MB, 100,000 rows as a protective upper limit, not a tested performance capacity. Large audits are still subject to the existing matching limits. Checked records are not necessarily verified or clean.

## Admin workflow

The administrator can create individual reviewers with a password (12–256 characters) or OTP-only access, enable/disable accounts, reset reviewer passwords, and inspect recent project progress and activity (latest 500 projects and 100 activity events). Disabling/resetting revokes active sessions. Reviewers cannot use admin APIs. Workspace payloads are owner-only, even for admins; admin dashboard sees employee identities, project identifiers, counts and timestamps, not customer data or project names. Workspace save attribution is the authenticated account, but existing user-entered reviewer notes are not a tamper-proof per-field audit. There is one bootstrap administrator; no viewer role, admin delegation, invite email, self-service password reset, concurrent editing, record assignment or client-team sharing yet.

## Storage and privacy

SQLite persists user IDs, names, roles, active status, salted scrypt password hashes (for configured reviewers), last-login times, workspace metadata, and activity. Workspace JSON snapshots are encrypted with AES-256-GCM using `DATALAB_DATA_KEY`, with a fresh nonce and workspace/owner binding. Workspace names, counts, account metadata and activity are not encrypted by the app; protect the database filesystem and backups. The current import redacts recognized card credentials and the server applies additional defensive redaction. Do not upload unmasked card numbers, CVVs, bank credentials or other sensitive payment information. This is not a guarantee of PCI compliance or a production security audit. Enable encrypted disk/backups, retention and deletion policies, and appropriate customer consent/data processing agreements before storing real CRM data. Deleting a workspace does not erase backups or guarantee physical disk erasure.

Appointments and Sales Performance are independent authenticated browser-based reports. Target storage and audit rule preferences are now namespaced by account in the browser, not synced to the server. Previously shared browser settings are not automatically imported; export targets/rules before upgrading if needed. Browser-local settings are not an access-control boundary on a shared device. Report uploads and targets are not saved to account workspaces. No Supabase connection is included; SQLite was selected for a runnable single-server edition without external database credentials. Multi-instance/cloud database, centralized report targets, collaborative assignment and version history are future improvements. Existing Excel support loads SheetJS from a CDN; review third-party dependency risks. Sessions and OTP state expire or reset on server restart, while workspace records persist on disk.

## Local testing

Set the same required credentials and key; use `DATALAB_LOCAL_HTTP=1`, `DATALAB_ORIGIN=http://localhost:3000`, `PORT=3000`, then `npm start`. Open http://localhost:3000. Local HTTP binds to loopback only; do not enable this on production. The earlier release’s local API tests verified authentication, private workspace access, persistence after restart, revision conflict, sensitive data redaction, archive/restore, disabling and session revocation. Chromium rendered the portal and exercised upload, snapshot saving and restore with a simulated API connection; direct browser navigation was blocked by the test environment. Real hosted browser integration, real email delivery, Excel imports, large-scale performance and an independent security audit remain unverified. No changes were made to GitHub or the live domain.

## Personal dashboard upgrade

The default route redirects to login (or the dashboard for an active session). All HTML workflows are protected. `/dashboard` and `/my-workspaces` show personal progress, workflow shortcuts and workspace search/status filters. Direct report links are protected. Existing database schema and encryption format are unchanged; retain the same persistent storage path and encryption key to continue using saved projects. Browser workspace/admin API requests include an account-scoped header to prevent stale tabs from writing under another signed-in account. Log out before sharing a device; already-open browser pages and downloaded data are not remotely erased.

### Version 1.3 verification

Local HTTP tests passed for login-first routing, password sign-in redirect, protected workflow URLs, account-scoped workspace listing and saving, cross-account access denial, reviewer admin denial, rejection of a stale account scope, and logout. All three Node source syntax checks and 18 embedded JavaScript checks passed. Chromium rendered the dashboard using simulated API responses; desktop/mobile layout and workspace search/status filters passed. Direct browser navigation to the local server was blocked by the test environment, so full end-to-end hosted sign-in, report uploads, full workspace restoration and real OTP delivery have not been retested in this version. The existing reporting and snapshot implementations are retained.

## Version 1.3.1 startup repair

Start with LOCAL_SQLITE_SETUP.md. A new installation can use the private `npm run setup` command, or set `DATALAB_ADMIN_PASSWORD` as a hosting secret instead of generating a hash manually. Existing hashes take precedence. The original database schema is preserved. Incomplete optional OTP configuration now leaves password login available; trusted origins are normalized and optional additional origins must be explicitly configured. No default account, password or encryption key is bundled. Node.js 22.13+ and persistent hosting storage are still mandatory.
