import { test, expect, type BrowserContext, type Locator, type Page } from "@playwright/test";
import type { MovementEvent, Session } from "../../packages/tracker/src/types";
import { createRecovery, requestCompletion, undoLastMovement, type Recovery } from "../../packages/tracker/src/recovery";

interface FeedbackProbe { contexts: number; notes: number[]; vibrations: number[][] }
declare global { interface Window { __movementFeedbackProbe: FeedbackProbe; __suspendMovementAudio: () => void } }

async function feedbackFixture(context: BrowserContext, resumeDelayMs = 0) {
  await context.addInitScript(({ resumeDelayMs }) => {
    const probe: FeedbackProbe = { contexts: 0, notes: [], vibrations: [] };
    window.__movementFeedbackProbe = probe;
    class TestAudioContext {
      state = "running";
      currentTime = 0;
      destination = {};
      constructor() {
        probe.contexts++;
        window.__suspendMovementAudio = () => { this.state = "suspended"; };
      }
      resume() {
        if (!resumeDelayMs) { this.state = "running"; return Promise.resolve(); }
        return new Promise<void>(resolve => setTimeout(() => { this.state = "running"; resolve(); }, resumeDelayMs));
      }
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
  }, { resumeDelayMs });
}

// Every API request is intercepted. These scenarios never touch the live Sheet.
async function sheetFixture(context: BrowserContext) {
  const state = {
    configured: true, failHistory: false, failSubmit: false, loseSubmitAck: false,
    failDelete: false, loseDeleteAck: false, omitNotes: false,
    holdSubmit: false, releaseSubmit: null as (() => void) | null,
    sessions: new Map<string, Session>(), deleted: new Set<string>(),
    submissions: [] as Recovery[], deletions: [] as string[], writes: [] as string[]
  };
  await context.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (value: unknown, status = 200) => route.fulfill({ status, json: value });
    if (request.method() !== "GET") state.writes.push(path);
    if (path === "/api/status") return json({ configured: state.configured });
    if (!state.configured) return json({ error: "Google Sheets isn’t connected yet.", code: "NOT_CONFIGURED" }, 503);
    if (path === "/api/sessions" && request.method() === "GET") {
      if (state.failHistory) return json({ error: "We couldn’t load your history. Please try again.", code: "UNAVAILABLE" }, 503);
      return json({ sessions: [...state.sessions.values()].filter(session => !state.deleted.has(session.id)) });
    }
    const submit = path.match(/^\/api\/sessions\/([^/]+)\/submit$/);
    if (submit) {
      const recovery = request.postDataJSON() as Recovery;
      state.submissions.push(structuredClone(recovery));
      if (state.failSubmit) return json({ error: "Upload interrupted. Your session is still on this device.", code: "UNAVAILABLE" }, 503);
      if (state.deleted.has(submit[1])) return json({ error: "This session was deleted. Your local copy has been kept.", code: "SESSION_DELETED" }, 409);
      if (state.holdSubmit) { state.holdSubmit = false; await new Promise<void>(resolve => { state.releaseSubmit = resolve; }); }
      const previous = state.sessions.get(submit[1]);
      if (!previous?.completedAt) {
        const events = new Map((previous?.events ?? []).map(event => [event.id, event]));
        for (const event of recovery.session.events) events.set(event.id, event);
        for (const id of recovery.session.undoneEventIds ?? []) events.delete(id);
        state.sessions.set(submit[1], { ...structuredClone(recovery.session), events: [...events.values()], completedAt: recovery.completionRequestedAt });
      }
      if (state.loseSubmitAck) { state.loseSubmitAck = false; return json({ error: "Confirmation interrupted. Please retry.", code: "UNAVAILABLE" }, 503); }
      const session = structuredClone(state.sessions.get(submit[1])!);
      if (state.omitNotes) delete session.notes;
      return json({ session });
    }
    const deletion = path.match(/^\/api\/sessions\/([^/]+)\/delete$/);
    if (deletion) {
      state.deletions.push(deletion[1]);
      if (state.failDelete) return json({ error: "Deletion unavailable. Nothing has changed.", code: "UNAVAILABLE" }, 503);
      state.deleted.add(deletion[1]);
      if (state.loseDeleteAck) { state.loseDeleteAck = false; return json({ error: "Deletion confirmation interrupted. Please retry.", code: "UNAVAILABLE" }, 503); }
      return json({ deleted: true });
    }
    return json({ error: "Unexpected request in completion-only flow.", code: "UNEXPECTED_REQUEST" }, 404);
  });
  return state;
}

