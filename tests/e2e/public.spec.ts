import { test, expect, type Page } from "@playwright/test";

const region = (page: Page) => page.getByRole("button", { name: "Center: tap for a kick, hold for a rotation", exact: true });
async function start(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Start session", exact: true }).click();
  await expect(page.getByRole("button", { name: "Undo last", exact: true })).toBeDisabled();
}

test("demo uses shared tracking, undo, intensity and history without contacting a backend", async ({ page, context }) => {
  const apiRequests: string[] = [];
  await context.route("**/api/**", async route => { apiRequests.push(route.request().url()); await route.abort(); });
  await start(page);
  await expect(page.getByText("Demo · Your sessions stay in this browser.")).toBeVisible();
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
  await expect(page.locator(".session-row")).toHaveCount(1);
  await expect(page.locator(".session-row")).toContainText("1 kick");
  await expect(page.locator(".session-row")).toContainText("0 rotations");
  await page.locator(".session-row").click();
  await expect(page.locator(".summary-notes")).toContainText("Demo note");
  await page.getByRole("button", { name: "View movement history" }).click();
  await page.locator(".delete-session-button").click();
  await page.getByRole("dialog", { name: "Delete this session?" }).getByRole("button", { name: "Delete session", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your story starts here" })).toBeVisible();
  expect(apiRequests).toEqual([]);
});

test("demo ignores personal recovery data and starts empty in another browser", async ({ page, browser }) => {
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
    await other.goto(new URL("/", page.url()).href);
    await expect(other.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
    await other.getByRole("button", { name: "View movement history" }).click();
    await expect(other.getByRole("heading", { name: "Your story starts here" })).toBeVisible();
  } finally { await visitor.close(); }
});
