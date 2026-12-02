# Visual review — first local version

GATE: OPEN 15 (rounds used up)

Historical audit: the findings below were captured before the user's subsequent request to remove the medical-note footer. That shared footer has now been removed from the app; footer-specific findings below describe the earlier version.

The compact tracker follows the supplied app brief. The general presentation checker still reports 15 layout-template findings because it expects full-screen marketing sections and a wide desktop grid. These were reviewed and retained to preserve the requested centered, mobile-like app and visible safety note. The checker’s contrast and keyboard-focus findings were corrected. No tool or checker source was changed.

## Open layout-template findings

1. **hero-screen** — `main#main-content > div.view-enter "Wednesday 2 DecemberHello, Sowmya! Let’s"`: the hero ends at 841px on a 900px screen, 59px above the fold: it ends at the fold, 1px either way (SR-1)
2. **hero-screen** — `div.app-shell > footer.safety-note "This tracker is for personal record-keep"`: 32px of the next section shows on the first screen (from 868px on a 900px screen): nothing below the hero shows at load (SR-1)
3. **section-height** — `div.app-shell > footer.safety-note "This tracker is for personal record-keep"`: the section is 98px tall (0.1 screens), 802px short of one screen (900px): every section after the hero is one screen or two, 2px either way (SR-2)
4. **section-height** — `main#main-content > div.view-enter "Wednesday 2 DecemberHello, Sowmya! Let’s"`: the section starts at 145px, 145px below the screen grid (0 x 900px): sections start on whole screens (SR-2)
5. **one-section** — `div.app-shell > footer.safety-note "This tracker is for personal record-keep"`: the screen at scroll 131px (the top of section 1) shows 98px of section 2 and the content of 2 sections, over 24px each beside section 1: a screen shows one section (another may peek 8px, 24px WARN) (SR-4)
6. **one-section** — `main#main-content > div.view-enter "Wednesday 2 DecemberHello, Sowmya! Let’s"`: a <div> sits directly in <main>: every part of <main> is a <section> (SR-4)
7. **container-edges** — `div.app-shell > footer.safety-note "This tracker is for personal record-keep"`: the content of section 2 runs 537px from the left and 515px from the right (read from its outermost blocks: no .wrap): the page's container starts at 509px; 537 and 515px are not one margin; the margin is 64-120px at 1440px (one container, equal margins, 2px either way) (SR-6)
8. **container-edges** — `main#main-content > div.view-enter "Wednesday 2 DecemberHello, Sowmya! Let’s"`: the content of section 1 runs 509px from the left and 509px from the right (read from its outermost blocks: no .wrap): the margin is 64-120px at 1440px (one container, equal margins, 2px either way) (SR-6)
9. **container-edges** — `div.app-shell "Skip to trackerbaby movementtrackerWedne"`: a <div> at the top of the page, outside header.nav, main, footer.closing and nav.actionbar (SR-6)
10. **container-edges** — `div.view-enter > div.belly-wrap > div.body-directions > span:nth-of-type(1) "Your right"`: 1 text block starts on a left line at x 607, 98px from the container's left: text starts on the container's left, or on one split line (x 695, 732, 769) (SR-6)
11. **container-edges** — `main#main-content > div.view-enter > div.setup-notice > p "Google Sheets isn’t connected yet. You c"`: 1 text block starts on a left line at x 555, 46px from the container's left: text starts on the container's left, or on one split line (x 695, 732, 769) (SR-6)
12. **container-edges** — `div.view-enter > div.belly-wrap > div.belly-illustration > svg.belly-outline`: a <svg> over half the container wide runs 550-890px, not on the container's lines at 509-931px (SR-6)
13. **container-edges** — `main#main-content > div.view-enter > div.setup-notice "Google Sheets isn’t connected yet. You c"`: a box over half the container wide runs 515-925px, not on the container's lines at 509-931px (and 1 more like it: "Start Tracking") (SR-6)
14. **off-grid** — `div.app-shell > footer.safety-note > p "This tracker is for personal record-keep"`: left edge at 50px, 22px off the page margin at 28px (4 elements)
15. **container** — `page`: no .wrap

## Explicit exceptions

- **copy-headline** — The supplied product brief explicitly requires this personalised greeting for Sowmya in a task-focused app, rather than a sales headline.
- **moment-none** — The user explicitly limits the app to three functional views with a minimal vector belly and no additional screens; a marketing animation section would violate that scope.
- **row-lines** — The four touch regions intentionally sit inside the illustrated belly contour; stretching them to the page edges would break the requested central belly interaction.

## Retained warnings

- **fold-card** — the 480x961 card starts on the first screen and runs 96px past its bottom
- **centre-axis** — centred text 21px left of the middle of its box (699px against 720px)
- **copy-length** — 1 section over 90 words a screen outside the UI mocks ("Hello, Sowmya!" 110); 110 words a screen across the page (110 words in 1 screens): a tech page says it in about 80 or fewer
- **visual-caption** — a muted 13px line of 1 row sits 31px under the drawing (svg): it reads as a caption: "Tap for a kick"; no caption or description under any image, render or visual (house rule)
- **share-meta** — the head lacks og:image: a shared link shows no picture or title of its own
- **fold-cut** — a line of the hero text is sliced by the bottom of the first screen
- **copy-exclaim** — 1 line with an exclamation mark

Reasons: the app is intentionally centered and scrolls naturally; the supplied greeting, anatomy labels, interaction instructions, connection status, and medical note are required content. The welcome heading includes a small sun icon, which explains its text-only centering measurement. Link sharing is out of scope and no public domain or share image has been configured. At the narrowest viewport some content needs a short vertical scroll.

## Design and inspection

Software interface; cream, peach, muted coral, and powder blue drawn from the brief. Self-hosted Nunito. One custom SVG belly with anatomical labels, gentle entrance and gesture feedback, and reduced-motion support. No photographs, stand-ins, invented facts, additional marketing sections, or extra screens. Voice: personal, gentle, and concrete, based on the supplied text.

Inspected welcome, tracking, summary, and history screenshots. Browser scenarios confirm no horizontal overflow at 320, 390, 768, and 1440 px. The safety note remains in the shared footer. Live Google Sheets persistence has subsequently been verified; see ACCEPTANCE.md.

## Production performance

Measured on the local production build at 390 and 1440 px: 0 failures; approximately 343 KiB transferred, 260.5 KiB compressed JavaScript, 65.8 KiB fonts, no broken requests, no long tasks, and layout shift 0.000–0.004. The checker warns about 887.2 KiB of parsed JavaScript from the required application/chart stack. Local CPU timings are not a mobile-network benchmark.
