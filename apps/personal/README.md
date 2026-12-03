# Sowmya’s personal tracker

This app owns the personalized welcome copy, page metadata, HTTP storage adapter,
and all Google Sheets API routes. Tracking UI and state live in the shared packages.
New sessions record locally and upload as one batch after completion. Legacy
server routes remain available for compatibility.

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

Sessions retains existing A:N columns, adding notes in O and deleted_at in P.
The upgrade writes trailing headers only when those columns are unused, and
refuses foreign/unlabelled data. Events and UndoEvents retain their headers.
Intensity stays in Sessions column N. Movements can use any of the four corner
regions or center. Center is saved in Events/UndoEvents using the existing
quadrant field. Total counts include it; the four legacy corner summary columns
retain their original positions, with no extra session columns. Removed Events rows keep their IDs but have
their session link cleared; UndoEvents prevents delayed retries from recreating
them. Totals are calculated from active movements.

The personal recovery key remains `baby-movement-tracker:recovery:v1`, and the
single-tab lock remains `baby-movement-tracker:active-session`. Pending movements
and corrections therefore remain compatible when the same deployment URL is
updated. Local data at localhost and 127.0.0.1 are separate browser origins, just
as before; continue using the same address for an unfinished session.

Movement taps, holds and Undo write only to browser storage. Complete session
asks for intensity and optional notes, then submits the immutable snapshot to
POST /api/sessions/[id]/submit. The full session, events and corrections are
written in one atomic batch, with notes stored as literal text. The local outbox
is cleared only after the response confirms every original movement and field.
Lost acknowledgements and offline uploads retry the same IDs on reconnect/reopen.

Cancel session asks for confirmation and removes a new local draft without a
Sheet write. A legacy session already present in Sheets is marked deleted first.
Once an upload has been requested, Undo and Cancel are disabled to avoid racing
an already-committed upload.

Delete in past sessions asks for confirmation and sets deleted_at on the chosen
session. History and details omit it; delayed submissions and legacy mutation
routes reject that ID. Its original rows, movements and notes remain recoverable
in Sheets. The UI does not permanently purge records or clear unrelated data.

Do not clear browser storage while a session is local or waiting to upload.
Localhost and the deployed URL have separate storage. Only completed sessions
are backed up in Google Sheets under this new workflow.

The app still has no login. Deployment access settings determine who can reach
its shared records. This refactor does not add authentication or change access.

See [deployment settings](../../docs/DEPLOYMENT.md) before any future push.
