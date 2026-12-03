import { describe, expect, it } from "vitest";
import { acknowledgeEvent, acknowledgeUndo, addMovement, createRecovery, hasPendingRecovery, isMovementUndo, mergeRemoteSession, parseRecovery, pendingEvents, pendingUndos, requestCompletion, assertCompletionIntensity, assertCompletionUndos, undoLastMovement } from "../packages/tracker/src/recovery";
import type { MovementEvent, Session } from "../packages/tracker/src/types";

const session: Session = { id: "session-one", startedAt: "2026-12-02T08:00:00.000Z", completedAt: null, events: [] };
const first: MovementEvent = { id: "event-one", sessionId: session.id, type: "kick", quadrant: "upper_left", recordedAt: "2026-12-02T08:01:00.000Z" };
const second: MovementEvent = { ...first, id: "event-two", type: "rotation", quadrant: "lower_right", recordedAt: "2026-12-02T08:02:00.000Z" };

describe("the temporary recovery outbox", () => {
  it("requeues previously acknowledged movements that are missing from an active server session", () => {
    const local = createRecovery({ ...session, events: [first, second] }, true);
    const reconciled = mergeRemoteSession(local, { ...session, events: [second] });
    expect(reconciled.session.events).toEqual([first, second]);
    expect(pendingEvents(reconciled)).toEqual([first]);
    expect(local.savedEventIds).toEqual([first.id, second.id]);
  });

  it("does not overwrite a local movement or session with conflicting remote data", () => {
    const local = createRecovery({ ...session, events: [first] }, true);
    expect(() => mergeRemoteSession(local, { ...session, events: [{ ...first, type: "rotation" }] })).toThrow("differs");
    expect(() => mergeRemoteSession(local, { ...session, startedAt: "2026-12-02T07:00:00.000Z" })).toThrow("different start time");
    expect(local.session.events).toEqual([first]);
  });
  it("survives refresh with pending events and completion intent intact", () => {
    const queued = { ...addMovement(addMovement(createRecovery(session), first), second), completionRequestedAt: "2026-12-02T08:03:00.000Z" };
    const restored = parseRecovery(JSON.stringify(queued));
    expect(restored.completionRequestedAt).toBe(queued.completionRequestedAt);
    expect(pendingEvents(restored)).toEqual([first, second]);
    expect(restored.sessionSaved).toBe(false);
  });

  it("retains unacknowledged events when a remote session is merged", () => {
    const queued = addMovement(addMovement(createRecovery(session), first), second);
    const merged = mergeRemoteSession(queued, { ...session, events: [first] });
    expect(merged.session.events).toEqual([first, second]);
    expect(pendingEvents(merged)).toEqual([second]);
    expect(merged.sessionSaved).toBe(true);
  });

  it("keeps the chosen rating durably with completion intent through refresh and remote merge", () => {
    const queued = requestCompletion(addMovement(createRecovery(session), first), 3, "2026-12-02T08:03:00.000Z");
    const restored = parseRecovery(JSON.stringify(queued));
    expect(restored.session.intensity).toBe(3);
    const merged = mergeRemoteSession(restored, { ...session, events: [first] });
    expect(merged.session.intensity).toBe(3);
    expect(merged.completionRequestedAt).toBe(queued.completionRequestedAt);
    expect(requestCompletion(merged, 1, "2026-12-02T08:04:00.000Z")).toBe(merged);
  });

  it("requires confirmation of the same pending intensity before clearing recovery", () => {
    const queued = requestCompletion(createRecovery(session), 2, "2026-12-02T08:03:00.000Z");
    const completed = { ...session, completedAt: queued.completionRequestedAt };
    expect(() => assertCompletionIntensity(queued, completed)).toThrow("confirm your session’s intensity");
    expect(() => assertCompletionIntensity(queued, { ...completed, intensity: 1 })).toThrow();
    expect(() => assertCompletionIntensity(queued, { ...completed, intensity: 2 })).not.toThrow();
    const legacy = { ...createRecovery(session), completionRequestedAt: completed.completedAt };
    expect(() => assertCompletionIntensity(legacy, completed)).not.toThrow();
  });

  it("rejects invalid ratings without corrupting legacy recovery records", () => {
    expect(parseRecovery(JSON.stringify(createRecovery(session))).session.intensity).toBeUndefined();
    for (const intensity of [0, 4, 1.5, "2", false]) {
      expect(() => parseRecovery(JSON.stringify(createRecovery({ ...session, intensity: intensity as never })))).toThrow();
      expect(() => requestCompletion(createRecovery(session), intensity as never, "2026-12-02T08:03:00.000Z")).toThrow();
    }
  });

  it("handles a retry after the backend saved but the response was lost", () => {
    const queued = addMovement(createRecovery(session), first);
    const reconciled = mergeRemoteSession(queued, { ...session, events: [first] });
    expect(reconciled.session.events).toHaveLength(1);
    expect(pendingEvents(reconciled)).toEqual([]);
    expect(acknowledgeEvent(acknowledgeEvent(queued, first.id), first.id).savedEventIds).toEqual([first.id]);
  });

  it("does not acknowledge a movement absent from the recovery copy", () => {
    expect(acknowledgeEvent(createRecovery(session), "unknown").savedEventIds).toEqual([]);
  });

  it("blocks movements after completion has been requested", () => {
    const completing = { ...createRecovery(session), completionRequestedAt: "2026-12-02T08:03:00.000Z" };
    expect(() => addMovement(completing, first)).toThrow("being completed");
  });

  it("preserves notes and the original completion time, rejects overlong notes, and trims only on submit", () => {
    const draft = createRecovery({ ...session, notes: "  after dinner  " });
    expect(parseRecovery(JSON.stringify(draft)).session.notes).toBe("  after dinner  ");
    const submitted = requestCompletion(draft, 2, "2026-12-02T08:03:00.000Z");
    expect(submitted.session.notes).toBe("after dinner");
    expect(requestCompletion(submitted, 1, "2026-12-02T08:04:00.000Z", "changed")).toBe(submitted);
    expect(() => requestCompletion(draft, 2, "2026-12-02T08:03:00.000Z", "x".repeat(2001))).toThrow();
    expect(() => parseRecovery(JSON.stringify(createRecovery({ ...session, notes: 12 as never })))).toThrow();
  });

  it("rejects corrupt recovery records rather than replacing them", () => {
    expect(() => parseRecovery('{"version":1,"session":null}')).toThrow();
    const invalid = { ...createRecovery(session), session: { ...session, events: [{ ...first, quadrant: "middle" }] } };
    expect(() => parseRecovery(JSON.stringify(invalid))).toThrow();
  });

  it("rejects records from a different session", () => {
    expect(() => addMovement(createRecovery(session), { ...first, sessionId: "other" })).toThrow("different session");
    expect(() => mergeRemoteSession(createRecovery(session), { ...session, id: "other" })).toThrow("different session");
  });

  it("recovers an offline undo with the original payload and corrected counts intact", () => {
    const queued = addMovement(addMovement(createRecovery(session, true), first), second);
    const removed = undoLastMovement(queued, "2026-12-02T08:03:00.000Z");
    expect(removed.session.events).toEqual([first]);
    expect(removed.session.undoneEventIds).toEqual([second.id]);
    expect(pendingEvents(removed)).toEqual([first]);
    expect(pendingUndos(removed)).toEqual([{ event: second, undoneAt: "2026-12-02T08:03:00.000Z" }]);
    expect(hasPendingRecovery(removed)).toBe(true);
    expect(parseRecovery(JSON.stringify(removed))).toEqual(removed);
    expect(queued.session.events).toEqual([first, second]);
  });

  it("undoes rapid consecutive movements latest-first and stops when the session is empty", () => {
    const queued = addMovement(addMovement(createRecovery(session), first), second);
    const once = undoLastMovement(queued, "2026-12-02T08:03:00.000Z");
    const twice = undoLastMovement(once, "2026-12-02T08:03:00.001Z");
    expect(twice.session.events).toEqual([]);
    expect(pendingEvents(twice)).toEqual([]);
    expect(pendingUndos(twice).map(undo => undo.event.id)).toEqual([second.id, first.id]);
    expect(undoLastMovement(twice, "2026-12-02T08:03:00.002Z")).toBe(twice);
  });

  it("does not resurrect a removed movement from stale server reads before or after acknowledgement", () => {
    const active = { ...session, events: [first, second] };
    const removed = undoLastMovement(createRecovery(active, true), "2026-12-02T08:03:00.000Z");
    const staleMerge = mergeRemoteSession(removed, active);
    expect(staleMerge.session.events).toEqual([first]);
    const confirmed = acknowledgeUndo(staleMerge, pendingUndos(staleMerge)[0]);
    expect(pendingUndos(confirmed)).toEqual([]);
    expect(hasPendingRecovery(confirmed)).toBe(false);
    const afterRefresh = mergeRemoteSession(parseRecovery(JSON.stringify(confirmed)), active);
    expect(afterRefresh.session.events).toEqual([first]);
    expect(afterRefresh.session.undoneEventIds).toEqual([second.id]);
  });

  it("honors a remote tombstone even if its original movement was still waiting to upload locally", () => {
    const local = addMovement(createRecovery(session), first);
    const merged = mergeRemoteSession(local, { ...session, events: [], undoneEventIds: [first.id] });
    expect(merged.session.events).toEqual([]);
    expect(pendingEvents(merged)).toEqual([]);
    expect(merged.session.undoneEventIds).toEqual([first.id]);
    expect(hasPendingRecovery(merged)).toBe(false);
    expect(() => addMovement(merged, first)).toThrow("already removed");
  });

  it("ignores the late original upload acknowledgement after the user has undone that movement", () => {
    const removed = undoLastMovement(addMovement(createRecovery(session, true), first), "2026-12-02T08:03:00.000Z");
    expect(acknowledgeEvent(removed, first.id)).toBe(removed);
    const acknowledged = acknowledgeUndo(removed, pendingUndos(removed)[0]);
    expect(acknowledgeUndo(acknowledged, pendingUndos(removed)[0])).toBe(acknowledged);
    expect(acknowledged.session.events).toEqual([]);
    expect(hasPendingRecovery(acknowledged)).toBe(false);
  });

  it("accepts a retry's earlier canonical removal time but rejects changed event data or a later time", () => {
    const removed = undoLastMovement(createRecovery({ ...session, events: [second] }, true), "2026-12-02T08:05:00.000Z");
    const undo = pendingUndos(removed)[0];
    const acknowledged = acknowledgeUndo(removed, { ...undo, undoneAt: "2026-12-02T08:04:00.000Z" });
    expect(pendingUndos(acknowledged)).toEqual([]);
    expect(() => acknowledgeUndo(removed, { ...undo, undoneAt: "2026-12-02T08:06:00.000Z" })).toThrow("confirm this movement removal");
    expect(() => acknowledgeUndo(removed, { ...undo, event: { ...second, type: "kick" } })).toThrow();
    expect(() => acknowledgeUndo(removed, { ...undo, event: { ...second, sessionId: "another-session" } })).toThrow();
    expect(acknowledgeUndo(removed, { ...undo, event: first })).toBe(removed);
    expect(pendingUndos(removed)).toEqual([undo]);
  });

  it("requires removal confirmation before clearing completion and rejects reappearing movements", () => {
    const removed = undoLastMovement(createRecovery({ ...session, events: [first, second] }, true), "2026-12-02T08:03:00.000Z");
    const completing = requestCompletion(removed, 2, "2026-12-02T08:04:00.000Z");
    const canonical = { ...completing.session, completedAt: completing.completionRequestedAt };
    expect(() => assertCompletionUndos(completing, canonical)).toThrow("confirm every movement removal");
    const acknowledged = acknowledgeUndo(completing, pendingUndos(completing)[0]);
    expect(() => assertCompletionUndos(acknowledged, canonical)).not.toThrow();
    expect(() => assertCompletionUndos(acknowledged, { ...canonical, undoneEventIds: [] })).toThrow();
    expect(() => assertCompletionUndos(acknowledged, { ...canonical, events: [first, second] })).toThrow();
    expect(() => undoLastMovement(completing, "2026-12-02T08:05:00.000Z")).toThrow("being completed");
  });

  it("keeps a chosen intensity and queued removal through remote merges during completion", () => {
    const removed = undoLastMovement(addMovement(createRecovery(session), first), "2026-12-02T08:03:00.000Z");
    const completing = requestCompletion(removed, 3, "2026-12-02T08:04:00.000Z");
    const merged = mergeRemoteSession(completing, { ...session, events: [first] });
    expect(merged.session.events).toEqual([]);
    expect(merged.session.intensity).toBe(3);
    expect(merged.completionRequestedAt).toBe(completing.completionRequestedAt);
    expect(pendingUndos(merged)).toEqual(pendingUndos(completing));
  });

  it("keeps legacy recovery readable and refuses invalid or conflicting removal records", () => {
    expect(parseRecovery(JSON.stringify(createRecovery(session))).pendingUndos).toBeUndefined();
    const removed = undoLastMovement(createRecovery({ ...session, events: [first] }), "2026-12-02T08:03:00.000Z");
    const undo = pendingUndos(removed)[0];
    expect(isMovementUndo({ ...undo, undoneAt: "2026-12-02T07:59:00.000Z" })).toBe(false);
    for (const invalid of [
      { ...removed, pendingUndos: [{ ...undo, undoneAt: "not-a-date" }] },
      { ...removed, pendingUndos: [{ ...undo, event: { ...first, sessionId: "other" } }] },
      { ...removed, pendingUndos: [undo, undo] },
      { ...removed, session: { ...removed.session, undoneEventIds: [] } },
      { ...removed, session: { ...removed.session, events: [first] } },
      { ...removed, session: { ...removed.session, undoneEventIds: [first.id, first.id] } }
    ]) expect(() => parseRecovery(JSON.stringify(invalid))).toThrow();
  });
});
