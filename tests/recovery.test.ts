import { describe, expect, it } from "vitest";
import { acknowledgeEvent, addMovement, createRecovery, mergeRemoteSession, parseRecovery, pendingEvents } from "../src/lib/recovery";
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
