# Acceptance checks

This file distinguishes implemented behaviour from verification. The configured service account now has Editor access to the Google Sheet. Live authentication, movement writes, evaluated spreadsheet totals, completed-session reads, and history have been verified against the real spreadsheet.

## Personal greeting and session intensity — 2 December 2026

The local header now says **Hi, Sowmya!** with **Let’s track your little one.** below it; the previous brand mark and duplicated welcome heading are removed. During tracking, the secondary line asks where the movement was felt. An original baby-in-orbit SVG replaces the generic rotation arrow in the guide, region counts, and visual feedback.

**Done for now** opens a required, initially unselected intensity choice: **1 — Gentle**, **2 — Moderate**, or **3 — Strong**. Footprint icons gain motion arcs and stronger peach accents. **Save session** is disabled until a rating is selected. **Keep tracking** or Escape cancels without changing movements; keyboard focus stays within the chooser and returns to Done after cancellation. The subjective rating appears in summary and history.

The completion rating is written to recovery storage before any completion request. It survives refresh, remote merges, failed saves, and retries. Recovery is cleared only after the server confirms both the events and chosen rating. Sheets safely adds trailing column N, **intensity**, while preserving existing A:M values/formulas and the Events schema. Legacy sessions remain readable; older clients and pending completion requests without a rating remain supported. Conflicting headings/data are rejected instead of overwritten. Schema and persistence tests use isolated transports; no live test records were added for this change.

## Illustration and feedback revision — 2 December 2026

The user approved publishing this revision to GitHub while retaining Google Sheets. It replaces the original diagram with a hand-drawn belly and cradling hands, removes visible anatomy labels, and shows regional icon counts. The centered **Start session** button is the only way to begin a new session; existing unfinished sessions are recovered. Summary and history retain the original recorded-event calculation.

Typography uses self-hosted Nunito at weights 400–700: 26px main heading, 14px gesture instructions, 20px region counts, 28px global numbers with 15px labels, and 17px button text. Small-screen adjustments keep the instructions at 14px. Illustration outlines are thinner and softer than text; kick and rotation icons use darker coral and blue for clarity.

Accepted kicks use one soft note and a short vibration; rotations use two notes and a distinct short vibration pattern. Sound is unlocked by a user gesture. The speaker button remembers the sound preference independently of recovery data. Muting leaves vibration enabled; unavailable or blocked feedback cannot prevent tracking or saving. Actual speaker loudness and physical vibration still need checking on the user's phone; vibration is not available in every browser/device.

Current local checks include 97 unit tests, TypeScript, a successful production build, and 16 browser scenarios. Added browser checks cover the inert pre-start belly, centered start control, hidden position labels, distinct sound/haptics after accepted movements, remembered mute, optional API failures, and session intensity. Saving/retry, refresh recovery, completion, mouse/touch/keyboard, cancellation, history, and multi-tab ownership remain covered. Browser checks intercept API requests with test-only fixtures; this revision does not add test records to the live sheet. See [VISUAL-REVIEW.md](VISUAL-REVIEW.md) for the visual audit and retained compact-app exceptions.

## Live verification — 2 December 2026

- All three required environment values are loaded by the local app.
- Google service-account authentication succeeds.
- Spreadsheet access now succeeds after the user shared the sheet with the service account as Editor. The earlier 403 access error is resolved.
- Live testing exposed and fixed an app origin-check bug: Next.js can normalize a loopback request URL to `localhost` while the browser uses `127.0.0.1`. Save requests now validate the incoming Host with the request protocol. Cross-site, malformed-origin, and forwarded-host spoofing checks remain in place.
- A temporary session saved one kick and one rotation in each quadrant: eight unique Events rows, four kicks, four rotations, and one of each movement per quadrant.
- Repeated session creation and duplicate movement requests did not create duplicate records.
- Session completion, fresh server reads, actual history/chart rendering, and opening the historical summary preserved those totals.
- Direct Google Sheets reads confirmed that all Sessions count columns evaluated numerically to `4,4,1,1,1,1,1,1,1,1`; the COUNTIFS formulas were also read and verified.
- Starting and completing a second temporary session left the original test session unchanged.
- Google briefly returned a request-limit error during simultaneous queue recovery and verification. The same stable IDs were retried successfully.
- Previously queued movements were saved successfully and appeared in history. Personal tracking counts are excluded from the repository.
- Only temporary test records were cleared afterward. Direct before/after comparisons confirmed all non-test records remained unchanged, with session totals matching their event records.
- A fresh local preview at `http://localhost:3000/` loaded saved sessions from Sheets after refresh, opened a recovered session summary, and was left ready with Start Tracking enabled.
- Credentials were used only locally for the server-side connection; private key and access token values were not displayed.

## Automated and local checks

The unit, TypeScript, build, and browser checks below passed. Browser scenarios use test-only HTTP fixtures to exercise the real interface and recovery logic; they do not verify a live Google Sheets connection. Live Google Sheets checks remain separate.

