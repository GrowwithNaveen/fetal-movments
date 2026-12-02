import { test, expect, type BrowserContext, type Locator, type Page } from "@playwright/test";
import type { MovementEvent, Session } from "../../src/lib/types";

interface FeedbackProbe { contexts: number; notes: number[]; vibrations: number[][] }
declare global { interface Window { __movementFeedbackProbe: FeedbackProbe } }

async function feedbackFixture(context: BrowserContext) {
  await context.addInitScript(() => {
    const probe: FeedbackProbe = { contexts: 0, notes: [], vibrations: [] };
    window.__movementFeedbackProbe = probe;
    class TestAudioContext {
      state = "running";
      currentTime = 0;
      destination = {};
      constructor() { probe.contexts++; }
      resume() { this.state = "running"; return Promise.resolve(); }
      close() { this.state = "closed"; return Promise.resolve(); }
      createOscillator() {
        let frequency = 0;
        return {
          type: "sine", onended: null,
          frequency: { setValueAtTime(value: number) { frequency = value; } },
          connect() {}, disconnect() {}, stop() {},
          start() { probe.notes.push(frequency); }
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {}, disconnect() {}
        };
      }
    }
    Object.defineProperty(window, "AudioContext", { configurable: true, value: TestAudioContext });
    Object.defineProperty(navigator, "vibrate", { configurable: true, value(pattern: number | number[]) {
      probe.vibrations.push(Array.isArray(pattern) ? [...pattern] : [pattern]);
      return true;
    } });
  });
}

// Test-only HTTP fixtures. Production always uses its server-side Sheets API.
async function sheetFixture(context: BrowserContext) {
  const state = {
    configured: true,
    sessions: new Map<string, Session>(),
    failEvents: false,
    loseNextAcknowledgement: false,
    failHistory: false,
    failCompletion: false,
    eventRequests: 0,
    completionRequests: [] as Array<{ completedAt: string; intensity?: number }>
  };
  await context.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (value: unknown, status = 200) => route.fulfill({ status, json: value });
    if (path === "/api/status") return json({ configured: state.configured });
    if (!state.configured) return json({ error: "Google Sheets isn’t connected yet.", code: "NOT_CONFIGURED" }, 503);
    if (path === "/api/sessions" && request.method() === "GET") {
      if (state.failHistory) return json({ error: "We couldn’t load your history. Please try again.", code: "UNAVAILABLE" }, 503);
      return json({ sessions: [...state.sessions.values()] });
    }
    if (path === "/api/sessions" && request.method() === "POST") {
      const body = request.postDataJSON();
      if (!state.sessions.has(body.id)) state.sessions.set(body.id, { ...body, completedAt: null, events: [] });
      return json({ session: state.sessions.get(body.id) });
    }
    const match = path.match(/^\/api\/sessions\/([^/]+)(?:\/(events|complete))?$/);
    const session = match && state.sessions.get(match[1]);
    if (!match || !session) return json({ error: "Session not found.", code: "NOT_FOUND" }, 404);
    if (!match[2]) return json({ session });
    if (match[2] === "events") {
      state.eventRequests++;
      if (state.failEvents) return json({ error: "We couldn’t save just now. Your pending movements are kept on this device.", code: "UNAVAILABLE" }, 503);
      const event = request.postDataJSON() as MovementEvent;
      if (!session.events.some(existing => existing.id === event.id)) session.events.push(event);
      if (state.loseNextAcknowledgement) {
        state.loseNextAcknowledgement = false;
        return json({ error: "The connection was interrupted. Your movement is waiting for confirmation.", code: "UNAVAILABLE" }, 503);
      }
      return json({ event });
    }
    const completion = request.postDataJSON();
    state.completionRequests.push(completion);
    if (state.failCompletion) return json({ error: "We couldn’t confirm your saved session. Please retry.", code: "UNAVAILABLE" }, 503);
    if (!session.completedAt) {
      session.completedAt = completion.completedAt;
      session.intensity = completion.intensity;
    }
    return json({ session });
  });
  return state;
}

