import { beforeEach, describe, expect, it } from "vitest";
import { createBrowserStore, DEMO_HISTORY_KEY, DEMO_RECOVERY_KEY } from "../apps/public/src/lib/browser-store";
import type { MovementEvent, MovementUndo } from "../packages/tracker/src/types";
import { createRecovery, requestCompletion, RECOVERY_KEY } from "../packages/tracker/src/recovery";
import { createSampleSessions, isSampleSession } from "../apps/public/src/lib/sample-sessions";
import { isSession } from "../packages/tracker/src/recovery";
import { resetDemoStorage } from "../apps/public/src/lib/reset-demo";

const input = { id: "demo-session", startedAt: "2026-12-03T04:00:00.000Z" };
const event: MovementEvent = { id: "demo-kick", sessionId: input.id, type: "kick", quadrant: "upper_right", recordedAt: "2026-12-03T04:01:00.000Z" };
const undo: MovementUndo = { event, undoneAt: "2026-12-03T04:02:00.000Z" };

describe("public browser store", () => {
  let data: Map<string, string>;
  let store: ReturnType<typeof createBrowserStore>;
  beforeEach(() => {
    data = new Map();
    store = createBrowserStore(() => ({ getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } }));
  });
  it("keeps demo records separate from the personal recovery key", async () => {
    data.set(RECOVERY_KEY, "personal recovery must stay untouched");
    expect(DEMO_RECOVERY_KEY).not.toBe(RECOVERY_KEY);
    await store.createSession(input);
    await store.addMovement(event);
    expect(data.get(RECOVERY_KEY)).toBe("personal recovery must stay untouched");
    expect(data.has(DEMO_HISTORY_KEY)).toBe(true);
    const otherStore = createBrowserStore(() => ({ getItem: () => null, setItem: () => {} }));
    expect(await otherStore.listSessions()).toEqual([]);
  });
  it("retries session and event saves without duplicating records", async () => {
    await store.createSession(input); await store.createSession(input);
    await store.addMovement(event); await store.addMovement(event);
    expect(await store.listSessions()).toHaveLength(1);
    expect((await store.getSession(input.id)).events).toEqual([event]);
    await expect(store.addMovement({ ...event, type: "rotation" })).rejects.toThrow("already in use");
  });
  it.each(["kick", "rotation"] as const)("keeps an undone %s removed after late uploads and repeated corrections", async type => {
    await store.createSession(input);
    const movement = { ...event, type };
    const correction = { ...undo, event: movement };
    await store.undoMovement(correction);
    await store.addMovement(movement);
    expect(await store.undoMovement(correction)).toEqual(correction);
    expect((await store.getSession(input.id)).events).toEqual([]);
    expect((await store.getSession(input.id)).undoneEventIds).toEqual([event.id]);
  });
  it("completes a corrected session with intensity and rejects later movements", async () => {
    await store.createSession(input); await store.addMovement(event); await store.undoMovement(undo);
    const completion = { intensity: 2 as const, completedAt: "2026-12-03T04:03:00.000Z" };
    const session = await store.completeSession(input.id, completion);
    expect(session).toMatchObject({ ...completion, events: [], undoneEventIds: [event.id] });
    expect(await store.completeSession(input.id, completion)).toEqual(session);
    await expect(store.addMovement({ ...event, id: "late-movement" })).rejects.toThrow("already complete");
  });
  it("requires intensity and preserves malformed history rather than replacing it", async () => {
    await store.createSession(input);
    await expect(store.completeSession(input.id, { completedAt: "2026-12-03T04:03:00.000Z" })).rejects.toThrow("intensity");
    data.set(DEMO_HISTORY_KEY, '{"version":99}');
    await expect(store.createSession(input)).rejects.toThrow("left untouched");
    expect(data.get(DEMO_HISTORY_KEY)).toBe('{"version":99}');
  });
  it("does not acknowledge a session when browser storage fails", async () => {
    const blocked = createBrowserStore(() => ({ getItem: () => null, setItem: () => { throw new Error("Storage blocked"); } }));
    await expect(blocked.createSession(input)).rejects.toThrow("Storage blocked");
  });
  it("offers valid fictional samples only for a fresh demo and preserves existing history", async () => {
    const storage = () => ({ getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } });
    const demo = createBrowserStore(storage, true);
    const samples = await demo.listSessions();
    expect(samples).toHaveLength(3);
    expect(samples.every(session => isSession(session) && isSampleSession(session) && !!session.completedAt)).toBe(true);
    samples[0].events.pop();
    expect(await demo.listSessions()).toEqual(createSampleSessions());
    await store.createSession(input);
    expect(await demo.listSessions()).toEqual([expect.objectContaining(input)]);
  });

  it("resets only demo history, draft and submission copies", () => {
    data.set(RECOVERY_KEY, "personal");
    data.set("account:recovery", "account");
    data.set(DEMO_RECOVERY_KEY, "draft");
    data.set(`${DEMO_RECOVERY_KEY}:submitted:one`, "backup");
    const storage = {
      get length() { return data.size; }, key: (index: number) => [...data.keys()][index] ?? null,
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value); }, removeItem: (key: string) => { data.delete(key); }, clear: () => { throw new Error("Never clear all storage"); },
    };
    resetDemoStorage(storage);
    expect(data.get(RECOVERY_KEY)).toBe("personal");
    expect(data.get("account:recovery")).toBe("account");
    expect(data.has(DEMO_RECOVERY_KEY)).toBe(false);
    expect(data.has(`${DEMO_RECOVERY_KEY}:submitted:one`)).toBe(false);
    expect(JSON.parse(data.get(DEMO_HISTORY_KEY)!).sessions).toEqual(createSampleSessions());
  });
  it("saves completed local snapshots with notes once and keeps deleted sessions deleted", async () => {
    const draft = createRecovery({ ...input, completedAt: null, events: [event] });
    const queued = requestCompletion(draft, 2, "2026-12-03T04:03:00.000Z", "After lunch");
    const saved = await store.saveCompletedSession(queued);
    expect(saved.notes).toBe("After lunch");
    expect(saved.events).toEqual([event]);
    expect(await store.saveCompletedSession(queued)).toEqual(saved);
    expect(await store.listSessions()).toHaveLength(1);
    await store.deleteSession(input.id);
    expect(await store.listSessions()).toEqual([]);
    await expect(store.saveCompletedSession(queued)).rejects.toMatchObject({ code: "SESSION_DELETED" });
    expect(JSON.parse(data.get(DEMO_HISTORY_KEY)!).sessions[0]).toEqual(saved);
  });

});
