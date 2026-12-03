import { MAX_SESSION_NOTES, QUADRANTS, isSessionIntensity, type MovementEvent, type MovementUndo, type Session, type SessionIntensity } from "./types";

export const RECOVERY_KEY = "baby-movement-tracker:recovery:v1";
export interface Recovery {
  version: 1;
  session: Session;
  sessionSaved: boolean;
  savedEventIds: string[];
  completionRequestedAt: string | null;
  pendingUndos?: MovementUndo[];
}

const isDate = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length < 200;

export function isMovement(value: unknown): value is MovementEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<MovementEvent>;
  return isId(event.id) && isId(event.sessionId) && (event.type === "kick" || event.type === "rotation") &&
    QUADRANTS.includes(event.quadrant!) && isDate(event.recordedAt);
}

export function isMovementUndo(value: unknown): value is MovementUndo {
  if (!value || typeof value !== "object") return false;
  const undo = value as Partial<MovementUndo>;
  return isMovement(undo.event) && isDate(undo.undoneAt) && Date.parse(undo.undoneAt) >= Date.parse(undo.event.recordedAt);
}

function sameMovement(a: MovementEvent, b: MovementEvent): boolean {
  return a.id === b.id && a.sessionId === b.sessionId && a.type === b.type && a.quadrant === b.quadrant && a.recordedAt === b.recordedAt;
}

export function isSession(value: unknown): value is Session {
  if (!value || typeof value !== "object") return false;
  const session = value as Partial<Session>;
  const removed = session.undoneEventIds;
  return isId(session.id) && isDate(session.startedAt) &&
    (removed === undefined || (Array.isArray(removed) && removed.every(isId) && new Set(removed).size === removed.length)) &&
    (session.intensity == null || isSessionIntensity(session.intensity)) &&
    (session.notes === undefined || (typeof session.notes === "string" && session.notes.length <= MAX_SESSION_NOTES)) &&
    (session.completedAt === null || isDate(session.completedAt)) && Array.isArray(session.events) &&
    session.events.every(event => isMovement(event) && event.sessionId === session.id && !removed?.includes(event.id));
}

export function parseRecovery(value: string): Recovery {
  const parsed = JSON.parse(value) as Partial<Recovery>;
  if (parsed.version !== 1 || !isSession(parsed.session) || typeof parsed.sessionSaved !== "boolean" ||
    !Array.isArray(parsed.savedEventIds) || !parsed.savedEventIds.every(isId) ||
    !(parsed.completionRequestedAt === null || isDate(parsed.completionRequestedAt)) ||
    (parsed.pendingUndos !== undefined && (!Array.isArray(parsed.pendingUndos) || !parsed.pendingUndos.every(undo =>
      isMovementUndo(undo) && undo.event.sessionId === parsed.session!.id && parsed.session!.undoneEventIds?.includes(undo.event.id)) ||
      new Set(parsed.pendingUndos.map(undo => undo.event.id)).size !== parsed.pendingUndos.length))) {
    throw new Error("The recovery record could not be read.");
  }
  return parsed as Recovery;
}

export function createRecovery(session: Session, saved = false): Recovery {
  return {
    version: 1, session, sessionSaved: saved,
    savedEventIds: saved ? session.events.map(event => event.id) : [],
    completionRequestedAt: null
  };
}

export function pendingEvents(recovery: Recovery): MovementEvent[] {
  const saved = new Set(recovery.savedEventIds);
  const removed = new Set([...(recovery.session.undoneEventIds ?? []), ...pendingUndos(recovery).map(undo => undo.event.id)]);
  return recovery.session.events.filter(event => !saved.has(event.id) && !removed.has(event.id));
}

export function pendingUndos(recovery: Recovery): MovementUndo[] {
  return recovery.pendingUndos ?? [];
}

export function addMovement(recovery: Recovery, event: MovementEvent): Recovery {
  if (recovery.session.completedAt || recovery.completionRequestedAt) throw new Error("This session is being completed.");
  if (event.sessionId !== recovery.session.id) throw new Error("Movement belongs to a different session.");
  if (recovery.session.undoneEventIds?.includes(event.id)) throw new Error("This movement was already removed.");
  if (recovery.session.events.some(existing => existing.id === event.id)) return recovery;
  return { ...recovery, session: { ...recovery.session, events: [...recovery.session.events, event] } };
}

export function undoLastMovement(recovery: Recovery, undoneAt: string): Recovery {
  if (recovery.session.completedAt || recovery.completionRequestedAt) throw new Error("This session is being completed.");
  const event = recovery.session.events.at(-1);
  if (!event) return recovery;
  const undo = { event, undoneAt };
  if (!isMovementUndo(undo)) throw new Error("The movement removal time could not be read.");
  return {
    ...recovery,
    session: {
      ...recovery.session,
      events: recovery.session.events.filter(existing => existing.id !== event.id),
      undoneEventIds: [...new Set([...(recovery.session.undoneEventIds ?? []), event.id])]
    },
    pendingUndos: [...pendingUndos(recovery), undo]
  };
}