const quadrant = (page: Page, name = "Upper left") => page.getByRole("button", { name: `${name}: tap for a kick, hold for a rotation`, exact: true });
async function start(page: Page) {
  await page.goto("/");
  const button = page.getByRole("button", { name: "Start session", exact: true });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(quadrant(page)).toBeVisible();
}
async function hold(page: Page, target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("Quadrant is not visible");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
}
async function counts(page: Page, kicks: number, rotations: number) {
  await expect(page.getByTestId("kick-count")).toHaveText(String(kicks));
  await expect(page.getByTestId("rotation-count")).toHaveText(String(rotations));
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

const intensityDialog = (page: Page) => page.getByRole("dialog", { name: "How strong did the movements feel?", exact: true });
const intensityNames = { 1: "1 — Gentle", 2: "2 — Moderate", 3: "3 — Strong" } as const;
async function finish(page: Page, intensity: 1 | 2 | 3 = 2) {
  await page.getByRole("button", { name: "Done for now" }).click();
  const dialog = intensityDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: intensityNames[intensity], exact: true }).check();
  await dialog.getByRole("button", { name: "Save session", exact: true }).click();
}

test("opening the app waits for the centered Start session action before accepting movements", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await page.goto("/");
  const startButton = page.locator(".belly-illustration").getByRole("button", { name: "Start session", exact: true });
  await expect(startButton).toBeEnabled();
  await expect(page.locator("header").getByRole("heading", { name: "Hi, Sowmya!", exact: true })).toBeVisible();
  await expect(page.locator("header").getByText(/let.s track your little one\./i)).toBeVisible();
  await expect(page.getByText("Movement tracker", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Ready when you are", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /tap for a kick, hold for a rotation/ })).toHaveCount(0);
  await expect(page.getByTestId("kick-count")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Done for now" })).toHaveCount(0);
  await page.locator(".belly-illustration").click({ position: { x: 50, y: 80 } });
  expect(sheet.sessions.size).toBe(0);
  expect(sheet.eventRequests).toBe(0);
  await startButton.click();
  await counts(page, 0, 0);
  await expect(startButton).toHaveCount(0);
  await expect(page.getByRole("button", { name: /tap for a kick, hold for a rotation/ })).toHaveCount(4);
  await expect(page.getByText(/^(Upper|Lower) (right|left)$/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Around your belly" })).toHaveCount(0);
  await quadrant(page).click();
  await counts(page, 1, 0);
});

test("session intensity requires a choice and can be cancelled without completing or changing movements", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await start(page);
  await quadrant(page).click();
  await counts(page, 1, 0);
  const done = page.getByRole("button", { name: "Done for now", exact: true });
  await done.click();
  const dialog = intensityDialog(page);
  await expect(dialog).toBeVisible();
  const radios = dialog.getByRole("radio");
  await expect(radios).toHaveCount(3);
  for (const radio of await radios.all()) await expect(radio).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "Save session", exact: true })).toBeDisabled();
  expect([...sheet.sessions.values()][0].completedAt).toBeNull();
  expect(sheet.completionRequests).toHaveLength(0);

  await dialog.getByRole("radio", { name: "1 — Gentle", exact: true }).check();
  await expect(dialog.getByRole("button", { name: "Save session", exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "Keep tracking", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(done).toBeFocused();
  await counts(page, 1, 0);
  expect([...sheet.sessions.values()][0].completedAt).toBeNull();

  await done.click();
  for (const radio of await dialog.getByRole("radio").all()) await expect(radio).not.toBeChecked();
  await dialog.getByRole("radio", { name: "1 — Gentle", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("radio", { name: "2 — Moderate", exact: true })).toBeChecked();
  for (let index = 0; index < 7; index++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest("dialog, [role='dialog']"))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(done).toBeFocused();
  await counts(page, 1, 0);
  expect(sheet.completionRequests).toHaveLength(0);
});

test("a selected intensity survives failed completion, refresh, retry and historical summary", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  sheet.failCompletion = true;
  await start(page);
  await quadrant(page).click();
  await finish(page, 3);
  await expect(page.getByRole("button", { name: "Retry saving movements" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Waiting to save session" })).toBeDisabled();
  expect([...sheet.sessions.values()][0].completedAt).toBeNull();
  expect(sheet.completionRequests[0].intensity).toBe(3);
  await page.reload();
  await counts(page, 1, 0);
  await expect(page.getByRole("button", { name: "Retry saving movements" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Waiting to save session" })).toBeDisabled();
  expect(sheet.completionRequests.every(request => request.intensity === 3)).toBe(true);

  sheet.failCompletion = false;
  await page.getByRole("button", { name: "Retry saving movements" }).click();
  await expect(page.getByRole("heading", { name: "Lovely, little moments." })).toBeVisible();
  await expect(page.locator(".summary-content").getByText("Session intensity", { exact: true })).toBeVisible();
  await expect(page.locator(".summary-content").getByText("3 — Strong", { exact: true })).toBeVisible();
  expect([...sheet.sessions.values()][0].intensity).toBe(3);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("baby-movement-tracker:recovery:v1"))).toBeNull();
  await page.reload();
  await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.locator(".session-row")).toHaveCount(1);
  await expect(page.locator(".session-row")).toContainText("Intensity 3/3");
  await page.locator(".session-row").click();
  await counts(page, 1, 0);
  await expect(page.locator(".summary-content").getByText("3 — Strong", { exact: true })).toBeVisible();
});

test("accepted kicks and rotations have distinct feedback, and sound preference survives refresh", async ({ page, context }) => {
  await sheetFixture(context);
  await feedbackFixture(context);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.__movementFeedbackProbe)).toEqual({ contexts: 0, notes: [], vibrations: [] });
  await page.getByRole("button", { name: "Start session", exact: true }).click();
  await expect(quadrant(page)).toBeVisible();
  expect(await page.evaluate(() => window.__movementFeedbackProbe.notes)).toEqual([]);

  await quadrant(page).click();
  await counts(page, 1, 0);
  const kick = await page.evaluate(() => structuredClone(window.__movementFeedbackProbe));
  expect(kick.notes).toHaveLength(1);
  expect(kick.vibrations).toHaveLength(1);
  await hold(page, quadrant(page, "Lower right"));
  await counts(page, 1, 1);
  const rotation = await page.evaluate(() => structuredClone(window.__movementFeedbackProbe));
  expect(rotation.notes).toHaveLength(3);
  expect(rotation.notes[1]).not.toBe(rotation.notes[2]);
  expect(rotation.vibrations).toHaveLength(2);
  expect(rotation.vibrations[1]).not.toEqual(rotation.vibrations[0]);

  const mute = page.getByRole("button", { name: "Mute movement sounds" });
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await mute.click();
  await expect(page.getByRole("button", { name: "Enable movement sounds" })).toHaveAttribute("aria-pressed", "false");
  await quadrant(page).click();
  await counts(page, 2, 1);
  const muted = await page.evaluate(() => structuredClone(window.__movementFeedbackProbe));
  expect(muted.notes).toHaveLength(3);
  expect(muted.vibrations).toHaveLength(3);

  await page.reload();
  await counts(page, 2, 1);
  await expect(page.getByRole("button", { name: "Enable movement sounds" })).toHaveAttribute("aria-pressed", "false");
  await quadrant(page).click();
  await counts(page, 3, 1);
  expect(await page.evaluate(() => window.__movementFeedbackProbe.notes)).toEqual([]);
  await page.getByRole("button", { name: "Enable movement sounds" }).click();
  await quadrant(page).click();
  await counts(page, 4, 1);
  expect(await page.evaluate(() => window.__movementFeedbackProbe.notes)).toHaveLength(1);
});

test("unavailable sound or vibration never prevents tracking or saving", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await context.addInitScript(() => {
    Object.defineProperty(window, "AudioContext", { configurable: true, value: class { constructor() { throw new Error("Audio unavailable"); } } });
    Object.defineProperty(navigator, "vibrate", { configurable: true, value() { throw new Error("Haptics unavailable"); } });
  });
  await start(page);
  await quadrant(page).click();
  await hold(page, quadrant(page));
  await counts(page, 1, 1);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect([...sheet.sessions.values()][0].events).toHaveLength(2);
});

test("mouse taps, holds, drag cancellation and keyboard each record exactly the intended event", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await start(page);
  for (const name of ["Upper left", "Upper right", "Lower left", "Lower right"]) await quadrant(page, name).click();
  await counts(page, 4, 0);
  await hold(page, quadrant(page, "Lower right"));
  await counts(page, 4, 1);

  const box = await quadrant(page).boundingBox();
  if (!box) throw new Error("Missing target");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, { steps: 3 });
  await page.mouse.up();
  await counts(page, 4, 1);

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await quadrant(page).dispatchEvent("pointercancel");
  await page.mouse.up();
  await counts(page, 4, 1);

  await quadrant(page).focus();
  await page.keyboard.press("Enter");
  await counts(page, 5, 1);
  await page.keyboard.down("Space");
  await page.waitForTimeout(650);
  await page.keyboard.up("Space");
  await counts(page, 5, 2);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  const events = [...sheet.sessions.values()][0].events;
  expect(events).toHaveLength(7);
  for (const key of ["upper_left", "upper_right", "lower_left", "lower_right"]) expect(events.some(event => event.type === "kick" && event.quadrant === key)).toBe(true);
  expect(events.filter(event => event.type === "rotation").map(event => event.quadrant)).toEqual(["lower_right", "upper_left"]);
});

test("summary, a fresh session, history series and historical summary retain independent counts", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await start(page);
  await quadrant(page).click();
  await quadrant(page, "Lower right").click();
  await hold(page, quadrant(page));
  await finish(page);
  await expect(page.getByRole("heading", { name: "Lovely, little moments." })).toBeVisible();
  await counts(page, 2, 1);
  await page.screenshot({ path: ".taste-skill/shots/e2e-summary-390.png", fullPage: true });
  await expect(page.getByText("Session saved to Google Sheets", { exact: true })).toBeVisible();
  const firstSession = structuredClone([...sheet.sessions.values()][0]);
  expect(firstSession.completedAt).not.toBeNull();
  expect(firstSession.intensity).toBe(2);
  await expect(page.locator(".summary-content").getByText("2 — Moderate", { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("baby-movement-tracker:recovery:v1"))).toBeNull();
  await page.getByRole("button", { name: "Start new session" }).click();
  await counts(page, 0, 0);
  await quadrant(page, "Upper right").click();
  await counts(page, 1, 0);
  expect(sheet.sessions.get(firstSession.id)).toEqual(firstSession);
  await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.getByRole("heading", { name: "Movement history" })).toBeVisible();
  await expect(page.locator(".session-row")).toHaveCount(1);
  await expect(page.locator(".chart-legend")).toContainText("Kicks");
  await expect(page.locator(".chart-legend")).toContainText("Rotations");
  await expect(page.locator(".recharts-bar")).toHaveCount(2);
  await page.locator(".session-row").click();
  await counts(page, 2, 1);
  await expect(page.locator(".summary-content").getByText("2 — Moderate", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Return to Current Session" }).click();
  await counts(page, 1, 0);
});

test("failed event survives refresh and saves once after retry", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await start(page);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  sheet.failEvents = true;
  await quadrant(page).click();
  await expect(page.getByRole("button", { name: "Retry saving movements" })).toBeVisible();
  await expect(page.getByText("1 movement waiting to save", { exact: true })).toBeVisible();
  await page.reload();
  await counts(page, 1, 0);
  await expect(page.getByRole("button", { name: "Retry saving movements" })).toBeVisible();
  sheet.failEvents = false;
  await page.getByRole("button", { name: "Retry saving movements" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect([...sheet.sessions.values()][0].events).toHaveLength(1);
  await page.reload();
  await counts(page, 1, 0);
  expect([...sheet.sessions.values()][0].events).toHaveLength(1);
});

test("completion waits for unsaved movements before showing a saved summary", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await start(page);
  sheet.failEvents = true;
  await quadrant(page).click();
  await finish(page);
  await expect(page.getByRole("button", { name: "Waiting to save session" })).toBeDisabled();
  await expect(page.getByRole("heading", { name: "Lovely, little moments." })).toHaveCount(0);
  expect([...sheet.sessions.values()][0].completedAt).toBeNull();
  sheet.failEvents = false;
  await page.getByRole("button", { name: "Retry saving movements" }).click();
  await expect(page.getByRole("heading", { name: "Lovely, little moments." })).toBeVisible();
  await counts(page, 1, 0);
});

test("a browser recovery write failure does not record an unprotected movement", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await feedbackFixture(context);
  await start(page);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("Storage unavailable", "QuotaExceededError"); }; });
  await quadrant(page).click();
  await counts(page, 0, 0);
  await expect(page.locator("main").getByRole("alert")).toContainText("Your browser couldn’t keep a recovery copy");
  expect([...sheet.sessions.values()][0].events).toHaveLength(0);
  expect(await page.evaluate(() => window.__movementFeedbackProbe.notes)).toEqual([]);
  expect(await page.evaluate(() => window.__movementFeedbackProbe.vibrations)).toEqual([]);
  await expect(page.getByRole("button", { name: "Done for now" })).toBeDisabled();
});

