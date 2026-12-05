import { describe, expect, it, vi } from "vitest";
import { accountStorageKeys, createAccountStore, createRpcTransport } from "../apps/public/src/lib/account-store";
import { trustedRequestOrigin, trustedSiteOrigin } from "../apps/public/src/lib/supabase/config";
import { createRecovery, requestCompletion } from "../packages/tracker/src/recovery";

const draft = () => createRecovery({ id: "session", startedAt: "2026-11-20T09:00:00.000Z", completedAt: null, events: [
  { id: "event", sessionId: "session", type: "kick", quadrant: "center", recordedAt: "2026-11-20T09:01:00.000Z" },
] });
const queued = () => requestCompletion(draft(), 2, "2026-11-20T09:02:00.000Z", "Account note");
const confirmed = () => ({ ...queued().session, completedAt: queued().completionRequestedAt });

describe("public account adapter", () => {
  it("isolates recovery and locks by project and verified account", () => {
    const a = accountStorageKeys("project", "a");
    expect(a).not.toEqual(accountStorageKeys("project", "b"));
    expect(a).not.toEqual(accountStorageKeys("other", "a"));
    expect(a.recoveryKey).not.toContain("public-demo");
    expect(a.recoveryKey).not.toContain("baby-movement-tracker:");
  });
  it("only uploads a completed snapshot and acknowledges the full response", async () => {
    const rpc = vi.fn(async () => confirmed());
    const store = createAccountStore("a", { identity: async () => ({ userId: "a", accessToken: "token-a" }), rpc });
    await expect(store.saveCompletedSession(draft())).rejects.toMatchObject({ code: "COMPLETION_REQUIRED" });
    expect(rpc).not.toHaveBeenCalled();
    expect(await store.saveCompletedSession(queued())).toEqual(confirmed());
    expect(rpc).toHaveBeenCalledWith("save_completed_session", { p_recovery: queued() }, "token-a", undefined);
    rpc.mockResolvedValueOnce({ ...confirmed(), notes: "wrong note" });
    await expect(store.saveCompletedSession(queued())).rejects.toThrow("local copy");
  });
  it("rejects different or missing identities before any account request", async () => {
    const identity = vi.fn(async () => ({ userId: "b", accessToken: "token-b" }));
    const rpc = vi.fn();
    const store = createAccountStore("a", { identity, rpc });
    await expect(store.saveCompletedSession(queued())).rejects.toMatchObject({ code: "AUTH_CHANGED" });
    store.invalidate();
    await expect(store.listSessions()).rejects.toMatchObject({ code: "AUTH_CHANGED" });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("an account switch during verification blocks the pending operation", async () => {
    let verified!: (identity: { userId: string; accessToken: string }) => void;
    const rpc = vi.fn();
    const store = createAccountStore("a", { identity: () => new Promise(resolve => { verified = resolve; }), rpc });
    const pending = store.saveCompletedSession(queued());
    store.invalidate(); verified({ userId: "a", accessToken: "token-a" });
    await expect(pending).rejects.toMatchObject({ code: "AUTH_CHANGED" });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("uses the verified token rather than cookies for requests already in flight", async () => {
    const request = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(confirmed()), { status: 200 }));
    const store = createAccountStore("a", { identity: async () => ({ userId: "a", accessToken: "token-a" }), rpc: createRpcTransport("https://project.supabase.co", "publishable", request) });
    await store.saveCompletedSession(queued());
    expect(request.mock.calls[0][1]).toMatchObject({ credentials: "omit", cache: "no-store", headers: { Authorization: "Bearer token-a", apikey: "publishable" } });
  });
  it("maps deleted/conflicting/expired records to recoverable tracker errors", async () => {
    for (const [body, status, code] of [
      [{ code: "P0001", message: "SESSION_DELETED" }, 400, "SESSION_DELETED"],
      [{ code: "23505" }, 409, "SESSION_CONFLICT"],
      [{ code: "P0002" }, 404, "SESSION_NOT_FOUND"],
      [{ code: "PGRST301" }, 401, "AUTH_REQUIRED"],
    ] as const) {
      const rpc = createRpcTransport("https://project.supabase.co", "publishable", vi.fn(async () => new Response(JSON.stringify(body), { status })));
      await expect(rpc("save_completed_session", {}, "token")).rejects.toMatchObject({ code });
    }
  });
  it("rejects malformed history and a different session ID", async () => {
    const rpc = vi.fn(async () => [confirmed()]);
    const store = createAccountStore("a", { identity: async () => ({ userId: "a", accessToken: "token-a" }), rpc });
    expect(await store.listSessions()).toEqual([confirmed()]);
    rpc.mockResolvedValueOnce([{ ...confirmed(), completedAt: null }]);
    await expect(store.listSessions()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });
});

describe("auth return addresses", () => {
  it("permits only the configured origin and local aliases on the same port", () => {
    expect(trustedSiteOrigin("http://127.0.0.1:3002/auth/callback", "http://localhost:3002")).toBe("http://127.0.0.1:3002");
    expect(trustedSiteOrigin("https://tracker.example/auth/callback", "https://tracker.example")).toBe("https://tracker.example");
    expect(() => trustedSiteOrigin("https://attacker.example/", "https://tracker.example")).toThrow();
    expect(() => trustedSiteOrigin("http://localhost:3000/", "http://localhost:3002")).toThrow();
    expect(() => trustedSiteOrigin("http://tracker.example/", "http://tracker.example")).toThrow();
    expect(trustedRequestOrigin("http://localhost:3002/auth/sign-in", "127.0.0.1:3002", "http://localhost:3002")).toBe("http://127.0.0.1:3002");
    expect(() => trustedRequestOrigin("https://tracker.example/", "attacker.example", "https://tracker.example")).toThrow();
  });
});
