# Visual review — personal welcome and session intensity

GATE: OPEN 9 (rounds used up)

This is the last completed presentation audit. A later status query returned `GATE: OFF (no build active)` because that audit had finished; it did not replace its findings. No checker or kit source was changed.

The user-approved compact app remains centered on the hand-drawn belly. The old brand row and duplicate welcome title have been replaced by **Hi, Sowmya!** and a short secondary line. The original baby-in-orbit rotation SVG uses the same rounded stroke style as the footprint icon. Both icons appear consistently in the guide, regional counts, and movement feedback.

## Design and interaction

- Cream/ivory surfaces, pale peach belly and primary action, warm brown text (`#513B30`), softer brown illustration strokes (`#8C6853`), coral kicks (`#A64F37`), and muted blue rotations (`#3D6D85`).
- Self-hosted Nunito, weights 400–700. Header 26px/700, gesture instructions 14px/500, region counts 20px/600, total numbers 28px/700 with 15px/500 labels, and 17px/700 buttons. Small-screen adjustments retain 14px instructions.
- The centered **Start session** control keeps the belly inactive before starting. A recovered active session is retained. No visible anatomy names or duplicate region breakdown; accessible position descriptions and maternal left/right mapping remain.
- **Done for now** opens a visual intensity step: footprint icons gain one, two, or three motion arcs, with progressively stronger peach accents. Numeric labels and Gentle/Moderate/Strong text make the options understandable without color alone. There is no preselection. Save stays disabled until a choice, and Keep tracking/Escape cancels safely.
- The native dialog keeps background controls inert; explicit keyboard wrapping keeps Tab within its controls, and cancellation restores focus. The dialog approach follows the [HTML dialog documentation](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog).
- One gentle entrance, local movement feedback, hover/press responses, and reduced-motion support. No stock images, missing assets, invented product facts, shader effects, or additional marketing sections. Voice: warm, brief, and functional.

## Verification

All 97 unit tests, TypeScript checks, the production build, and all 16 production browser scenarios pass. Tests cover the required and cancellable intensity choice, keyboard navigation, accepted-movement feedback, refresh/retry preservation, confirmed session ratings, summary/history, gestures, recovery, and tab ownership. Browser fixtures isolate test sessions from live Google Sheets records.

Welcome, active tracking, summary, history, and intensity-step screenshots were reviewed. Browser scenarios verify widths of 320, 390, 768, and 1440px, including the 320px intensity chooser. The consistency audit passes text/button contrast, font loading, focus visibility, touch-target size, collisions, and horizontal overflow on the audited start screen. Physical speaker loudness and vibration still need a device check.

Production performance checks at 390/1440px report zero failures: approximately 331–332 KiB transferred, 263.2 KiB compressed JavaScript, 49.1 KiB fonts at initial load, no long tasks, no broken requests, and layout shift 0.000. Each width retains the existing parsed-JavaScript size warning (894.5 KiB, including the app/chart stack). Local CPU timings are not mobile-network measurements.

## Retained presentation findings

The nine open findings describe differences between this approved compact app and the checker's marketing-page layout:

1. **copy-headline:** the personal greeting does not name a product being sold. The user explicitly requested this greeting in place of the old brand/title.
2. **copy-fact:** the pre-session view contains no date, target, or numeric marketing fact. Counts and intensity values appear only in their relevant session states.
3. **empty-area:** open rows inside the fully rendered SVG belly are treated as blank space. That space contains the centered primary action and later the recording regions.
4. **hero-screen:** the desktop app card ends above the bottom of a 900px viewport instead of becoming a full-height marketing hero.
5. **section-height:** the functional view begins below its header instead of on a whole-screen section grid.
6. **container-edges / tracking screen:** the app uses its approved narrow shell with equal desktop margins instead of a wide marketing grid.
7. **container-edges / app shell:** the header and changing functional view share one compact container.
8. **container-edges / SVG:** the belly illustration stays within its own centered bounds instead of stretching across the card.
9. **container:** the app uses `.app-shell` instead of the kit's `.wrap` container.

Two waivers matched the completed audit: **moment-none** (extra marketing animation sections would contradict the minimal tracker) and **container-edges / Start session** (the user explicitly centered that control inside the belly). Earlier greeting/empty-area waiver targets did not match the updated elements, so those findings remain reported above. The current local waiver definitions have been updated for any later review without changing this completed report.

Three warnings remain: **stranded-action** for the intentionally centered start control, **share-meta** for the absent social-preview image, and **copy-exclaim** for the requested friendly greeting. The compact layout and personal copy are retained as approved.