test("same-day historical sessions have distinct times, newest-first rows and a two-series tooltip", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  for (const [index, time] of ["08:00", "09:30"].entries()) {
    const id = `history-session-${index}`;
    const event: MovementEvent = { id: `history-event-${index}`, sessionId: id, type: index ? "rotation" : "kick", quadrant: "upper_left", recordedAt: `2026-12-01T${time}:30.000Z` };
    sheet.sessions.set(id, { id, startedAt: `2026-12-01T${time}:00.000Z`, completedAt: `2026-12-01T${time}:59.000Z`, events: [event] });
  }
  await page.goto("/");
  await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.locator(".session-row")).toHaveCount(2);
  await expect(page.locator(".session-row").first()).toContainText("1 rotation");
  expect(await page.locator(".session-time").allTextContents()).toHaveLength(2);
  const times = await page.locator(".session-time").allTextContents();
  expect(times[0]).not.toBe(times[1]);
  const bar = page.locator(".recharts-bar-rectangle path").first();
  await expect(bar).toBeVisible();
  await bar.hover();
  await expect(page.locator(".recharts-tooltip-wrapper")).toBeVisible();
  await expect(page.locator(".recharts-tooltip-wrapper")).toContainText("Kicks");
  await expect(page.locator(".recharts-tooltip-wrapper")).toContainText("Rotations");
});

