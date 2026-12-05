# Two apps, one tracker

```text
apps/personal ──┐
               ├── packages/ui ── packages/tracker
apps/public ───┘
```

Both apps are npm workspaces. Source packages are transpiled by Next.js, with
no separate package build or publishing step. The root lockfile is authoritative.
`config/next.ts` shares build settings and the existing security headers.

## Ownership

| Folder | Responsibility |
| --- | --- |
| apps/personal | Sowmya’s copy, metadata, Google credentials, HTTP adapter, Sheets API routes and server implementation |
| apps/public | Generic copy, demo notice, browser-only persistence; future login and Supabase adapter |
| packages/ui | Tracker screen, belly illustration, counters, intensity prompt, history, icons, fonts and shared styles |
| packages/tracker | Types, counts, recovery, retry/undo/completion lifecycle, tab ownership and movement feedback |
| tests | Shared behavior, personal backend, browser-store, and both app browser suites |
| archive | Ignored local snapshot and historical reviews; never runtime source |

Neither app imports the other. Shared packages never import an app or a backend.
`packages/ui` depends on `packages/tracker`; the tracker has no UI dependency.
Application copy and a stable `TrackerStore` instance are passed into the UI by
each app’s client wrapper.

`TrackerStore` defines read/list, atomic saveCompletedSession and recoverable
deleteSession operations. Legacy create/event/undo/complete/restore methods and
HTTP routes remain for old clients and the operator recovery tool.

The shared tracker keeps the original localStorage recovery key and tab lock.
Local writes precede visible updates. Active movement and Undo actions never
submit network mutations. Completion persists intensity, optional notes and a
stable completion timestamp, then keeps a separate submission backup before
uploading. Reopening, reconnecting and the retry timer resubmit only completed
outbox records; stable IDs make a lost acknowledgement safe.

The personal POST /api/sessions/[id]/submit endpoint reuses restoration conflict
checks and plans one atomic Sheets batch for the parent, all missing movements,
undo ledger, completion, intensity and notes. Existing server-only movements are
retained. Every submitted event and correction must be acknowledged before the
client clears its recovery record. Notes remain literal text, including '='.

Sessions columns A:N stay intact. O (notes) and P (deleted_at) are added only to
unused trailing columns. Delete marks P for the selected UUID; original rows
remain recoverable. List/read and all mutations respect that marker, preventing
stale recovery copies from resurrecting deleted sessions. No row shifting or
whole-sheet clearing is used. The demo implements the same boundary in its own
browser storage, with no API requests or personal data access.

## Personal compatibility

The greeting, controls, charts, metadata, three Google environment values,
existing spreadsheet columns, personal recovery key, tab lock and sound preference are
preserved. Credentials were moved to apps/personal/.env.local, not copied into
the public app. Root dev/build/start commands continue to target the personal
app. Root build:all builds both apps.

Tailwind explicitly scans packages/ui/src so shared utilities such as sr-only
remain present when either app builds from its own directory. Both apps load
the same shared font and CSS entry points. App-route icons are small Next.js
metadata files in each app rather than cross-app route imports.

## Public Supabase accounts

The public app now has a welcome route `/`, browser-only tracker `/demo`, and
Google sign-in route `/login` and a server-verified account tracker at `/app`.
Fresh demo history includes three fictional, individually labelled
sessions; existing browser history is not replaced or silently seeded.
Reset removes only known demo history/recovery/submission keys after confirmation
and while holding the same demo recording lock. Cancelling reset remounts the
tracker with its draft intact. Demo and landing routes do not initialize Auth
or make Supabase calls.

Authentication and the account store live only in apps/public. Cookie-based PKCE
and Next.js Proxy handle login/refresh; protected pages verify the user again.
RLS and authenticated-only RPCs enforce cloud ownership. Recovery and locks are
namespaced by Supabase host and user ID. Each RPC verifies and pins the owner's
token, preventing a concurrent account switch from changing an outbox's owner.
Sign-out leaves drafts and pending uploads on-device for their original account.
The migration under supabase creates completed-session storage, atomic submission,
immutable retries and recoverable deletion. No personal records are migrated.

## Release boundaries

Each app has its own Next build and Vercel project. Shared source edits can
affect both, so both builds and regression suites must pass before a release.
Two app folders do not prevent automatic deployments from the same Git push;
configure deployment branches or promotion controls when independent release
timing is needed. Back up existing Sheet records and compare them after every
release; deployment must not reset, seed or purge the tracking data.