const quadrant = (page: Page, name = "Upper left") => page.getByRole("button", { name: `${name}: tap for a kick, hold for a rotation`, exact: true });
const undoButton = (page: Page) => page.getByRole("button", { name: "Undo last", exact: true });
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
  await page.getByRole("button", { name: "Complete session" }).click();
  const dialog = intensityDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: intensityNames[intensity], exact: true }).check();
  await dialog.getByRole("button", { name: "Save session", exact: true }).click();
}

function missingSessionRecovery(): Recovery {
  const sessionId = "00000000-0000-4000-8000-000000000001";
  const events: MovementEvent[] = Array.from({ length: 47 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${(index + 2).toString(16).padStart(12, "0")}`,
    sessionId, type: index >= 41 && index <= 45 ? "rotation" : "kick", quadrant: "lower_right",
    recordedAt: "2026-12-02T08:01:00.000Z"
  }));
  const saved = createRecovery({ id: sessionId, startedAt: "2026-12-02T08:00:00.000Z", completedAt: null, events }, true);
  return requestCompletion(undoLastMovement(saved, "2026-12-02T08:02:00.000Z"), 2, "2026-12-02T08:03:00.000Z");
}

async function seedMissingSession(context: BrowserContext, recovery = missingSessionRecovery()) {
  await context.addInitScript(copy => {
    const key = "baby-movement-tracker:recovery:v1";
    if (!sessionStorage.getItem("seeded-recovery")) { localStorage.setItem(key, JSON.stringify(copy)); sessionStorage.setItem("seeded-recovery", "true"); }
  }, recovery);
  return recovery;
}

test("movements and undo stay local across refresh, then upload once with their exact timestamps and notes", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await start(page);
  await quadrant(page).click();
  await hold(page, quadrant(page, "Lower right"));
  await counts(page, 1, 1);
  await undoButton(page).click();
  await counts(page, 1, 0);
  await expect(page.getByText("Rotation removed · Saved on this device", { exact: true })).toBeVisible();
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem("baby-movement-tracker:recovery:v1")!)) as Recovery;
  expect(sheet.writes).toEqual([]);
  expect(sheet.sessions.size).toBe(0);
  await page.reload();
  await counts(page, 1, 0);
  await page.getByRole("button", { name: "Complete session", exact: true }).click();
  await intensityDialog(page).getByLabel("Notes (optional)").fill("After dinner\nFelt on the right");
  await intensityDialog(page).getByRole("radio", { name: "2 — Moderate", exact: true }).check();
  await intensityDialog(page).getByRole("button", { name: "Save session", exact: true }).click();
  await expect(page.getByText("Session saved to Google Sheets", { exact: true })).toBeVisible();
  await counts(page, 1, 0);
  expect(sheet.submissions).toHaveLength(1);
  expect(sheet.writes).toEqual([`/api/sessions/${before.session.id}/submit`]);
  expect(sheet.submissions[0].session.events).toEqual(before.session.events);
  expect(sheet.submissions[0].pendingUndos).toEqual(before.pendingUndos);
  await expect(page.locator(".summary-notes")).toContainText("After dinner\nFelt on the right");
  expect(await page.evaluate(() => localStorage.getItem("baby-movement-tracker:recovery:v1"))).toBeNull();
  expect(await page.evaluate(id => !!localStorage.getItem(`baby-movement-tracker:recovery:v1:submitted:${id}`), before.session.id)).toBe(true);
  await page.reload();
  await page.getByRole("button", { name: "View movement history" }).click();
  await page.locator(".session-row").click();
  await expect(page.locator(".summary-notes")).toContainText("After dinner");
});

test("intensity is required and notes survive returning to tracking and refreshing", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await start(page); await quadrant(page).click();
  await page.getByRole("button", { name: "Complete session", exact: true }).click();
  const dialog = intensityDialog(page);
  await expect(dialog.getByRole("button", { name: "Save session", exact: true })).toBeDisabled();
  await dialog.getByLabel("Notes (optional)").fill("Remember this session");
  await dialog.getByRole("button", { name: "Back to tracking" }).click();
  await counts(page, 1, 0);
  await page.reload();
  await page.getByRole("button", { name: "Complete session", exact: true }).click();
  await expect(dialog.getByLabel("Notes (optional)")).toHaveValue("Remember this session");
  await dialog.getByRole("radio", { name: "1 — Gentle", exact: true }).check();
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  expect(sheet.writes).toEqual([]);
});

test("cancel requires confirmation and discards a local session without writing to Sheets", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await start(page); await quadrant(page).click();
  await page.getByRole("button", { name: "Cancel session", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Cancel this session?" });
  await expect(dialog).toContainText("1 kick and 0 rotations");
  await dialog.getByRole("button", { name: "Keep session", exact: true }).click();
  await counts(page, 1, 0);
  await page.getByRole("button", { name: "Cancel session", exact: true }).click();
  await dialog.getByRole("button", { name: "Cancel session", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
  expect(sheet.writes).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("baby-movement-tracker:recovery:v1"))).toBeNull();
  await page.reload();
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
});

for (const lostAck of [false, true]) test(`completion survives ${lostAck ? "a lost acknowledgement" : "a failed upload"}, refresh and an exact retry`, async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  sheet.failSubmit = !lostAck; sheet.loseSubmitAck = lostAck;
  await start(page); await quadrant(page).click();
  await page.getByRole("button", { name: "Complete session", exact: true }).click();
  await intensityDialog(page).getByLabel("Notes (optional)").fill("Keep me safe");
  await intensityDialog(page).getByRole("radio", { name: "3 — Strong", exact: true }).check();
  await intensityDialog(page).getByRole("button", { name: "Save session", exact: true }).click();
  await expect(page.getByText("Completed · waiting to upload", { exact: true })).toBeVisible();
  const submitted = structuredClone(sheet.submissions[0]);
  await expect(page.getByRole("button", { name: "Cancel session", exact: true })).toBeDisabled();
  await expect(undoButton(page)).toBeDisabled();
  sheet.failSubmit = true;
  await page.reload();
  await counts(page, 1, 0);
  await expect(page.getByText("Completed · waiting to upload", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry saving session" })).toBeVisible();
  sheet.failSubmit = false;
  await page.getByRole("button", { name: "Retry saving session" }).click();
  await expect(page.getByText("Session saved to Google Sheets", { exact: true })).toBeVisible();
  expect(sheet.sessions.size).toBe(1);
  expect(sheet.submissions.every(value => JSON.stringify(value) === JSON.stringify(submitted))).toBe(true);
  await expect(page.locator(".summary-notes")).toContainText("Keep me safe");
});

test("an in-flight submission freezes the snapshot and disables cancellation and recording", async ({ page, context }) => {
  const sheet = await sheetFixture(context); sheet.holdSubmit = true;
  await start(page); await quadrant(page).click(); await finish(page);
  await expect.poll(() => sheet.submissions.length).toBe(1);
  await expect(undoButton(page)).toBeDisabled();
  await expect(page.getByRole("button", { name: "Cancel session", exact: true })).toBeDisabled();
  await expect(quadrant(page)).toHaveCount(0);
  const snapshot = structuredClone(sheet.submissions[0]);
  sheet.releaseSubmit?.();
  await expect(page.getByText("Session saved to Google Sheets", { exact: true })).toBeVisible();
  expect(sheet.sessions.get(snapshot.session.id)?.events).toEqual(snapshot.session.events);
});

test("cancelling an older uploaded active session keeps the draft until remote cancellation succeeds", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  const recovery = missingSessionRecovery(); recovery.completionRequestedAt = null;
  sheet.sessions.set(recovery.session.id, structuredClone(recovery.session));
  await seedMissingSession(context, recovery);
  await page.goto("/"); await counts(page, 41, 5);
  sheet.failDelete = true;
  await page.getByRole("button", { name: "Cancel session", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Cancel this session?" });
  await dialog.getByRole("button", { name: "Cancel session", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect(await page.evaluate(() => !!localStorage.getItem("baby-movement-tracker:recovery:v1"))).toBe(true);
  sheet.failDelete = false;
  await dialog.getByRole("button", { name: "Cancel session", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
  expect(sheet.deleted.has(recovery.session.id)).toBe(true);
  expect(sheet.submissions).toHaveLength(0);
});

test("a failed submission backup or incomplete acknowledgement never clears the recovery copy", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await context.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.includes(":submitted:")) throw new DOMException("No room", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await start(page); await quadrant(page).click(); await finish(page);
  await expect(page.getByText(/couldn’t keep the submission backup/)).toBeVisible();
  expect(sheet.submissions).toHaveLength(0);
  expect(await page.evaluate(() => !!localStorage.getItem("baby-movement-tracker:recovery:v1"))).toBe(true);
});

test("the full response must include notes before a local submission can be cleared", async ({ page, context }) => {
  const sheet = await sheetFixture(context); sheet.omitNotes = true;
  const recovery = missingSessionRecovery(); recovery.session.notes = "Keep original notes";
  await seedMissingSession(context, recovery);
  await page.goto("/");
  await expect(page.getByText(/couldn’t confirm the complete session/)).toBeVisible();
  expect(await page.evaluate(() => !!localStorage.getItem("baby-movement-tracker:recovery:v1"))).toBe(true);
  sheet.omitNotes = false;
  await page.getByRole("button", { name: "Retry saving session" }).click();
  await expect(page.getByText("Session saved to Google Sheets", { exact: true })).toBeVisible();
  await counts(page, 41, 5);
});

test("a legacy recovery uploads every original movement and pending undo only when completed", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  const recovery = missingSessionRecovery();
  recovery.completionRequestedAt = null;
  const original = await seedMissingSession(context, recovery);
  await page.goto("/"); await counts(page, 41, 5);
  expect(sheet.writes).toEqual([]);
  await finish(page);
  await expect(page.getByText("Session saved to Google Sheets", { exact: true })).toBeVisible();
  expect(sheet.submissions[0].session.events).toEqual(original.session.events);
  expect(sheet.submissions[0].pendingUndos).toEqual(original.pendingUndos);
});

test("older completion intent missing intensity can be finished without changing its original timestamp", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  const recovery = missingSessionRecovery(); delete recovery.session.intensity;
  await seedMissingSession(context, recovery);
  await page.goto("/");
  await page.getByRole("button", { name: "Choose intensity", exact: true }).click();
  await intensityDialog(page).getByRole("radio", { name: "2 — Moderate", exact: true }).check();
  await intensityDialog(page).getByRole("button", { name: "Save session", exact: true }).click();
  await expect(page.getByText("Session saved to Google Sheets", { exact: true })).toBeVisible();
  expect(sheet.submissions[0].completionRequestedAt).toBe(recovery.completionRequestedAt);
  await counts(page, 41, 5);
});

for (const failure of ["none", "before", "after"] as const) test(`history deletion (${failure}) requires confirmation and preserves the other session`, async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  const source = missingSessionRecovery().session;
  sheet.sessions.set(source.id, { ...source, completedAt: "2026-12-02T08:03:00.000Z", notes: "Only this session" });
  const other = { ...source, id: "other-history", events: [], completedAt: "2026-12-02T09:03:00.000Z", notes: "Keep this one" };
  sheet.sessions.set(other.id, structuredClone(other));
  await page.goto("/"); await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.locator(".session-row")).toHaveCount(2);
  await page.locator(".delete-session-button").first().click();
  const dialog = page.getByRole("dialog", { name: "Delete this session?" });
  await dialog.getByRole("button", { name: "Keep session" }).click();
  expect(sheet.deletions).toEqual([]);
  await page.locator(".delete-session-button").first().click();
  sheet.failDelete = failure === "before"; sheet.loseDeleteAck = failure === "after";
  await dialog.getByRole("button", { name: "Delete session", exact: true }).click();
  if (failure !== "none") {
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(page.locator(".session-row")).toHaveCount(2);
    sheet.failDelete = false;
    await dialog.getByRole("button", { name: "Delete session", exact: true }).click();
  }
  await expect(page.locator(".session-row")).toHaveCount(1);
  expect(sheet.sessions.get(other.id)).toEqual(other);
  await page.reload(); await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.locator(".session-row")).toHaveCount(1);
  await page.locator(".session-row").click();
  await expect(page.locator(".summary-notes")).toContainText("Keep this one");
});

test("a browser write failure rejects movements without feedback or a remote request", async ({ page, context }) => {
  const sheet = await sheetFixture(context); await feedbackFixture(context);
  await start(page);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("Blocked", "QuotaExceededError"); }; });
  await quadrant(page).click(); await counts(page, 0, 0);
  await expect(page.locator("main").getByRole("alert")).toContainText("couldn’t keep a recovery copy");
  expect(sheet.writes).toEqual([]);
  expect(await page.evaluate(() => window.__movementFeedbackProbe.notes)).toEqual([]);
});

test("offline sessions can record and undo without waiting for a connection", async ({ page, context }) => {
  const sheet = await sheetFixture(context); sheet.configured = false;
  await start(page); await quadrant(page).click(); await hold(page, quadrant(page));
  await undoButton(page).click(); await counts(page, 1, 0);
  expect(sheet.writes).toEqual([]);
  await finish(page);
  await expect(page.getByText("Completed · waiting to upload")).toBeVisible();
  sheet.configured = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText("Session saved to Google Sheets", { exact: true })).toBeVisible();
});

test("completion, cancellation and deletion fit a 320px phone", async ({ page, context }) => {
  await sheetFixture(context);
  await page.setViewportSize({ width: 320, height: 740 });
  await start(page); await quadrant(page).click();
  await noOverflow(page);
  await page.screenshot({ path: test.info().outputPath("active-320.png"), fullPage: true });
  await page.getByRole("button", { name: "Complete session", exact: true }).click();
  await intensityDialog(page).getByLabel("Notes (optional)").fill("A calm evening");
  await noOverflow(page);
  await page.screenshot({ path: test.info().outputPath("intensity-notes-320.png"), fullPage: true });
  await intensityDialog(page).getByRole("radio", { name: "2 — Moderate", exact: true }).check();
  await intensityDialog(page).getByRole("button", { name: "Save session", exact: true }).click();
  await expect(page.getByText("Session saved to Google Sheets", { exact: true })).toBeVisible();
  await noOverflow(page);
  await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.locator(".session-row")).toHaveCount(1);
  await noOverflow(page);
  await page.screenshot({ path: test.info().outputPath("history-delete-320.png"), fullPage: true });
  await page.locator(".delete-session-button").click();
  await noOverflow(page);
  await page.screenshot({ path: test.info().outputPath("delete-confirm-320.png"), fullPage: true });
});
test("opening the app waits for the centered Start session action before accepting movements", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await page.goto("/");
  const startButton = page.locator(".belly-illustration").getByRole("button", { name: "Start session", exact: true });
  await expect(startButton).toBeEnabled();
  // Workspace moves must not drop utilities used by shared components.
  await expect(page.locator("p.sr-only")).toHaveCSS("position", "absolute");
  await expect(page.locator("p.sr-only")).toHaveCSS("width", "1px");
  await expect(page.locator("header").getByRole("heading", { name: "Hi, Sowmya!", exact: true })).toBeVisible();
  await expect(page.locator("header").getByText(/let.s track your little one\./i)).toBeVisible();
  await expect(page.getByText("Movement tracker", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Ready when you are", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /tap for a kick, hold for a rotation/ })).toHaveCount(0);
  await expect(page.getByTestId("kick-count")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Complete session" })).toHaveCount(0);
  await expect(undoButton(page)).toHaveCount(0);
  await page.locator(".belly-illustration").click({ position: { x: 50, y: 80 } });
  expect(sheet.sessions.size).toBe(0);
  expect(sheet.submissions).toHaveLength(0);
  await startButton.click();
  await counts(page, 0, 0);
  await expect(undoButton(page)).toBeDisabled();
  await expect(page.getByText("No movements yet", { exact: true })).toBeVisible();
  await expect(startButton).toHaveCount(0);
  await expect(page.getByRole("button", { name: /tap for a kick, hold for a rotation/ })).toHaveCount(5);
  await expect(page.getByText(/^(Upper|Lower) (right|left)$/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Around your belly" })).toHaveCount(0);
  await quadrant(page).click();
  await counts(page, 1, 0);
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

test.describe("mobile sound after audio suspension", () => {
  test.use({ hasTouch: true });

  test("a quick touch kick sounds once after resume, and a held rotation still sounds", async ({ page, context }) => {
    const sheet = await sheetFixture(context);
    await feedbackFixture(context, 150);
    await start(page);
    await page.evaluate(() => window.__suspendMovementAudio());
    await quadrant(page).tap();
    await counts(page, 1, 0);
    await expect.poll(() => page.evaluate(() => window.__movementFeedbackProbe.notes)).toEqual([523.25]);
    expect(await page.evaluate(() => window.__movementFeedbackProbe.vibrations)).toEqual([[12]]);
    await page.evaluate(() => window.__suspendMovementAudio());
    await hold(page, quadrant(page, "Lower right"));
    await counts(page, 1, 1);
    await expect.poll(() => page.evaluate(() => window.__movementFeedbackProbe.notes)).toEqual([523.25, 659.25, 783.99]);
    expect(await page.evaluate(() => window.__movementFeedbackProbe.vibrations)).toEqual([[12], [10, 35, 10]]);
    expect(sheet.writes).toEqual([]);
  });
});

test("a second tab cannot record, then takes ownership after the first tab closes", async ({ page, context }) => {
  await sheetFixture(context);
  await start(page);
  await quadrant(page).click();
  const second = await context.newPage();
  await second.goto("/");
  await expect(second.getByText("Your tracker is open in another tab. Use that tab to keep recording.")).toBeVisible();
  await expect(second.getByRole("button", { name: "Complete session" })).toBeDisabled();
  await expect(undoButton(second)).toBeDisabled();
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

test.describe("history time display", () => {
  // A 24-hour browser locale must still use the requested compact am/pm format.
  test.use({ locale: "en-GB", timezoneId: "Asia/Kolkata" });

  test("shows newest-first chart times, elapsed session duration and matching summary times", async ({ page, context }) => {
    const sheet = await sheetFixture(context);
    const records = [
      { start: "2026-12-01T15:42:00.000Z", end: "2026-12-01T15:50:33.000Z" },
      { start: "2026-12-01T18:05:00.000Z", end: "2026-12-01T18:07:05.000Z" }
    ];
    for (const [index, record] of records.entries()) {
      const id = `history-session-${index}`;
      const event: MovementEvent = { id: `history-event-${index}`, sessionId: id, type: index ? "rotation" : "kick", quadrant: "upper_left", recordedAt: record.start };
      sheet.sessions.set(id, { id, startedAt: record.start, completedAt: record.end, events: [event] });
    }
    await page.goto("/");
    await page.getByRole("button", { name: "View movement history" }).click();
    await expect(page.locator(".session-row")).toHaveCount(2);
    await expect(page.locator(".session-row").first()).toContainText("1 rotation");
    await expect(page.locator(".session-time")).toHaveText(["11:35pm", "09:12pm"]);
    await expect(page.locator(".session-row .session-duration")).toHaveText(["02:05 mins", "08:33 mins"]);
    await expect(page.locator(".history-chart tspan[dy='15']")).toHaveText(["11:35pm", "09:12pm"]);
    const bar = page.locator(".recharts-bar").last().locator(".recharts-bar-rectangle path").first();
    await expect(bar).toBeVisible();
    await bar.hover();
    await expect(page.locator(".recharts-tooltip-wrapper")).toBeVisible();
    await expect(page.locator(".recharts-tooltip-wrapper")).toContainText("Kicks");
    await expect(page.locator(".recharts-tooltip-wrapper")).toContainText("Rotations");
    await expect(page.locator(".recharts-tooltip-wrapper")).toContainText("11:35pm");
    await page.mouse.move(0, 0);
    for (const width of [390, 320, 930]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: test.info().outputPath(`history-${width}.png`), fullPage: true });
    }
    await page.locator(".session-row").first().click();
    await expect(page.locator(".summary-date")).toContainText("11:35pm – 11:37pm");
    await expect(page.locator(".summary-duration")).toHaveText("02:05 mins");
    await page.screenshot({ path: test.info().outputPath("summary.png"), fullPage: true });
    // This entire check uses intercepted fixtures; it never writes test sessions to Sheets.
    expect(sheet.submissions).toHaveLength(0);
    expect(sheet.deletions).toEqual([]);
  });
});

for (const zone of [
  { timezoneId: "Asia/Kolkata", start: "05:40am", end: "05:48am", date: "2 Dec 2026", longDate: "2 December 2026", chartDate: "2 Dec" },
  { timezoneId: "America/Los_Angeles", start: "04:10pm", end: "04:18pm", date: "1 Dec 2026", longDate: "1 December 2026", chartDate: "1 Dec" }
]) test(`session dates and times follow the browser timezone (${zone.timezoneId})`, async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, timezoneId: zone.timezoneId, locale: "en-GB", viewport: { width: 930, height: 777 }, reducedMotion: "reduce" });
  try {
    const sheet = await sheetFixture(context);
    sheet.sessions.set("timezone-session", { id: "timezone-session", startedAt: "2026-12-02T00:10:00.000Z", completedAt: "2026-12-02T00:18:33.000Z", events: [] });
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("button", { name: "View movement history" }).click();
    await expect(page.locator(".session-time")).toHaveText(zone.start);
    await expect(page.locator(".session-row strong")).toHaveText(zone.date);
    await expect(page.locator(".history-chart text:has(tspan[dy='15']) tspan")).toHaveText([zone.chartDate, zone.start]);
    await page.locator(".delete-session-button").click();
    const dialog = page.getByRole("dialog", { name: "Delete this session?" });
    await expect(dialog.locator(".delete-session-details")).toHaveCSS("text-align", "left");
    await expect(dialog.locator(".confirm-description p")).toHaveText([`${zone.date} · ${zone.start}`, "0 kicks · 0 rotations"]);
    await expect(dialog).not.toContainText("retained for recovery");
    await page.screenshot({ path: test.info().outputPath("delete-centered-930.png"), fullPage: true });
    await page.setViewportSize({ width: 320, height: 740 });
    await noOverflow(page);
    await page.screenshot({ path: test.info().outputPath("delete-centered-320.png"), fullPage: true });
    await dialog.getByRole("button", { name: "Keep session" }).click();
    await page.locator(".session-row").click();
    await expect(page.locator(".summary-date")).toContainText(zone.longDate);
    await expect(page.locator(".summary-date")).toContainText(`${zone.start} – ${zone.end}`);
    await expect(page.locator(".summary-duration")).toHaveText("08:33 mins");
    expect(sheet.writes).toEqual([]);
  } finally { await context.close(); }
});


test("center selection records kicks and rotations, supports Undo and survives local recovery and completion", async ({ page, context }) => {
  const sheet = await sheetFixture(context);
  await start(page);
  const center = quadrant(page, "Center");
  await expect(page.getByText("Center", { exact: true })).toHaveCount(0);
  await expect(center.locator(".center-navel")).toBeVisible();
  await center.click();
  await hold(page, center);
  await counts(page, 1, 1);
  await expect(center).toHaveAttribute("aria-description", "1 kick, 1 rotation");
  await center.press("Enter");
  await counts(page, 2, 1);
  await undoButton(page).click();
  await counts(page, 1, 1);
  await undoButton(page).click();
  await counts(page, 1, 0);
  await page.reload();
  await counts(page, 1, 0);
  await expect(center).toHaveAttribute("aria-description", "1 kick, 0 rotations");
  await hold(page, center);
  await counts(page, 1, 1);
  await expect(page.locator(".movement-feedback")).toHaveCount(0);
  await expect(center.locator(".center-navel")).toBeVisible();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await noOverflow(page);
    const area = await center.boundingBox();
    expect(area?.width).toBeGreaterThanOrEqual(44);
    expect(area?.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: test.info().outputPath(`center-${width}.png`), fullPage: true });
  }
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem("baby-movement-tracker:recovery:v1")!)) as Recovery;
  expect(draft.session.events.every(event => event.quadrant === "center")).toBe(true);
  expect(sheet.writes).toEqual([]);
  await finish(page);
  await expect(page.getByText("Session saved to Google Sheets", { exact: true })).toBeVisible();
  await counts(page, 1, 1);
  await expect(page.getByRole("img", { name: "Center: 1 kick, 1 rotation.", exact: true })).toBeVisible();
  expect(sheet.submissions[0].session.events).toEqual(draft.session.events);
  await page.getByRole("button", { name: "View movement history" }).click();
  await page.locator(".session-row").click();
  await expect(page.getByRole("img", { name: "Center: 1 kick, 1 rotation.", exact: true })).toBeVisible();
});

test.describe("expanded stomach interaction", () => {
  test.use({ hasTouch: true });

  for (const width of [320, 930]) test(`all four stomach areas accept outer-edge taps and holds at ${width}px`, async ({ page, context }) => {
    const sheet = await sheetFixture(context);
    await page.setViewportSize({ width, height: 900 });
    await start(page);
    const touch = width === 320 ? await context.newCDPSession(page) : null;
    const tapAt = async (x: number, y: number) => touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    const illustration = page.locator(".belly-illustration");
    const box = await illustration.boundingBox();
    if (!box) throw new Error("Missing stomach illustration");
    const areas = [
      { quadrant: "upper_right", tap: [0.20, 0.17], hold: [0.075, 0.42] },
      { quadrant: "upper_left", tap: [0.80, 0.17], hold: [0.925, 0.42] },
      { quadrant: "lower_right", tap: [0.20, 0.83], hold: [0.075, 0.60] },
      { quadrant: "lower_left", tap: [0.80, 0.83], hold: [0.925, 0.60] }
    ];
    for (const area of areas) {
      await tapAt(box.x + box.width * area.tap[0], box.y + box.height * area.tap[1]);
      const x = box.x + box.width * area.hold[0], y = box.y + box.height * area.hold[1];
      if (touch) await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      else { await page.mouse.move(x, y); await page.mouse.down(); }
      await page.waitForTimeout(650);
      if (touch) await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      else await page.mouse.up();
    }
    await counts(page, 4, 4);
    const draft = await page.evaluate(() => JSON.parse(localStorage.getItem("baby-movement-tracker:recovery:v1")!)) as Recovery;
    expect(draft.session.events.map(event => [event.quadrant, event.type])).toEqual(areas.flatMap(area => [[area.quadrant, "kick"], [area.quadrant, "rotation"]]));
    // The surrounding blank corners are outside the stomach and must not record.
    await tapAt(box.x + box.width * 0.02, box.y + box.height * 0.02);
    await tapAt(box.x + box.width * 0.98, box.y + box.height * 0.98);
    await counts(page, 4, 4);
    // The center remains a distinct target, even with the larger surrounding areas.
    await quadrant(page, "Center").click();
    await counts(page, 5, 4);
    await undoButton(page).click();
    await counts(page, 4, 4);
    await expect(page.locator(".movement-feedback")).toHaveCount(0);
    await noOverflow(page);
    await page.screenshot({ path: test.info().outputPath(`expanded-areas-${width}.png`), fullPage: true });
    expect(sheet.writes).toEqual([]);
  });
});
