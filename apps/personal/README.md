# Sowmya’s personal tracker

This app owns the personalized welcome copy, page metadata, HTTP storage adapter,
and all Google Sheets API routes. Tracking UI and state live in the shared packages.
There is no change to its tracking workflow or spreadsheet format.

From the repository root, run `npm run dev` (port 3000), `npm run build:personal`,
or `npm start`. Run `npm install` once at the repository root for all workspaces.

## Google Sheets configuration

Local credentials belong in **apps/personal/.env.local**. The refactor moved the
existing local file here without changing its values. For a new checkout, copy
`.env.example` in this folder to `.env.local` and provide:

| Variable | Value |
| --- | --- |
| GOOGLE_SERVICE_ACCOUNT_EMAIL | Service account client_email |
| GOOGLE_PRIVATE_KEY | Complete private_key, including BEGIN/END lines |
| GOOGLE_SHEET_ID | Spreadsheet ID between /spreadsheets/d/ and /edit |

Enable the Google Sheets API in the account’s Google Cloud project and share the
spreadsheet with that service account as Editor. No project-wide role is required
for access to this one sheet. Keep the spreadsheet private. Keep credentials out
of Git, chat, the public app, and NEXT_PUBLIC_ variables.

Local private keys may contain real newlines or literal `\n` separators inside
double quotes. In Vercel, omit surrounding quote characters from the value field.
Restart locally or redeploy after environment changes.

## Existing records and recovery

Sessions, Events, and UndoEvents retain their existing headers and behavior.
Intensity stays in Sessions column N. Removed Events rows keep their IDs but have
their session link cleared; UndoEvents prevents delayed retries from recreating
them. Totals are calculated from active movements.

The personal recovery key remains `baby-movement-tracker:recovery:v1`, and the
single-tab lock remains `baby-movement-tracker:active-session`. Pending movements
and corrections therefore remain compatible when the same deployment URL is
updated. Local data at localhost and 127.0.0.1 are separate browser origins, just
as before; continue using the same address for an unfinished session.

Finish a session and wait for its saved summary before clearing test records.
Close tracker tabs, then remove only the matching test records from all three
tabs, preserving headers. Refresh History to reload changes. Never clear browser
storage while records are pending.

The app still has no login. Deployment access settings determine who can reach
its shared records. This refactor does not add authentication or change access.

See [deployment settings](../../docs/DEPLOYMENT.md) before any future push.