| Check | Status | Evidence |
| --- | --- | --- |
| TypeScript | Passed | `npm run typecheck` |
| Recovery tests | Passed | 10 tests, including pending intensity round-trip/merge, confirmation safeguards, legacy recovery, and the original movement recovery checks |
| Backend tests | Passed | 18 tests, including additive schema migration, intensity persistence/validation, duplicate retries, lost acknowledgements, and completion serialization |
| Origin validation tests | Passed | 33 tests, including the normalized-host regression, HTTPS/ports/IPv6, and rejected cross-site or spoofed origins |
| Credential and connection tests | Passed | 26 tests for pasted key formats, safe key validation, and distinct sign-in/network/timeout/access errors; generated test keys and mocked network only |
| Full unit test suite | Passed | `npm test` — 97 tests, including eight new intensity schema/persistence/recovery checks |
| Browser interaction tests | Passed | `npm run test:e2e` — 16 scenarios using test-only HTTP fixtures, including required/cancellable intensity, rating retry/refresh, start state, sound/haptics, gestures, recovery, history, and tab ownership |
| Production build | Passed | `npm run build` — Next.js 16.4.6 |
| Responsive overflow checks | Passed | Browser checks at 320, 390, 768, and 1440 px widths |
| Final compact-layout visual review | Passed | Inspected welcome, tracking, summary, and history screenshots, including the approved illustration and revised typography |
| Final production browser checks | Passed | All 16 scenarios passed against `next start`, including required intensity, keyboard wrapping/cancellation, refresh/retry, and saved summary/history |
| Production performance | Passed with a warning | 0 failures at 390/1440 px; approximately 331–332 KiB transfer, no long tasks or broken requests, layout shift 0.000; parsed JavaScript size warning retained |
| Presentation-template audit | Reviewed exceptions | 9 presentation/copy findings retained for the approved compact app and personal greeting; start-screen contrast, font loading, focus, collision, and touch-size checks pass. Details in [VISUAL-REVIEW.md](VISUAL-REVIEW.md) |

## Local HTTP smoke checks

These requests exercised the real local server without Google credentials:

| Request | Result |
| --- | --- |
| `GET /api/status` | 200, `configured: false`, with `Cache-Control: no-store` |
| `GET /api/sessions` | 503, `NOT_CONFIGURED` |
| Cross-origin session `POST` | 403; mutation rejected |

## Interaction and session acceptance

The checks below passed in browser fixtures and source review. Live storage verification is documented separately below.

- [x] Each quadrant’s tap records exactly one kick in that quadrant.
- [x] Holding for 550 ms records exactly one rotation and no kick.
- [x] A cancelled or dragged gesture does not record an accidental movement.
- [x] Touch and mouse interactions update the counts; feedback follows a successful recovery write.
- [x] Keyboard kick/hold controls work and have accessible labels.
- [x] Anatomical right is on the viewer’s left; position names remain available to assistive technology while the visible diagram uses icons.
- [x] Totals and quadrant counts use the same recorded-event calculation.
- [x] Refresh restores an active session and pending movements.
- [x] Save failures remain visible and pending records survive retry.
- [x] Retrying the same event does not count it twice.
- [x] Completion waits for saved events and a confirmed final summary.
- [x] A new session leaves earlier records unchanged.
- [x] Summary and history navigation do not discard an active session.
- [x] A recovery-storage write failure blocks recording instead of displaying an unprotected movement.
- [x] A second browser tab cannot record until the first tab releases ownership.

## History acceptance

- [x] Kick and rotation chart series use distinct colours and labelled tooltips.
- [x] Multiple sessions on the same day have distinguishable times.
- [x] Session records sort newest first and open their original summaries.
- [x] Empty data and failed data retrieval have different visible states and support retry.
- [x] Missing configuration is explained without fabricated history or false saved status.

## Live Google Sheets checklist

- [x] **Sessions** and **Events** exist with the requested headers.
- [x] One session and eight uniquely identified movement records were saved through the real app API.
- [x] Completion saved four kicks/four rotations, one of each per quadrant, and a completion timestamp.
- [x] Fresh reads and real history/summary views retained the original records and totals.
- [x] A second same-day session remained independent, with separate history/chart entries.
- [x] Duplicate retries produced no extra rows or counts.
- [x] Previously pending real movements survived refresh and saved after access/origin issues were resolved.
- [x] Temporary test data was removed without changing the user's records.
- [ ] An artificial full network outage has not been repeated against the live sheet; fixture tests cover this, while actual permission/rate-limit recovery was verified live.
- [ ] Spreadsheet access was not deliberately revoked again after successful setup; the original denied-access state and subsequent recovery were observed.
- [ ] After Vercel deployment, repeat a short session on a physical phone and inspect its rows. Deployment and physical-device checks remain pending.

## Scope and content review

The following items have been checked in the source; browser and live persistence checks are listed separately above.

- [x] The header welcomes Sowmya and replaces the old brand row and separate welcome heading.
- [x] A required visual 1–3 session intensity choice appears before completing a new session and remains visible in its saved summary/history.
- [x] Only welcome/tracking, summary, and history views are present.
- [x] The marked medical-note footer was removed from every app view following the user's review.
- [x] No thresholds, movement targets, health assessments, timers, or extra features are introduced.
- [x] Production records use Google Sheets; browser storage is a recovery mechanism.
- [x] Credentials are server-only environment variables; `.env.local` and downloaded key material must remain out of Git.
- [x] The user approved publishing the latest illustration, feedback, welcome, and intensity revision to GitHub. Google Sheets remains the backend; no Supabase or public-account implementation is included.
