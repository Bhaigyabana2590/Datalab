# Infinity DataLab 1.3.1 — start here

This is a Node.js **server** application, not a static HTML site. It needs Node.js 22.13+ (select 22 or 24), HTTPS on production, and persistent private disk. Upload/extract the ZIP into the application root, not a publicly served folder. Do not expose `private/`, database files or configuration files via a static web server.

## Option A — New installation, with terminal access

```sh
npm ci
npm run setup -- admin@yourcompany.com https://infinitydatalab.com
npm start
```

Use your actual administrator email and site origin. The setup command generates a strong initial password, password hash and encryption key. It prints the initial password once, and stores the hash and key in a private configuration file (`~/.infinity-datalab/config.env`, permissions 0600) outside the application folder. Save the password and securely back up the configuration. Setup will not overwrite existing settings. **Do not run setup again to upgrade an existing installation.**

For local testing only, omit the HTTPS origin: `npm run setup -- admin@yourcompany.com`, then `npm start` and open `http://localhost:3000`. This binds to loopback and uses local HTTP cookies. Do not use this mode in production. A different origin/port can be passed during setup. Use a separate private `DATALAB_CONFIG_FILE` path for different installations. Hosting environment variables take precedence over the file; make sure no conflicting values exist.

## Option B — Hosting panel, without terminal setup

| Setting | Value |
|---|---|
| Runtime | Node.js 22.13+ (22 or 24) |
| Startup file | `app.js` |
| Start command | `npm start` |
| Install command | `npm ci` (optional, no external dependencies) |
| Build command | None |
| Application root | Folder containing `package.json` and `app.js` |
| Port | Hosting provider's assigned `PORT` |

Configure server-side environment variables (not frontend variables):

- `DATALAB_USERNAME`: your administrator email.
- `DATALAB_ADMIN_PASSWORD`: your own strong password, 12–256 characters. This is a convenience alternative to `DATALAB_PASSWORD_HASH` (preferred). The server hashes it on startup; keep the hosting secret private. If a hash is set, it takes precedence.
- `DATALAB_DATA_KEY`: a securely generated random 64-character hexadecimal encryption key, generated once. Use `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` on a trusted computer; never use an example key. Save it securely and do not rotate it without a migration.
- `DATALAB_DATA_DIR`: absolute path to a persistent writable private directory outside the public web root. Use the existing path for an upgrade.
- `DATALAB_ORIGIN`: `https://infinitydatalab.com` (or the exact HTTPS domain where users sign in). A trailing slash is accepted now. If you intentionally serve another origin such as `https://www.infinitydatalab.com`, add it to `DATALAB_EXTRA_ORIGINS` (comma-separated). Only trusted origins should be listed.

Do not set `DATALAB_LOCAL_HTTP` on production. Never put passwords or keys into GitHub, the ZIP or browser code. Restart the app after changing environment settings.

## Upgrade / existing data

Keep your existing `DATALAB_USERNAME`, `DATALAB_PASSWORD_HASH`, `DATALAB_DATA_KEY` and `DATALAB_DATA_DIR` unchanged. Back up the database and key before replacing files. The schema and encryption format are unchanged. Do not create a new encryption key for an existing database. No existing data is included in this ZIP.

## Check the deployment

1. `https://your-domain/healthz` should return `{"status":"ok"}`.
2. The root URL should redirect to `/login`.
3. Sign in using your configured administrator credentials, then create reviewers in the admin tab.
4. Configure Resend credentials to enable Email OTP. Password login remains available without OTP; an incomplete mail configuration no longer stops the server. Existing OTP-only accounts still need working email delivery.

If startup fails, check the host's application logs for the first error. Common causes are missing credentials or key, unsupported Node runtime, read-only storage, wrong startup file, port conflict or an origin mismatch. A static-only hosting plan cannot run this server. Use the correct domain, not an unconfigured preview URL. See README.md for the rest of the application features, limits and backup instructions.
