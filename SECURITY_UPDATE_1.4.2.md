# Infinity DataLab 1.4.2 — isolated staging update

## Changes
- Removed runtime SheetJS loading and disabled XLS/XLSX import on both audit and report pages. Save spreadsheets as CSV first. Multi-sheet audit workbook export uses a local export-only OOXML writer with inline text cells (including formulas and phone numbers).
- CSV/TSV: 2 MB, 5,000 records, 100 columns, 250,000 expanded cells, 12,000 characters per cell. Invalid quoting and reserved headers are rejected. Generated audit column name collisions are preserved under a source suffix or rejected if ambiguous.
- Built-in and custom matching have comparison caps. Incomplete audit coverage is flagged, no-match and Ready lists are withheld, and reviewed export/checking is blocked.
- Pair dispositions no longer mark both records checked. Check a record only after all its match pairs have a resolved disposition. Bulk marking requires confirmation and excludes unresolved records. "No match flags" is not a claim of complete/verified data.
- Exact duplicate removal is case- and whitespace-sensitive. US slash and ISO timestamps preserve supplied time/offset; unzoned dates use UTC for comparison. Unsupported date strings are flagged for manual review.
- Server validates version-1 snapshot shapes and applies 3.5 MB UTF-8 save/restore limits, with redaction of numeric and string payment credentials. Client gives a clear error on malformed/oversize responses. Old oversized snapshots remain stored; an administrator must recover them separately.
- Workspace archive, restore and delete require the observed revision. New saves log server-side revision activity, but detailed review history and progress remain client-reported, not an immutable server audit.
- Per-response script nonces forbid external and inline-attribute scripts. Target data stays in page memory; export/import target JSON deliberately to retain it. Previous browser-local target data is not automatically erased or migrated; exported JSON contains employee names.
- Staging admin credential is seeded in Supabase once if missing. Existing environment password bootstraps only; subsequent admin credential resets must update the central hash and revoke sessions. Existing password remains valid after migration. Per-source, per-account and combined buckets bound login attempts; successful auth resets account and combination buckets. Source bucket remains bounded.
- Staging only, isolated Supabase database and Vercel preview. OTP still disabled. No changes to encryption key, production database, GoDaddy, billing or DNS.

## Test coverage
Run `npm ci && npm run check && npm test` with Node 24. Tests use synthetic local data, including mocked HTTP and Supabase adapters. Generated workbook additionally opened with openpyxl and verified formula-like cells and +1 phone strings are text. Full browser E2E and target CRM round-trip still need testing.

## Remaining before production
- Confirm end-to-end login/upload/review/save/restore/export in protected staging, with two accounts and synthetic data.
- Retire old Vercel deployments and sharing URLs after confirming new staging deployment; rotate test credentials and revoke sessions. Old deployment code may still read its own bootstrap credential.
- Make current encryption key sensitive without replacing it; secure backup and a versioned rotation/recovery plan. Do not rotate blindly.
- Implement persistent MFA/OTP, managed identity, transactional audit logging and storage quotas, authoritative server-derived progress, and chunked/delta saves for larger datasets.
- Review repository access, Git history and removed/legacy archives; configure branch protection, pin reviewed CI action revisions. Enable vetted patched Excel import only after parser and archive limit tests.
- Port appropriate fixes to production separately. This branch is intentionally non-production and hardwired to the staging database.
