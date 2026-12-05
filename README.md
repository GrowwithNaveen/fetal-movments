# Baby Movement Tracker

Two independently runnable apps share one tracking experience. Sowmya’s personal
app continues using Google Sheets. The public app has its own entry screen,
browser-only demo with labelled fictional history, and Google sign-in with private
Supabase account history.

## Structure

```text
apps/
  personal/            Sowmya’s app, private credentials and Sheets API
  public/              Generic demo and isolated browser storage
packages/
  ui/                  Belly, icons, screens, fonts and shared styles
  tracker/             Session state, recovery, undo, intensity and feedback
config/                Shared Next.js build and response settings
tests/                 Backend, recovery and both app browser tests
docs/                  Current architecture, deployment and verification notes
archive/               Local history; excluded from Git and deployment
```

A shared component change is available to both apps. Each app owns its welcome
copy, entry screen and storage connection. Do not copy source changes between
app folders; edit the shared packages instead.

## Run locally

Use Node.js 22 or newer. Install once from this repository root:

```sh
npm install
npm run dev
```

The default command opens the personal app at http://127.0.0.1:3000. In another
terminal, `npm run dev:public` opens the demo at http://127.0.0.1:3002.

Existing local Google credentials now live in **apps/personal/.env.local** and
remain ignored by Git. The public app does not need environment variables.

| Command | Purpose |
| --- | --- |
| npm run dev / npm run dev:personal | Personal development server |
| npm run dev:public | Public demo development server |
| npm run build / npm run build:personal | Build personal app |
| npm run build:public | Build demo app |
| npm run build:all | Build both apps |
| npm start | Serve built personal app |
| npm run start:public | Serve built demo app |
| npm run typecheck | Check apps, shared packages and test types |
| npm test | Unit and backend tests; no real credentials or live writes |
| npm run test:e2e | Personal app browser tests using isolated API fixtures |
| npm run test:e2e:public | Browser-only demo tests |
| npm run test:e2e:all | Both browser suites |

Browser tests start local dev servers when needed. To use already-running
production builds instead, set PLAYWRIGHT_BASE_URL and
PLAYWRIGHT_PUBLIC_BASE_URL to their respective local addresses. macOS uses
installed Chrome when available; other environments need Playwright Chromium.

## Current behavior

Both apps share the approved stomach illustration, centered Start session,
five selectable areas (four corners and center), tap-for-kick and hold-for-rotation
gestures, persistent Undo last, required
session intensity and optional notes, movement sounds, optional haptics, recovery
and history. Active movements and Undo are saved to browser storage; no movement
is uploaded until Complete session is confirmed. Cancel session discards a local
draft after confirmation. Past sessions have a confirmed, recoverable Delete action.

The personal app preserves its greeting, original browser recovery keys, HTTP
legacy routes and saved history. Completion uploads the full session in one atomic
Google Sheets batch. Sessions adds notes in column O and deleted_at in column P;
existing A:N values and formulas are retained. The public demo
has generic copy, an entry screen, three labelled fictional sample sessions,
confirmed Reset demo and separate storage keys. Signed-in public accounts use
Supabase with owner-scoped recovery and completion-only cloud uploads. Neither
public mode accesses personal records or Google Sheets.

See [personal setup and data recovery](apps/personal/README.md),
[public demo scope](apps/public/README.md),
[architecture](docs/ARCHITECTURE.md), and
[verification](docs/ACCEPTANCE.md).

Completion keeps original event IDs, movement timestamps, regions, intensity,
notes and corrections. Failed or interrupted uploads stay in a persistent local
outbox; retrying uses the same IDs. A separate submission backup stays on the
device after confirmation. See the [recovery guide](docs/RECOVERY.md).

Unfinished sessions depend on this browser’s storage. Refreshing or reopening
restores them, but clearing browser data or losing the device can remove a draft.

## Release status

The existing Vercel personal project uses **apps/personal** with access to the
shared packages. Publish the personal app and shared packages together so all
saved locations are recognized. Publishing does not reset or seed Google Sheets. See
[deployment instructions](docs/DEPLOYMENT.md) for a future authorized release.

## Archive

Previous single-app source, old planning/review documents and one-off review
artifacts are preserved under archive/2026-12-03-single-app. The archive is
excluded by .gitignore and .vercelignore and is not used by builds or tests.
Existing copies already committed in Git history are not erased by ignoring the
local archive. Credentials were moved only into the personal app, not archived.
