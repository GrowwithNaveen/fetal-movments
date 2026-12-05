# Public tracker database

This folder prepares the Supabase backend for public accounts. The personal app
continues using Google Sheets. Browser-only demo samples stay in browser storage.
Neither is imported into this database. The public account adapter and Google
sign-in are implemented under apps/public; see that app's setup guide for its
environment values, OAuth redirects and local recovery boundaries.

## Files and scope

- `migrations/20261203180000_create_tracker.sql`: initial schema and RPCs.
- `tests/migration-check.mjs`: isolated, in-memory PostgreSQL tests.
- `package.json` / `package-lock.json`: independently installed database tools;
  no changes to the app's dependencies are required.
- `config.toml`: local migration discovery, with seeding disabled. Contains no
  hosted project reference, credentials or authentication-provider configuration.

The migration creates three `public` tables: `sessions`, `movements` and
`movement_undos`. Every record belongs to an authenticated account. All three
tables have Row Level Security; API users may read only their own undeleted
records. Child records are hidden when the parent is deleted. Foreign keys tie
both session and movement identifiers to the same owner.

Completed snapshots are immutable. API roles cannot insert, update, delete or
truncate tables directly. The four public RPCs below are the mutation/read
boundary. They derive ownership from `auth.uid()`, reject missing identities,
use a pinned empty search path, and grant execution only to `authenticated`.
The `movement_private` helpers have no API-role access. The public RPCs use
`SECURITY DEFINER` because direct table writes are intentionally unavailable;
each performs its own explicit ownership checks even though its owner bypasses RLS.

No existing tables are replaced. If one of the new schema/table/function names
already exists, this initial migration fails and rolls back rather than assuming
it is compatible. Review that conflict before changing or applying the script.

## Public API for the future account adapter

| RPC | Input | Result |
| --- | --- | --- |
| `save_completed_session` | `p_recovery`: current shared `Recovery` JSON | Confirmed shared `Session` JSON |
| `get_tracker_session` | `p_session_id`: UUID | One owned, undeleted `Session` |
| `list_tracker_sessions` | None | Owned, undeleted sessions, newest first |
| `delete_tracker_session` | `p_session_id`: UUID | Void; repeated owner deletion succeeds |

Use the publishable key with the signed-in user's access token. Never use a
secret/service-role key for ordinary account tracking.

The save RPC accepts the full completed snapshot, not a single movement:

- `version: 1`, boolean `sessionSaved`, array `savedEventIds`.
- `session.id`, `startedAt`, `events`, required intensity 1–3, optional notes.
- Non-null `completionRequestedAt`; a supplied `session.completedAt` must match.
- Complete `pendingUndos` originals matching `session.undoneEventIds`.
- UUIDs for sessions and movements. Browser demo sample IDs are intentionally
  invalid for upload; do not import fictional samples into accounts.
- UTC ISO timestamps in JavaScript `toISOString()` format, including three
  millisecond digits. Movement and correction times must fit inside the session;
  correction times cannot precede the original event. Times more than five
  minutes in the future are rejected.
- Notes up to 2,000 PostgreSQL characters and a JSON envelope up to 2 MB.

`sessionSaved` and `savedEventIds` are compatibility acknowledgements, not proof
of cloud data. Owner fields inside the payload are ignored; the JWT identity wins.
The account adapter must namespace its drafts/outbox by authenticated user ID.

All writes for one save are a single database transaction. The function serializes
save/retry/delete for a session UUID using a transaction advisory lock. An exact
semantic retry returns the existing record without adding rows, even if arrays
are reordered. A changed timestamp, note, intensity, event or undo is a conflict:
keep the local copy for review instead of overwriting cloud data.

`Session.events` returned by the RPC excludes undone movements; `undoneEventIds`
includes the correction IDs. Original undone rows and timestamps remain in the
database. The app must still call its shared `assertCompletedUpload` before
clearing local recovery. Completion, Undo and Cancel remain local until upload.

Delete sets `sessions.deleted_at` and retains all original rows. List/read/RLS
exclude the deleted parent and its children. A later save of that UUID is rejected;
deletion cannot be undone by a stale outbox. Administrative recovery is possible,
but no user-facing restore or permanent-purge RPC is included. Deleting an Auth
account cascades to its tracker rows. Account deletion/retention UI is future work.

## Local checks

From the repository root:

```sh
npm ci --prefix supabase
npm --prefix supabase test
```

