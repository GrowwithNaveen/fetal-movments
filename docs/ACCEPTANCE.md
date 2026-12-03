# Current release verification — 3 December 2026

- TypeScript passes for both apps, shared packages and tests.
- 143 unit/backend tests pass across six files.
- 29 browser scenarios pass against the two production builds (27 personal,
  2 public).
- Both production builds pass. Personal retains legacy routes and adds atomic
  session submission and recoverable history deletion; public has no API routes.
- The release browser suite covers local-only recording, completion uploads,
  notes, Undo, cancel, offline recovery, exact retries, deletion confirmation,
  original-record compatibility, all five movement locations, browser-local
  times, session duration and expanded touch areas.
- Personal browser tests intercept every API request with isolated fixtures.
  Public tests use isolated browser storage and verify zero backend calls.
  Test scenarios never insert, delete, reset or seed live Google Sheets records.
- Mobile/desktop captures verify the cleaner belly illustration, visible
  counters, five accessible regions and outer-edge mouse/touch input.

## Data preservation during publication

Keep a private read-only snapshot of all Sheet values/formulas and the complete
Sheet grid before publishing. Verify every existing row afterward, including
notes, intensity, timestamps and deleted_at markers. Allow new legitimate user
records without deleting or overwriting them. Credentials, patient records and
verification evidence belong only in ignored private backups, never Git.

Deletion is recoverable: original rows remain in Sheets, and all read/mutation
paths respect deleted_at. A fresh deployment does not restore previously deleted
sessions. Local unfinished sessions remain under the original recovery key and
single-tab lock; completion retry keeps the original snapshot and timestamp.

The historical sections below describe earlier checkpoints, not additional
release requirements.

---

# Workspace refactor verification — 3 December 2026

## Automated checks

| Check | Result |
| --- | --- |
| TypeScript: both apps, shared packages and tests | Passed |
| Unit/backend tests | 126 passed across 6 files |
| Personal browser regression suite | 23 passed against the production build |
| Public demo browser suite | 2 passed against the production build |
| Personal production build | Passed; all existing API routes retained |
| Public production build | Passed; no API routes |
| Whitespace checks | Passed |

Commands: `npm run typecheck`, `npm test`, `npm run build:all`, and
`npm run test:e2e:all` with PLAYWRIGHT_BASE_URL and
PLAYWRIGHT_PUBLIC_BASE_URL pointing at the two local production servers.

The first browser run caught a shared stylesheet source-scan regression. It was
fixed with an explicit Tailwind source registration, and both apps now have a
browser assertion that screen-reader-only text remains visually hidden. All
25 scenarios passed after rebuilding and restarting both servers.

The first restricted build could not start a local compiler process. After
clearing that failed cache and running with the required local process access,
both app builds passed. This was a local verification restriction, not a change
to the application's runtime behavior.

## Personal app compatibility

The complete personal server implementation matches the pre-refactor snapshot
after normalizing its relocated shared-type imports. Every API route matches
byte-for-byte. Greeting, sheet format, recovery keys, tab locks and save payloads
are preserved. Existing local credentials were moved to the personal app only.

The personal browser suite uses intercepted in-memory API fixtures. It covers
kick/rotation input, latest-first undo, late/lost acknowledgements, offline
recovery, storage failures, intensity, completion, history, feedback, touch,
multiple tabs, and 320/390/768/1440 px layouts. No live movements were added to,
removed from, or cleared in the real Google Sheet for this verification.

## Public demo isolation

Browser tests complete a demo session, undo a rotation, refresh active and saved
state, and confirm intensity and history. Any /api/ request is intercepted and
counted: there were zero backend requests. A personal recovery sentinel remains
untouched, and a separate browser context starts with empty demo history.

Browser-store unit tests also cover duplicate saves, late uploads after undo,
completed sessions, invalid history, failed local writes, and separate storage.
The public app has no environment credentials and imports no personal source.

## Visual checks

Both apps were captured at 390 px and checked for horizontal overflow at
320, 390, 768 and 1440 px. Shared Nunito typography loaded at the expected weight,
the personal welcome and belly remain unchanged, and the demo uses a generic
heading and browser-only notice. No browser page errors were reported.
Review captures are local ignored artifacts under .taste-skill/shots.

## Release status and remaining work

No GitHub push, external deployment or Vercel setting changes were performed.
The existing hosted personal release is unchanged. Update the existing Vercel
project’s Root Directory to apps/personal before any future push, as described
in DEPLOYMENT.md. The separate demo project will use apps/public.

Supabase authentication, account-owned database records and login UI are future
work. The public app currently makes its browser-only behavior explicit.

## Missing-session recovery — 3 December 2026

The later recovery change adds typed missing-session errors, an explicit restore
action, private browser/download backups, atomic restoration, and re-upload of
previously acknowledged events missing from an active server session.

- 135 unit/backend tests passed, including atomic 41-kick/5-rotation recovery,
  preservation of unrelated records, lost acknowledgement retries, orphaned
  movements, conflicting data, duplicate rows and incomplete correction metadata.
- 32 production-build browser scenarios passed: 30 personal and 2 public.
  New scenarios cover restore/export, a failed backup, lost restore confirmation,
  selective handling of 404/403/503, and replay of missing acknowledged events.
- Both app builds and type checks passed.
- Browser recovery tests use synthetic records and intercepted API requests.

Live recovery was verified separately using private records and the local
operator tool. The phone payload and entire current Sheet were backed up first;
original movement records, corrections and intensity were verified afterward,
along with preservation of unrelated rows. Patient records, session identifiers
and live recovery evidence remain only in ignored private backups. The operator
tool does not mark sessions complete.

No code was pushed or deployed. The future prevention UI is local; the restored
data is compatible with the already deployed personal app.

## Center selection — local update

A fifth center target shares the existing pointer/keyboard, feedback, local
recovery, Undo and completion behavior. Backend parsing and totals accept center.
The four original regions retain their identifiers, and only those four feed
the existing per-corner Sheet columns. Center still contributes to overall totals
and is preserved in original event rows, so intensity, notes and deleted_at never
shift. A dedicated persistence test compares all unrelated original rows.
143 unit/backend tests and 27 production-build browser scenarios pass. Both app
builds and type checks pass. Center flow tests use intercepted API fixtures,
with no center writes to the live Sheet. Release readers and writers together:
older hosted code must be updated before center events reach its shared Sheet.
