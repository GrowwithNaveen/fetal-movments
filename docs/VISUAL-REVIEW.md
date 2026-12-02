# Visual review — persistent Undo last

GATE: OPEN 11 (rounds used up)

This revision implements the approved second Undo concept locally. The persistent tonal **Undo last** button sits beside outlined **Done for now**, below a small latest-movement caption. It stays outside the belly’s recording surface and has no timeout. The user requested no GitHub push until confirmation.

## Design and interaction

The existing cream/ivory, peach, warm-brown, coral, and muted-blue palette is retained. Nunito uses a 26px header, 14px gesture/caption text, 20px regional counts, 28px global numbers with 15px labels, 15px Undo text, and 16px Done text. Buttons are at least 52px high, with a 10px gap. The backward Undo arrow and explicit label remain distinct from the baby-in-orbit rotation icon.

Undo removes the newest kick or rotation and can be repeated until no active entries remain. Empty sessions show a disabled button. Completion, tab ownership, and browser-storage errors also disable it. Accepted removals immediately update totals and regions, clear stale +1 feedback, and show “Kick removed” or “Rotation removed” with the actual save state. Undo does not replay movement chimes. The intensity step and existing welcome/history/summary design remain.

No stock assets, additional marketing sections, invented product facts, or new external libraries were introduced. Voice stays brief, personal, and functional. Entrance, hover/press, keyboard focus, and reduced-motion behavior remain.

## Verification

All **119 unit tests**, TypeScript checks, the production build, and **23 production browser scenarios** pass. New tests cover latest-first corrections, saved history, offline/failed/lost-acknowledgement recovery, a delayed original upload, storage rejection, and completion safeguards. Backend tests verify the compatible UndoEvents ledger, interrupted writes, late originals, duplicate retries, and original-column preservation.

Screenshots were inspected at 390 and 320px for the persistent controls; broader browser scenarios cover 320, 390, 768, and 1440px. API fixtures isolate recorded test sessions from the live Sheet. The published app’s read-only connection/history endpoints were checked after restoring an unused preview header; its movement rows were preserved.

Performance at 390/1440px reports zero failures: approximately 331–348 KiB transferred, 264.2 KiB compressed JavaScript, no long tasks or broken requests, and layout shift 0.000. Parsed JavaScript retains the existing size warning (898.8 KiB, including the chart stack). Local CPU measurements are not mobile-network measurements.

## Open presentation findings

The completed audit retains eleven findings for the compact app layout and approved hierarchy:

1. **hero-screen:** the desktop card ends at 850px instead of exactly at a 900px viewport boundary.
2. **section-height:** the functional screen begins below the app header rather than at a whole-screen section boundary.
3. **container-edges / screen:** a narrow centered app shell replaces the kit’s wide desktop grid.
4. **container-edges / app shell:** header and changing views share the compact top-level container.
5. **container-edges / sync text:** the icon-and-text status is centered as one unit, so the text alone does not start on a page-grid line.
6. **container-edges / latest movement:** the approved single caption is centered beneath the totals.
7. **container-edges / figures:** total numbers are aligned within the two counter groups rather than the outer page edge.
8. **container-edges / Done:** the approved footer divides into Undo and Done instead of one full-width action.
9. **container-edges / SVG:** the belly keeps its own centered illustrated bounds.
10. **heading-scale:** the approved 28px figures are slightly larger than the 26px greeting; the surrounding labels and overall visual weight remain quieter.
11. **container:** the project uses `.app-shell` rather than the kit’s `.wrap` class.

Applied waivers are **copy-headline** for the requested personal greeting, **copy-fact** for omitting invented pre-session facts, and **moment-none** for preserving the task-focused tracker. Start-overlay and empty-area waivers did not match the audited active state. No checker or kit code was edited.

Retained warnings cover the centered start/footer controls (**stranded-action**), the icon/text status’s measured center (**centre-axis**), the approved pale tonal Undo surface (**button-contrast**, observed in an empty/disabled state), natural viewport cropping while the compact app scrolls (**fold-cut**), no social-preview image (**share-meta**), and the friendly greeting’s exclamation mark (**copy-exclaim**). Text contrast, touch size, focus visibility, collisions, and horizontal-overflow checks pass. These presentation-template findings do not replace the functional browser tests above.
