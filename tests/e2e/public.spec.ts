import { test, expect, type Page } from "@playwright/test";

const region = (page: Page) => page.getByRole("button", { name: "Center: tap for a kick, hold for a rotation", exact: true });
async function start(page: Page) {
  await page.goto("/demo");
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Start session", exact: true }).click();
  await expect(page.getByRole("button", { name: "Undo last", exact: true })).toBeDisabled();
}

test("demo uses shared tracking, undo, intensity and history without contacting a backend", async ({ page, context }) => {
  const apiRequests: string[] = [];
  await context.route("**/api/**", async route => { apiRequests.push(route.request().url()); await route.abort(); });
  await start(page);
  await expect(page.getByText("Sample sessions are fictional.", { exact: true })).toBeVisible();
  await expect(page.locator("p.sr-only")).toHaveCSS("position", "absolute");
  await expect(page.getByRole("heading", { name: "Hi, Sowmya!" })).toHaveCount(0);
  await region(page).click();
  await region(page).press("Space", { delay: 650 });
  await expect(page.locator(".last-movement")).toHaveText("Last movement: rotation");
  await page.getByRole("button", { name: "Undo last", exact: true }).click();
  await expect(page.locator(".last-movement")).toHaveText("Last movement: kick");
  await expect(page.locator(".sync-status")).toContainText("Rotation removed · Saved on this device");
  await page.reload();
  await expect(page.locator(".last-movement")).toHaveText("Last movement: kick");
  await page.getByRole("button", { name: "Complete session", exact: true }).click();
  await page.getByLabel("Notes (optional)").fill("Demo note");
  await page.getByRole("radio", { name: /2.*Moderate/ }).check();
  await page.getByRole("button", { name: "Save session", exact: true }).click();
  await expect(page.getByText("Demo session saved in this browser", { exact: true })).toBeVisible();
  await expect(page.getByTestId("kick-count")).toHaveText("1");
  await expect(page.getByTestId("rotation-count")).toHaveText("0");
  await page.reload();
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.locator(".session-row")).toHaveCount(4);
  await expect(page.locator(".session-source-label")).toHaveCount(3);
  await expect(page.locator(".session-row").first()).toContainText("1 kick");
  await expect(page.locator(".session-row").first()).toContainText("0 rotations");
  await page.locator(".session-row").first().click();
  await expect(page.locator(".summary-notes")).toContainText("Demo note");
  await page.getByRole("button", { name: "View movement history" }).click();
  await page.locator(".delete-session-button").first().click();
  await page.getByRole("dialog", { name: "Delete this session?" }).getByRole("button", { name: "Delete session", exact: true }).click();
  await expect(page.locator(".session-row")).toHaveCount(3);
  expect(apiRequests).toEqual([]);
});

test("demo ignores personal recovery data and another browser starts with only fictional samples", async ({ page, browser }) => {
  await page.addInitScript(() => {
    localStorage.setItem("baby-movement-tracker:recovery:v1", "personal recovery sentinel");
  });
  await start(page);
  await region(page).click();
  await expect(page.locator(".last-movement")).toContainText("kick");
  expect(await page.evaluate(() => localStorage.getItem("baby-movement-tracker:recovery:v1"))).toBe("personal recovery sentinel");
  const visitor = await browser.newContext();
  try {
    const other = await visitor.newPage();
    await other.goto(new URL("/demo", page.url()).href);
    await expect(other.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
    await other.getByRole("button", { name: "View movement history" }).click();
    await expect(other.locator(".session-row")).toHaveCount(3);
    await expect(other.locator(".session-source-label")).toHaveCount(3);
  } finally { await visitor.close(); }
});

test("public entry leads to sign-in and a separate browser demo", async ({ page, context }) => {
  const apiRequests: string[] = [];
  await context.route("**/api/**", async route => { apiRequests.push(route.request().url()); await route.abort(); });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Track your baby’s movements", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Sign in to your tracker" })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole("link", { name: "Try demo without signing in", exact: true }).click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.locator(".session-source-label")).toHaveCount(3);
  await page.locator(".session-row").first().click();
  await expect(page.getByText("Fictional demo session", { exact: true })).toBeVisible();
  await expect(page.locator(".summary-notes")).toContainText("Fictional session");
  expect(apiRequests).toEqual([]);
});

