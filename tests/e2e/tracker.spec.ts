import { test, expect, type BrowserContext, type Locator, type Page } from "@playwright/test";
import type { MovementEvent, Session } from "../../src/lib/types";

// Test-only HTTP fixtures. Production always uses its server-side Sheets API.
async function sheetFixture(context: BrowserContext) {
  const state = {
    configured: true,
    sessions: new Map<string, Session>(),
    failEvents: false,
    loseNextAcknowledgement: false,
    failHistory: false,
    eventRequests: 0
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
    session.completedAt ||= request.postDataJSON().completedAt;
    return json({ session });
  });
  return state;
}

const quadrant = (page: Page, name = "Upper left") => page.getByRole("button", { name: `${name}: tap for a kick, hold for a rotation`, exact: true });
async function start(page: Page) {
  await page.goto("/");
  const button = page.getByRole("button", { name: "Start Tracking", exact: true });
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
  await expect(page.getByText("All moments saved to Google Sheets", { exact: true })).toBeVisible();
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
  await page.getByRole("button", { name: "Done for now" }).click();
  await expect(page.getByRole("heading", { name: "Lovely, little moments." })).toBeVisible();
  await counts(page, 2, 1);
  await page.screenshot({ path: ".taste-skill/shots/e2e-summary-390.png", fullPage: true });
  await expect(page.getByText("Session saved to Google Sheets", { exact: true })).toBeVisible();
  const firstSession = structuredClone([...sheet.sessions.values()][0]);
  expect(firstSession.completedAt).not.toBeNull();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("baby-movement-tracker:recovery:v1"))).toBeNull();
  await page.getByRole("button", { name: "Start New Session" }).click();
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
  await page.getByRole("button", { name: "Return to Current Session" }).click();
  await counts(page, 1, 0);
});

test("failed event survives refresh and saves once after retry", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await start(page);
  await expect(page.getByText("All moments saved to Google Sheets", { exact: true })).toBeVisible();
  sheet.failEvents = true;
  await quadrant(page).click();
  await expect(page.getByRole("button", { name: "Retry saving movements" })).toBeVisible();
  await expect(page.getByText("1 movement waiting to save", { exact: true })).toBeVisible();
  await page.reload();
  await counts(page, 1, 0);
  await expect(page.getByRole("button", { name: "Retry saving movements" })).toBeVisible();
  sheet.failEvents = false;
  await page.getByRole("button", { name: "Retry saving movements" }).click();
  await expect(page.getByText("All moments saved to Google Sheets", { exact: true })).toBeVisible();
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
  await page.getByRole("button", { name: "Done for now" }).click();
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
  await start(page);
  await expect(page.getByText("All moments saved to Google Sheets", { exact: true })).toBeVisible();
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("Storage unavailable", "QuotaExceededError"); }; });
  await quadrant(page).click();
  await counts(page, 0, 0);
  await expect(page.locator("main").getByRole("alert")).toContainText("Your browser couldn’t keep a recovery copy");
  expect([...sheet.sessions.values()][0].events).toHaveLength(0);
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
  await expect(page.locator(".session-row").first()).toContainText("1 rotations");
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
  await expect(page.getByText("All moments saved to Google Sheets", { exact: true })).toBeVisible();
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
  await expect(page.getByText("All moments saved to Google Sheets", { exact: true })).toHaveCount(0);
  await page.reload();
  await counts(page, 1, 0);
  await page.getByRole("button", { name: "Done for now" }).click();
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
  await expect(page.getByRole("button", { name: "Start Tracking", exact: true })).toBeEnabled();
  await noOverflow(page);
  await page.screenshot({ path: ".taste-skill/shots/e2e-welcome-390.png", fullPage: true });
  await page.getByRole("button", { name: "Start Tracking", exact: true }).tap();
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
