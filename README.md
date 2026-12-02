# Baby Movement Tracker

A small, mobile-first tracker for Sowmya to record kicks and rotations by touching a belly illustration. Google Sheets remains the backend. This version includes the approved hand-drawn interface, movement feedback, and session intensity.

Source repository: [GrowwithNaveen/fetal-movments](https://github.com/GrowwithNaveen/fetal-movments).

## What is included

- A centered **Start session** action over a hand-drawn belly; recording begins only after starting. An existing unfinished session is recovered instead of being reset.
- One-handed movement recording: tap for a kick; hold for 550 ms for a rotation.
- A personal header greeting and an original baby-in-orbit rotation icon throughout the tracker.
- Immediate session totals and icon-based region counts. Region names remain available to screen readers; anatomical right is on the viewer’s left.
- A persistent **Undo last** button beside **Done for now** removes the newest active kick or rotation. It updates the regional/session counts immediately and remains available until no movements remain. The latest movement and correction status are shown clearly.
- A soft single-note kick chime, two-note rotation chime, and brief vibration where supported. The speaker button remembers the sound preference; muting sound leaves vibration enabled. Optional feedback cannot interrupt recording or saving.
- Session completion and summaries, a history chart, and previous session records.
- Before finishing, choose a session intensity: **1 — Gentle**, **2 — Moderate**, or **3 — Strong**. The choice is required, can be cancelled to keep tracking, and is saved with the session. Movement events continue to save during tracking.
- Google Sheets storage through server routes, with service-account credentials kept on the server.
- A temporary browser recovery queue for unsaved movements, refresh recovery, and clear sync/error states.
- Personal record-keeping without movement targets, medical assessments, accounts, or reminders.

## Run locally

Use Node.js 22 or newer and npm.

```sh
npm install
cp .env.example .env.local
npm run dev
```

Open the Local URL printed by Next.js, normally `http://127.0.0.1:3000`.

You can review the interface before configuring Google Sheets. Until a real spreadsheet connection is configured, recorded movements remain pending in this browser’s recovery queue. They are not saved to Google Sheets, and a session cannot finish until saving succeeds. History never uses demonstration records.

## Connect Google Sheets

1. Create a project in [Google Cloud Console](https://console.cloud.google.com/).
2. In **APIs & Services → Library**, find and enable **Google Sheets API**.
3. In **IAM & Admin → Service Accounts**, create a service account for the tracker. Project-wide roles are not needed for access to this one spreadsheet.
4. Open that service account’s **Keys** tab. Choose **Add key → Create new key → JSON** and keep the downloaded file private.
5. Create a new Google spreadsheet. Use **Share** to give the JSON file’s `client_email` address **Editor** access. The spreadsheet does not need to be public.
6. Copy the spreadsheet ID from its URL: the part between `/spreadsheets/d/` and `/edit`.
7. Fill `.env.local` with the values below, then restart the development server.

| Variable | Value |
| --- | --- |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | The JSON key’s `client_email` |
| `GOOGLE_PRIVATE_KEY` | The JSON key’s `private_key`, including its BEGIN/END lines |
| `GOOGLE_SHEET_ID` | The spreadsheet ID |

For `.env.local`, put the private key in double quotes on one line and retain the JSON value’s literal `\n` escapes:

```dotenv
GOOGLE_SERVICE_ACCOUNT_EMAIL=tracker@your-project.iam.gserviceaccount.com
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nYOUR_KEY_CONTENT\n-----END PRIVATE KEY-----\n"
GOOGLE_SHEET_ID=YOUR_SPREADSHEET_ID
```

The example values are instructions only. The app requires the real key and spreadsheet ID to connect. Do not paste keys into chat, commit the JSON key, or prefix these variables with `NEXT_PUBLIC_`. `.env.local` is ignored by Git.

The server creates missing **Sessions** and **Events** tabs with the required headers. Use a dedicated spreadsheet, keep those tab names and headers intact, and let the app maintain its records. The count columns in **Sessions** use `COUNTIFS` formulas linked to **Events**; do not replace them manually. The app adds the trailing **intensity** column in **N** when upgrading an older sheet, preserving its existing columns and records. It refuses to overwrite conflicting headings or unlabelled data in extra columns. There is no Excel database or export step.

Google’s [service-account guide](https://developers.google.com/identity/protocols/oauth2/service-account) explains the server-to-server credentials; its [Sheets setup guide](https://developers.google.com/workspace/sheets/api/quickstart/nodejs) includes enabling the API. This app uses the service account rather than the quickstart’s interactive user-sign-in flow.

## Data and recovery

**Sessions** stores one row per session, its start/completion timestamps, total kicks/rotations, each quadrant’s counts, and the overall intensity (1–3). Older sessions without a rating remain readable and do not receive an invented value. **Events** stores each movement’s stable ID, session ID, movement type, quadrant, and timestamp. Summaries are calculated from movement records on the server.

The browser keeps an active session, unsaved events, and pending corrections for recovery. A movement or undo updates the count immediately, while its save status remains pending until the server confirms it. Refreshing or a temporary connection error preserves pending changes. Completion waits for both additions and removals; the local recovery record is cleared only after the server confirms the corrected summary. Google Sheets holds history.

Undo applies to the current session before completion. A separate **UndoEvents** tab retains the original movement and removal timestamp so delayed or repeated uploads cannot recreate a removed entry. The original **Events** columns stay unchanged; its removed row no longer belongs to the session. This keeps existing formulas and the previously published app compatible. Keep the generated tab names and headers intact. When clearing test data, remove that session’s matching rows from **UndoEvents** as well as **Sessions** and **Events**. Match removed Events rows by the event IDs recorded in UndoEvents, since their session link is blank.

Use one active device for recording and completing a session. The app coordinates tabs within a modern browser, but simultaneous completion and recording of the same session from separate devices is outside this version’s supported workflow.

If saving fails, keep using the same browser and retry the connection. Clearing browser storage before pending records are saved removes that recovery copy. A failed Sheets connection must not be treated as a completed session.

## Remove test records from history

Complete the session and wait for the saved summary, then close the tracker tabs. In Google Sheets, delete that test session's row from **Sessions** and its matching movement rows from **Events**. Keep both tabs and their header rows.

Reopen the app or leave and reopen History to load the updated sheet. An already displayed history or summary does not update live. Clearing only the numeric totals in **Sessions** will not change the app's counts, because those are calculated from **Events**. Active sessions or pending browser records can remain locally or sync later, so finish saving before resetting test data.

## Project structure

```text
src/
  app/                 Next.js pages, layout, styles, and server API routes
  components/          Belly illustration, movement totals, summaries, and history
  hooks/               Active session and recovery/synchronisation logic
  lib/
    types.ts           Shared session, event, and count types
    recovery.ts        Recovery validation, merging, and event acknowledgements
    server/            Server-only Google Sheets access and request validation
tests/                 Behaviour and backend tests
docs/
  PRD.md               Implementation-ready product requirements
  ACCEPTANCE.md        Test evidence and remaining live checks
.env.example           Required environment-variable names
```

## Check and build

```sh
npm run typecheck
npm test
npm run test:e2e
npm run build
npm start
```

Test outcomes and any checks that still need a real spreadsheet are recorded in [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md). Visual review notes are in [docs/VISUAL-REVIEW.md](docs/VISUAL-REVIEW.md). Automated tests may stub API responses to check failure/retry behaviour; production history always comes from Google Sheets.

Browser tests start the local development server automatically, or reuse an existing local server outside CI. On macOS, the test configuration uses Google Chrome when it is installed at its standard location; otherwise it uses Playwright’s Chromium. Install that browser with `npx playwright install chromium` if needed. Set `PLAYWRIGHT_BASE_URL` to test an already-running server at a different address or port; automatic server startup is disabled when that variable is set.

## Deploy to Vercel

The repository contains the app source and an empty environment template. Configure production credentials separately:

1. In Vercel, import [GrowwithNaveen/fetal-movments](https://github.com/GrowwithNaveen/fetal-movments). Use the **Next.js** framework preset, the project root, and the default `npm run build` command. The Google Sheets API routes need a server runtime, so leave static export disabled.
2. Add the same three variables in **Project Settings → Environment Variables** for the intended environments. For `GOOGLE_PRIVATE_KEY`, paste the key with real newlines or literal `\n` separators; omit surrounding quote characters in the Vercel value field. Keep `.env.local`, downloaded keys, build output, and dependencies out of Git.
3. Deploy, then complete the deployment checks in `docs/ACCEPTANCE.md`. Redeploy after changing environment variables so the new deployment receives them, as described in [Vercel’s environment-variable documentation](https://vercel.com/docs/environment-variables).

The requested app has no login. Anyone who can reach an unprotected deployment can access this shared tracker and its records. Decide the deployment’s access level before making its URL public.

## Troubleshooting

| What happens | What to check |
| --- | --- |
| Google Sheets is not configured | All three variables are present, and the server was restarted after editing `.env.local`. |
| Spreadsheet cannot be read or updated | Sheets API is enabled; the spreadsheet is shared as Editor with the exact service-account email; the spreadsheet ID is correct. |
| Private-key or authentication error | The whole key is present, its newline separators are preserved, and it belongs to the configured email. |
| Movements stay pending | Restore the connection and use retry. Do not clear the browser’s recovery data before the server confirms saving. |
| History does not load | Retry after restoring Sheets access. A failed request is shown as an error, not an empty history. |

This tracker is for personal record-keeping and does not replace guidance from your maternity care team. Contact your maternity care team promptly if you notice reduced or changed movements. Do not wait for the app to assess them.