test("reset cancellation keeps a draft; confirmation restores samples and clears only demo data", async ({ page }) => {
  await start(page);
  await region(page).click();
  await page.evaluate(() => {
    localStorage.setItem("baby-movement-tracker:recovery:v1", "personal recovery");
    localStorage.setItem("movement-tracker:account:another-user", "account data");
    localStorage.setItem("movement-tracker:public-demo:recovery:v1:submitted:test", "demo backup");
  });
  await page.getByRole("button", { name: "Reset demo", exact: true }).click();
  await page.getByRole("dialog", { name: "Reset this demo?" }).getByRole("button", { name: "Keep demo", exact: true }).click();
  await expect(page.getByTestId("kick-count")).toHaveText("1");
  await page.getByRole("button", { name: "View movement history" }).click();
  await page.locator(".delete-session-button").first().click();
  await page.getByRole("dialog", { name: "Delete this session?" }).getByRole("button", { name: "Delete session", exact: true }).click();
  await expect(page.locator(".session-row")).toHaveCount(2);
  await page.getByRole("button", { name: "Reset demo", exact: true }).click();
  await page.getByRole("dialog", { name: "Reset this demo?" }).getByRole("button", { name: "Reset demo", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => ({
    personal: localStorage.getItem("baby-movement-tracker:recovery:v1"),
    account: localStorage.getItem("movement-tracker:account:another-user"),
    draft: localStorage.getItem("movement-tracker:public-demo:recovery:v1"),
    backup: localStorage.getItem("movement-tracker:public-demo:recovery:v1:submitted:test"),
  }))).toEqual({ personal: "personal recovery", account: "account data", draft: null, backup: null });
  await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.locator(".session-row")).toHaveCount(3);
  await page.reload();
  await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.locator(".session-source-label")).toHaveCount(3);
});

test("a second tab cannot reset the recording tab's demo", async ({ page, context }) => {
  await start(page);
  await region(page).click();
  const other = await context.newPage();
  await other.goto("/demo");
  await expect(other.getByText("Your tracker is open in another tab. Use that tab to keep recording.")).toBeVisible();
  await other.getByRole("button", { name: "Reset demo", exact: true }).click();
  const dialog = other.getByRole("dialog", { name: "Reset this demo?" });
  await dialog.getByRole("button", { name: "Reset demo", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Close the other demo tabs");
  await expect(page.getByTestId("kick-count")).toHaveText("1");
  await page.close();
  await dialog.getByRole("button", { name: "Reset demo", exact: true }).click();
  await expect(other.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
});

for (const width of [320, 390]) test(`mobile onboarding at ${width}px leads from welcome to Start session to tracking`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Track your baby’s movements" })).toBeVisible();
  await expect(page.locator(".onboarding-gestures")).toContainText("Tap for a kick");
  await expect(page.locator(".onboarding-gestures")).toContainText("Hold for a rotation");
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toHaveCount(0);
  const enter = page.getByRole("link", { name: "Try demo", exact: true });
  const entryBox = await enter.boundingBox();
  expect(entryBox!.height).toBeGreaterThanOrEqual(44);
  expect(entryBox!.y + entryBox!.height).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await enter.click();
  await expect(page.getByRole("heading", { name: "Ready when you are", exact: true })).toBeVisible();
  const startButton = page.getByRole("button", { name: "Start session", exact: true });
  await expect(startButton).toBeEnabled();
  await expect(region(page)).toHaveCount(0);
  const belly = await page.locator(".belly-illustration").boundingBox();
  const startBox = await startButton.boundingBox();
  expect(Math.abs(startBox!.x + startBox!.width / 2 - belly!.x - belly!.width / 2)).toBeLessThan(2);
  expect(Math.abs(startBox!.y + startBox!.height / 2 - belly!.y - belly!.height / 2)).toBeLessThan(2);
  await startButton.click();
  await expect(page.getByRole("heading", { name: "Where did you feel it?", exact: true })).toBeVisible();
  await region(page).click();
  await expect(page.getByTestId("kick-count")).toHaveText("1");
  const completeBox = await page.getByRole("button", { name: "Complete session", exact: true }).boundingBox();
  expect(completeBox!.y + completeBox!.height).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Where did you feel it?", exact: true })).toBeVisible();
  await expect(page.getByTestId("kick-count")).toHaveText("1");
});