export function acknowledgeUndo(recovery: Recovery, confirmed: MovementUndo): Recovery {
  const requested = pendingUndos(recovery).find(undo => undo.event.id === confirmed.event.id);
  if (!requested) return recovery;
  if (!isMovementUndo(confirmed) || !sameMovement(requested.event, confirmed.event) || Date.parse(confirmed.undoneAt) > Date.parse(requested.undoneAt)) {
    throw new Error("We couldn’t confirm this movement removal. It is still pending on this device.");
  }
  return {
    ...recovery,
    session: {
      ...recovery.session,
      events: recovery.session.events.filter(event => event.id !== confirmed.event.id),
      undoneEventIds: [...new Set([...(recovery.session.undoneEventIds ?? []), confirmed.event.id])]
    },
    pendingUndos: pendingUndos(recovery).filter(undo => undo.event.id !== confirmed.event.id)
  };
}

export function acknowledgeEvent(recovery: Recovery, id: string): Recovery {
  if (!recovery.session.events.some(event => event.id === id)) return recovery;
  return { ...recovery, savedEventIds: [...new Set([...recovery.savedEventIds, id])] };
}

export function mergeRemoteSession(recovery: Recovery, remote: Session): Recovery {
  if (remote.id !== recovery.session.id) throw new Error("Server returned a different session.");
  if (Date.parse(remote.startedAt) !== Date.parse(recovery.session.startedAt)) throw new Error("The saved session has a different start time. Your recovery copy has been kept for review.");
  for (const local of recovery.session.events) {
    const saved = remote.events.find(event => event.id === local.id);
    if (saved && !sameMovement(saved, local)) throw new Error("A saved movement differs from this device’s copy. Both copies need review before saving can continue.");
  }
  const removed = new Set([...(remote.undoneEventIds ?? []), ...(recovery.session.undoneEventIds ?? []), ...pendingUndos(recovery).map(undo => undo.event.id)]);
  const events = new Map(remote.events.map(event => [event.id, event]));
  for (const event of recovery.session.events) if (!events.has(event.id)) events.set(event.id, event);
  return {
    ...recovery,
    sessionSaved: true,
    session: {
      ...remote,
      ...(recovery.completionRequestedAt && isSessionIntensity(recovery.session.intensity) ? { intensity: recovery.session.intensity } : {}),
      ...(removed.size ? { undoneEventIds: [...removed] } : {}),
      events: [...events.values()].filter(event => !removed.has(event.id)).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
    },
    // A previous acknowledgement is not evidence that a record still exists.
    // Missing active events must be replayed with their original stable IDs.
    savedEventIds: [...new Set(remote.events.map(event => event.id))]
  };
}

export function requestCompletion(recovery: Recovery, intensity: SessionIntensity, completedAt: string, notes = recovery.session.notes ?? ""): Recovery {
  if (!isSessionIntensity(intensity)) throw new Error("Choose an intensity from 1 to 3 before saving your session.");
  if (!isDate(completedAt)) throw new Error("The completion time could not be read.");
  if (typeof notes !== "string" || notes.length > MAX_SESSION_NOTES) throw new Error("Please keep notes to 2,000 characters.");
  if (recovery.completionRequestedAt || recovery.session.completedAt) return recovery;
  return { ...recovery, session: { ...recovery.session, intensity, notes: notes.trim() }, completionRequestedAt: completedAt };
}

/** A successful batch response must confirm the exact local submission before it is cleared. */
export function assertCompletedUpload(recovery: Recovery, confirmed: Session): void {
  if (!isSession(confirmed) || confirmed.id !== recovery.session.id || confirmed.startedAt !== recovery.session.startedAt ||
    confirmed.completedAt !== recovery.completionRequestedAt || (confirmed.notes ?? "") !== (recovery.session.notes ?? "")) {
    throw new Error("We couldn’t confirm the complete session. Your local copy is still here; please retry.");
  }
  assertCompletionIntensity(recovery, confirmed);
  const removed = new Set(confirmed.undoneEventIds ?? []);
  if (recovery.session.events.some(event => !confirmed.events.some(saved => sameMovement(event, saved))) ||
    (recovery.session.undoneEventIds ?? []).some(id => !removed.has(id))) {
    throw new Error("We couldn’t confirm every movement and correction. Your local copy is still here; please retry.");
  }
}

export function assertCompletionIntensity(recovery: Recovery, confirmed: Session): void {
  if (recovery.completionRequestedAt && isSessionIntensity(recovery.session.intensity) && confirmed.intensity !== recovery.session.intensity) {
    throw new Error("We couldn’t confirm your session’s intensity. Your recovery copy is still here; please retry saving.");
  }
}

export function assertCompletionUndos(recovery: Recovery, confirmed: Session): void {
  const removed = new Set(recovery.session.undoneEventIds ?? []);
  const confirmedRemoved = new Set(confirmed.undoneEventIds ?? []);
  if (pendingUndos(recovery).length || confirmed.events.some(event => removed.has(event.id)) || [...removed].some(id => !confirmedRemoved.has(id))) {
    throw new Error("We couldn’t confirm every movement removal. Your recovery copy is still here; please retry saving.");
  }
}

export function hasPendingRecovery(recovery: Recovery | null): boolean {
  return !!recovery && (!recovery.sessionSaved || pendingEvents(recovery).length > 0 || pendingUndos(recovery).length > 0 || !!recovery.completionRequestedAt);
}
