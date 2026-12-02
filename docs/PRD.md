# Baby Movement Tracker — implementation brief

For Sowmya, a personal, mobile-first record of kicks and rotations. No account, medical assessment, targets, timers, or additional product features.

## Views and interactions

1. **Welcome / tracking:** personalised greeting, top-right history action, Start Tracking, two movement totals, a custom four-quadrant belly, live quadrant breakdown, and Done for now. Anatomical right appears on the viewer’s left and is explicitly labelled. Tap records a kick; holding for 550 ms records a rotation without a kick. Pointer cancellation and drags do not record movements. Keyboard activation records a kick; holding Space records a rotation.
2. **Summary:** date, start and completion times, separate movement totals, the same belly with quadrant counts, a quadrant breakdown, and Start New Session. History may open the same view without altering records.
3. **History:** Google Sheets records, separate pastel chart series with date/time tooltips, newest-first session list, and a friendly empty or retry state.

## Architecture and data flow

Next.js App Router, TypeScript, Tailwind CSS, Lucide, Recharts. Reusable client components; server-only Google service-account access. No separate database. Google Sheets tabs follow the supplied Sessions and Events columns. Stable session/event UUIDs make retries idempotent. Server-derived summaries never trust browser totals.

Create a session on Start Tracking. Record each movement immediately in the UI and a browser recovery outbox, then send it to the server in order. Show pending until the server confirms. Complete only after every movement is confirmed and the final summary is saved. On refresh, recover the outbox and merge with server records by event ID. History always loads from Sheets. Completed local recovery data is removed after confirmation.

## Reliability and boundaries

Missing configuration is a friendly, explicit state; a first-version interface remains reviewable without fake history. Pending records survive refresh and connection errors; automatic retries and a manual retry action resolve temporary failures. Do not mark records saved before confirmation. Keep service credentials out of client bundles, logs, and Git. Requests are validated on the server. Reject cross-origin mutations.

The three required environment variables are GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY, and GOOGLE_SHEET_ID. Spreadsheet setup and GitHub/Vercel deployment are documented. The user requested review of this first local version before publication.

## Acceptance and verification

Verify tap / hold / cancellation / quadrant assignment, immediate counts, refresh recovery, retry without logical duplicates, completion ordering, independent sessions, summary totals, historical charts and navigation, empty/error/configuration states, keyboard access, responsive layout at 320–1440 px, production build and TypeScript. Live Google Sheets verification has passed with the configured spreadsheet and service account; evidence is in ACCEPTANCE.md.

## Visual direction

Compact centered app; warm cream background, peach illustration, apricot primary action, powder-blue rotations and muted coral kicks. Friendly rounded typography. Small, purposeful entrance and interaction pulses with reduced-motion support. The belly is the main visual, with no unrelated marketing sections or stock imagery.

Voice: personal, gentle and concrete; use the supplied welcome copy. Following the user's review, the medical-note footer is removed from the app's views.
