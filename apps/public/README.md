# Public demo and private accounts

Run `npm run dev:public` from the repository root and open
http://localhost:3002. Build with `npm run build:public` and serve with
`npm run start:public`.

This folder is an independently buildable Next.js app. It uses the same tracker,
belly, undo, intensity, history, and feedback components as the personal app, with
generic copy. Demo mode uses browser-only persistence; signed-in accounts use
Supabase. Neither mode imports the personal app, its credentials or Google Sheets.

Demo records, recovery, and the active-tab lock have separate keys prefixed with
`movement-tracker:public-demo:`. A different browser or origin starts empty.
There is no access to Sowmya’s Google Sheet or personal app source.

## Routes

- `/` is a mobile-first welcome screen with a belly illustration, two icon-led
  gesture instructions and **Try demo**. It keeps the same single-column app
  layout on larger screens.
- `/demo` is the interactive browser-only tracker.
- `/login` offers **Continue with Google** and a link to the browser demo.
- `/auth/sign-in` accepts a same-origin POST and starts Google OAuth with PKCE.
- `/auth/callback` exchanges the code, verifies the user, and returns to `/app`.
- `/app` verifies the Supabase user on the server before rendering account tracking.

The demo opens at **Ready when you are**, with **Start session** centered on the
belly. Starting switches to **Where did you feel it?** and reveals the movement
counters, Undo, Complete and Cancel actions. Refreshing an unfinished session
returns to active tracking. Demo navigation and Reset remain available; the
browser-only storage note and fictional-sample labels are retained.

Onboarding copy is supplied only by the demo wrapper. Shared tracking mechanics,
personal-app defaults, account configuration and account copy are unchanged.

Fresh demo storage offers three fictional completed sessions from 20 Nov 2026.
Sample rows and summaries are labelled; user-created sessions remain distinct.
Existing demo history is preserved without silently adding sample records.
Samples are defined in `src/lib/sample-sessions.ts`, never copied from personal data.

**Reset demo** confirms removal of this browser’s demo history, draft and demo
submission backups, then restores the three samples. Cancelling the dialog keeps
the draft. Reset unmounts the tracker and acquires the recording lock; it refuses
to reset while another demo tab owns it. Personal keys and future account keys
are not cleared. Returning Home also leaves an unfinished draft available on `/demo`.

## Supabase configuration

Copy `.env.example` into this app's ignored `.env.local` and supply:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
NEXT_PUBLIC_SITE_URL=http://localhost:3002
```

No secret/service-role key is used. Install app dependencies at the repository
root with `npm install`. Database tooling is separate under `supabase`.

Apply the migration using the [database guide](../../supabase/README.md), enable
Google in Supabase Auth, and add the Supabase callback URL to the Google Web OAuth
client. Supabase's redirect allowlist must include the public app's callback:
`http://localhost:3002/auth/callback` (and the 127.0.0.1 alias when using that address).

`NEXT_PUBLIC_SITE_URL` is an explicit trusted origin. Its HTTP local aliases must
use the same port. Production must use the public app's exact HTTPS origin;
unrecognised hosts, forwarded-host redirects and arbitrary `next` URLs are rejected.
Restart the dev server after editing environment values. They must be set before
a production build because `NEXT_PUBLIC_` values are included in client bundles.

Server and browser clients use the same public-only auth cookie name. Next.js
Proxy refreshes cookies on account/login requests; protected pages also verify
identity directly. Auth/account responses are private and are not cached. Demo
and landing routes do not initialize authentication or make Supabase calls.

## Account saving and recovery

The public account `TrackerStore` uses the four migration RPCs. Every RPC obtains
the current token, verifies that exact token with Supabase Auth, checks its user
matches the mounted account, then sends the captured token explicitly. An account
switch cannot redirect an old pending submission into the new account.

Drafts, submission backups and locks are scoped by Supabase host and user UUID:
`movement-tracker:public-account:<host>:<user-id>:...`. They never use the demo or
personal recovery keys. Recording, Undo and cancellation remain local; completion
uploads the full snapshot with intensity, notes and corrections. The shared
acknowledgement checks run before clearing the active recovery copy.

Sign-out requires confirmation. Pending records remain in this browser under
their original account. The next login to that account restores them; another
account starts with its own history. A changed/missing auth session unmounts the
private tracker. Clearing browser storage can still remove unfinished drafts.
Demo samples are not automatically imported into accounts.

## Verification

On 4 December 2026, read-only hosted checks confirmed the applied migration,
all three RLS policies, restricted table writes and authenticated-only RPC grants.
Real Google sign-in succeeded locally. One clearly labelled fictional session
was saved, reloaded with counts/intensity/notes, then soft-deleted from visible
history. Its original rows remain recoverable. No Google Sheets access occurred.

Commands from the repository root:

```sh
npm run typecheck
npm test
npm run test:e2e:all
npx playwright test --config playwright.account.config.ts
npm --prefix supabase test
npm run build:all
```

The dedicated account browser suite uses local Auth/PostgREST fixtures and a
separate `.next/account-test` output folder on port 3104. It exercises the real
PKCE/cookie callback, server guard, token refresh, save/retry/delete and account
switch flow without hosted users or records. Its test configuration changes only
the build output and endpoint environment; there is no production auth bypass.
Database tests separately exercise actual PostgreSQL RLS and transactions in PGlite.

## Deployment

Use a separate Vercel project rooted at `apps/public`, with shared source access
enabled. Add only this app's Supabase variables. Set `NEXT_PUBLIC_SITE_URL` to its
actual HTTPS domain and register that exact callback in Supabase Auth before
testing login there. Google Sheets variables remain in the personal project only.
No GitHub push or Vercel deployment is part of this local integration.

See [deployment settings](../../docs/DEPLOYMENT.md) when ready to publish.
