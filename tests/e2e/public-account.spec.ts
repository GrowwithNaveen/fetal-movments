import { test, expect, type Page } from "@playwright/test";

const control = "http://127.0.0.1:3204/__control";
const region = (page: Page) => page.getByRole("button", { name: "Center: tap for a kick, hold for a rotation", exact: true });
const draftKey = "movement-tracker:public-account:127.0.0.1:3204:11111111-1111-4111-8111-111111111111:recovery:v1";
async function signIn(page: Page) {
  await page.goto("/login"); await page.getByRole("button", { name: "Continue with Google", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toBeEnabled();
}
async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
}
test.beforeEach(async ({ request }) => { await request.post(control, { data: { reset: true } }); });

test("Google PKCE callback establishes cookies; completion, notes and deletion use private cloud history", async ({ page, request }) => {
  await signIn(page);
  await page.getByRole("button", { name: "Start session", exact: true }).click();
  await region(page).click(); await region(page).press("Space", { delay: 650 });
  await page.getByRole("button", { name: "Undo last", exact: true }).click();
  expect((await (await request.get(control)).json()).saveCalls).toBe(0);
  await page.getByRole("button", { name: "Complete session", exact: true }).click();
  await page.getByLabel("Notes (optional)").fill("Private cloud note");
  await page.getByRole("radio", { name: /2.*Moderate/ }).check();
  await page.getByRole("button", { name: "Save session", exact: true }).click();
  await expect(page.getByText("Session saved to your account", { exact: true })).toBeVisible();
  expect((await (await request.get(control)).json()).stored).toBe(1);
  await page.reload(); await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.locator(".session-row")).toHaveCount(1);
  await expect(page.locator(".session-row")).toContainText("1 kick");
  await page.locator(".session-row").click(); await expect(page.locator(".summary-notes")).toContainText("Private cloud note");
  await page.getByRole("button", { name: "View movement history" }).click();
  await page.locator(".delete-session-button").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete session", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your story starts here" })).toBeVisible();
  expect((await (await request.get(control)).json())).toMatchObject({ stored: 1, visible: 0 });
});

test("unfinished sessions survive sign-out and account switching without leaking into the other account", async ({ page, request }) => {
  await signIn(page); await page.getByRole("button", { name: "Start session", exact: true }).click(); await region(page).click();
  await signOut(page);
  expect(await page.evaluate(key => !!localStorage.getItem(key), draftKey)).toBe(true);
  await request.post(control, { data: { user: "b" } }); await signIn(page);
  await expect(page.getByRole("heading", { name: "Hi, Blair!" })).toBeVisible();
  await page.getByRole("button", { name: "View movement history" }).click();
  await expect(page.getByRole("heading", { name: "Your story starts here" })).toBeVisible();
  await signOut(page); await request.post(control, { data: { user: "a" } });
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(page).toHaveURL(/\/app$/); await expect(page.getByTestId("kick-count")).toHaveText("1");
  expect((await (await request.get(control)).json()).saveCalls).toBe(0);
});

test("failed completion stays in the owner outbox and retries without another session", async ({ page, request }) => {
  await signIn(page); await page.getByRole("button", { name: "Start session", exact: true }).click(); await region(page).click();
  await request.post(control, { data: { failSave: true } });
  await page.getByRole("button", { name: "Complete session", exact: true }).click();
  await page.getByRole("radio", { name: /1.*Gentle/ }).check();
  await page.getByRole("button", { name: "Save session", exact: true }).click();
  await expect(page.getByRole("button", { name: "Retry saving session" })).toBeVisible();
  expect(await page.evaluate(key => !!JSON.parse(localStorage.getItem(key)!).completionRequestedAt, draftKey)).toBe(true);
  await request.post(control, { data: { failSave: false } });
  await page.getByRole("button", { name: "Retry saving session" }).click();
  await expect(page.getByText("Session saved to your account", { exact: true })).toBeVisible();
  expect((await (await request.get(control)).json())).toMatchObject({ stored: 1, saveCalls: 2 });
});

test("server cookie refresh keeps the signed-in account and its unfinished draft", async ({ page, context }) => {
  await signIn(page);
  await page.getByRole("button", { name: "Start session", exact: true }).click(); await region(page).click();
  const cookie = (await context.cookies()).find(cookie => cookie.name === "movement-public-auth")!;
  expect(cookie).toBeTruthy();
  const session = JSON.parse(Buffer.from(cookie.value.slice("base64-".length), "base64url").toString());
  session.expires_at = Math.floor(Date.now() / 1000) - 60;
  await context.addCookies([{ ...cookie, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}` }]);
  await page.reload();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByTestId("kick-count")).toHaveText("1");
  const refreshed = (await context.cookies()).find(cookie => cookie.name === "movement-public-auth")!;
  expect(JSON.parse(Buffer.from(refreshed.value.slice("base64-".length), "base64url").toString()).expires_at).toBeGreaterThan(Date.now() / 1000);
});

test("unauthenticated pages and callbacks stay private; cross-site sign-in is rejected", async ({ page, request }) => {
  await page.goto("/app"); await expect(page).toHaveURL(/\/login$/);
  await page.goto("/auth/callback?code=invalid&next=https://attacker.example");
  await expect(page).toHaveURL(/\/login\?error=callback$/);
  await expect(page.locator(".account-error")).toContainText("couldn’t finish signing");
  const response = await request.post("/auth/sign-in", { headers: { origin: "https://attacker.example" } });
  expect(response.status()).toBe(403);
  expect((await request.get("/login")).headers()["cache-control"]).toContain("no-store");
});