test("lost acknowledgement reconciles from the server without duplicating a saved movement", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await start(page);
  sheet.loseNextAcknowledgement = true;
  await quadrant(page, "Lower left").click();
  await expect(page.getByRole("button", { name: "Retry saving movements" })).toBeVisible();
  await counts(page, 1, 0);
  await page.reload();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await counts(page, 1, 0);
  expect([...sheet.sessions.values()][0].events).toHaveLength(1);
  expect(sheet.eventRequests).toBe(1);
});

test("missing configuration stays explicit and never claims pending movements are saved", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  sheet.configured = false;
  await start(page);
  await quadrant(page).click();
  await counts(page, 1, 0);
  await expect(page.getByText("Google Sheets isn’t connected yet.", { exact: true })).toBeVisible();
  await expect(page.getByText("1 movement waiting to save", { exact: true })).toBeVisible();
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0);
  await page.reload();
  await counts(page, 1, 0);
  await finish(page);
  await expect(page.getByRole("button", { name: "Waiting to save session" })).toBeDisabled();
  await expect(page.getByRole("heading", { name: "Lovely, little moments." })).toHaveCount(0);
  expect(sheet.sessions.size).toBe(0);
});

test("a second tab cannot record, then takes ownership after the first tab closes", async ({ page, context }) => {
  await sheetFixture(context);
  await start(page);
  await quadrant(page).click();
  const second = await context.newPage();
  await second.goto("/");
  await expect(second.getByText("Your tracker is open in another tab. Use that tab to keep recording.")).toBeVisible();
  await expect(second.getByRole("button", { name: "Done for now" })).toBeDisabled();
  await expect(quadrant(second)).toHaveCount(0);
  await page.close();
  await expect(quadrant(second)).toBeVisible({ timeout: 7_000 });
  await counts(second, 1, 0);
  await quadrant(second).click();
  await counts(second, 2, 0);
});