Tested locally on 4 December 2026: **56 checks passed**. The test runner uses
PGlite 0.6.1, an embedded PostgreSQL engine, with an explicitly local `auth.users`
and `auth.uid()` fixture. Tests exercise PostgreSQL SQL, PL/pgSQL, RLS, privileges,
foreign keys and transaction rollback; they do not mock database query results.
The runner creates its database in memory, reads no `.env` files, has no hosted
database connection option and never loads the personal app or Google credentials.
All fixtures are discarded when the process exits.

Coverage includes both movement types and all five areas, notes, empty completed
sessions, retry idempotency, changed-payload conflicts, malformed inputs, a failure
after an insert, two-account privacy, direct-write denial, anonymous requests,
private helper restrictions, soft deletion, account cascade and refusal to
replace a pre-existing table.

Limitations: this is not a running full Supabase stack. Google OAuth, PostgREST
HTTP responses and actual simultaneous database connections are not exercised.
Those checks belong to the integration stage before accepting real account data.
Do not run the local auth fixture SQL against a hosted project.

## Apply to the development project `baby-movement`

The project owner applied this migration to the development project. On
4 December 2026, read-only CLI checks verified the recorded version, tables,
RLS policies and function grants. A real Google sign-in and one explicitly
fictional save/reload/soft-delete succeeded. Google Sheets was not accessed.
The instructions below document applying it to a fresh target; an already
recorded migration should not be applied again. Nothing has been pushed to GitHub.

The pinned Supabase CLI 3.5.0 is already installed locally in this folder. If
restoring this checkout on another computer, run `npm ci --prefix supabase` first.
Run all commands below from the repository root. `npm --prefix supabase run db`
is a shortcut for the installed CLI; it locates the repository's `supabase` folder.

1. Open Terminal and enter the repository:

   ```sh
   cd "/Users/naveen/Downloads/AI webapps/Codex/Baby kicks count"
   ```

2. Sign in to Supabase. Complete the browser login yourself. Keep any login
   verification code or access token out of chat:

   ```sh
   npm --prefix supabase run db -- login
   ```

3. Select the intended project. Choose **baby-movement** from the list and verify
   its project reference against the dashboard (the subdomain before
   `.supabase.co`). This step links the local tooling; it does not apply the SQL:

   ```sh
   npm --prefix supabase run db -- link
   ```

4. Inspect the migration history:

   ```sh
   npm --prefix supabase run db -- migration list --remote
   ```

   Local should include `20261203180000`. It should not yet appear as applied
   remotely. If the project already contains other migrations or tables named
   `sessions`, `movements` or `movement_undos`, reconcile that existing setup first.

5. Preview the exact pending migration, without applying it:

   ```sh
   npm --prefix supabase run db -- db push --remote --skip-vault --dry-run
   ```

   Confirm the target is **baby-movement** and only
   `20261203180000_create_tracker.sql` is pending. If a database password is requested,
   enter it only into Terminal's private prompt. Do not append it to the command.
   `--skip-vault` keeps this database-only deployment from updating Vault secrets.

6. After reviewing the target and pending script, apply it:

   ```sh
   npm --prefix supabase run db -- db push --remote --skip-vault
   ```

   Review the CLI confirmation and approve the intended migration. Do not use
   `--include-seed`, `--include-all`, database reset or a force option. If the CLI
   needs `--yes` for your terminal mode, use it only after the dry-run target and
   single migration above match what you intend to apply.

7. Confirm the remote migration history now includes the version:

   ```sh
   npm --prefix supabase run db -- migration list --remote
   ```

8. In the Supabase dashboard's Table Editor, choose the `public` schema. Check that
   the three tables exist and RLS is enabled. Zero rows is the expected initial state:
   no fixture, fictional demo or personal record is seeded by this migration.

Optional read-only dashboard verification: open SQL Editor and run
`verification.sql`. It only inspects table/RPC configuration and row counts.
The dashboard SQL Editor runs with elevated privileges, so visible rows there
do not by themselves prove account isolation; use signed-in account tests later.

Use the migration CLI for future hosted schema changes; do not also paste the
initial SQL into the hosted SQL Editor, because that bypasses migration tracking.
If application fails, preserve the error and inspect the target; do not delete
existing tables or reset the database to make it pass.

The public app now includes the authenticated `TrackerStore`, owner-scoped local
recovery and local two-account browser tests. Register each deployed public
origin and its callback before using Google sign-in on that new origin. The
personal app's Google Sheets configuration is independent.

Official references:

- https://supabase.com/docs/guides/deployment/database-migrations
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/database/functions
- https://supabase.com/docs/reference/cli/supabase-db-push
- https://pglite.dev/docs/
