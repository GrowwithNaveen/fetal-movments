import { describe, expect, it } from "vitest";
import { acknowledgeEvent, addMovement, createRecovery, mergeRemoteSession, parseRecovery, pendingEvents, requestCompletion, assertCompletionIntensity } from "../src/lib/recovery";
import type { MovementEvent, Session } from "../src/lib/types";

const session: Session = { id: "session-one", startedAt: "2026-12-02T08:00:00.000Z", completedAt: null, events: [] };
const first: MovementEvent = { id: "event-one", sessionId: session.id, type: "kick", quadrant: "upper_left", recordedAt: "2026-12-02T08:01:00.000Z" };
const second: MovementEvent = { ...first, id: "event-two", type: "rotation", quadrant: "lower_right", recordedAt: "2026-12-02T08:02:00.000Z" };

describe("the temporary recovery outbox", () => {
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

  it("rejects corrupt recovery records rather than replacing them", () => {
    expect(() => parseRecovery('{"version":1,"session":null}')).toThrow();
    const invalid = { ...createRecovery(session), session: { ...session, events: [{ ...first, quadrant: "middle" }] } };
    expect(() => parseRecovery(JSON.stringify(invalid))).toThrow();
  });

  it("rejects records from a different session", () => {
    expect(() => addMovement(createRecovery(session), { ...first, sessionId: "other" })).toThrow("different session");
    expect(() => mergeRemoteSession(createRecovery(session), { ...session, id: "other" })).toThrow("different session");
  });
});