test("empty and failed historical states support retry", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await page.goto("/");
  await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.getByText("Your tracking history will appear here as you record your baby’s movements.")).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  sheet.failHistory = true;
  await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.getByRole("heading", { name: "History needs a moment" })).toBeVisible();
  sheet.failHistory = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Your story starts here" })).toBeVisible();
});

test("touch input records once and responsive views stay within 320, 390, 768 and 1440 px", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  await sheetFixture(context);
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
  await noOverflow(page);
  await page.screenshot({ path: ".taste-skill/shots/e2e-welcome-390.png", fullPage: true });
  await page.getByRole("button", { name: "Start session", exact: true }).tap();
  await quadrant(page).tap();
  await counts(page, 1, 0);
  const cdp = await context.newCDPSession(page);
  const target = await quadrant(page, "Upper right").boundingBox();
  if (!target) throw new Error("Missing touch target");
  const touchPoints = [{ x: target.x + target.width / 2, y: target.y + target.height / 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
  await page.waitForTimeout(650);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await counts(page, 1, 1);
  const other = await quadrant(page, "Lower left").boundingBox();
  const secondary = await quadrant(page, "Lower right").boundingBox();
  if (!other || !secondary) throw new Error("Missing touch quadrants");
  const multiTouch = [
    { x: other.x + other.width / 2, y: other.y + other.height / 2, id: 1 },
    { x: secondary.x + secondary.width / 2, y: secondary.y + secondary.height / 2, id: 2 }
  ];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: multiTouch });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await counts(page, 2, 1);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  await counts(page, 2, 1);
  await page.screenshot({ path: ".taste-skill/shots/e2e-active-390.png", fullPage: true });
  await page.setViewportSize({ width: 320, height: 740 });
  await noOverflow(page);
  await page.screenshot({ path: ".taste-skill/shots/e2e-active-320.png", fullPage: true });
  await page.getByRole("button", { name: "Done for now" }).tap();
  await expect(intensityDialog(page)).toBeVisible();
  await noOverflow(page);
  await page.screenshot({ path: ".taste-skill/shots/e2e-intensity-320.png", fullPage: true });
  await intensityDialog(page).getByRole("radio", { name: "2 — Moderate", exact: true }).check();
  await intensityDialog(page).getByRole("button", { name: "Save session", exact: true }).tap();
  await expect(page.getByRole("heading", { name: "Lovely, little moments." })).toBeVisible();
  await noOverflow(page);
  await page.getByRole("button", { name: "View movement history" }).tap();
  await expect(page.locator(".session-row")).toHaveCount(1);
  await noOverflow(page);
  await page.screenshot({ path: ".taste-skill/shots/e2e-history-320.png", fullPage: true });
  await page.setViewportSize({ width: 768, height: 1024 });
  await noOverflow(page);
  await page.screenshot({ path: ".taste-skill/shots/e2e-history-768.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Back", exact: true }).tap();
  await noOverflow(page);
  await page.screenshot({ path: ".taste-skill/shots/e2e-desktop-1440.png", fullPage: true });
  await context.close();
});
