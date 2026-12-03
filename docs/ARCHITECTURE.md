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

`TrackerStore` defines configuration status, list/read/create/restore session,
add movement, undo movement, and complete session operations. The personal
adapter retains the original HTTP route paths and payloads and adds an explicit
recovery route. The restore operation validates the full phone backup and saves
the parent, events, corrections and intensity in one atomic Sheets batch. See
RECOVERY.md for conflict checks, backups and the operator workflow.

Local writes still precede visible changes and save requests. Stable event IDs,
undo acknowledgements, intensity validation and completion confirmation remain
in the shared tracker, so adapters cannot silently change that workflow.

## Personal compatibility

The greeting, controls, charts, metadata, three Google environment values,
spreadsheet format, personal recovery key, tab lock and sound preference are
preserved. Credentials were moved to apps/personal/.env.local, not copied into
the public app. Root dev/build/start commands continue to target the personal
app. Root build:all builds both apps.

Tailwind explicitly scans packages/ui/src so shared utilities such as sr-only
remain present when either app builds from its own directory. Both apps load
the same shared font and CSS entry points. App-route icons are small Next.js
metadata files in each app rather than cross-app route imports.

## Future Supabase work

Add authentication and an account-aware store only under apps/public. Enforce
database ownership with RLS, namespace recovery by user ID, and handle pending
records before sign-out or account changes. Public demo persistence must stay
separate. Adding Supabase environment variables alone does not enable cloud
storage in the current browser-only starter.

## Release boundaries

Each app has its own Next build and Vercel project. Shared source edits can
affect both, so both builds and regression suites must pass before a release.
Two app folders do not prevent automatic deployments from the same Git push;
configure deployment branches or promotion controls when independent release
timing is needed. No repository push or external deployment is part of this
refactor.
