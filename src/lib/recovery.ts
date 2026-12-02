import { QUADRANTS, isSessionIntensity, type MovementEvent, type Session, type SessionIntensity } from "./types";

export const RECOVERY_KEY = "baby-movement-tracker:recovery:v1";
export interface Recovery {
  version: 1;
  session: Session;
  sessionSaved: boolean;
  savedEventIds: string[];
  completionRequestedAt: string | null;
}

const isDate = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length < 200;

export function isMovement(value: unknown): value is MovementEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<MovementEvent>;
  return isId(event.id) && isId(event.sessionId) && (event.type === "kick" || event.type === "rotation") &&
    QUADRANTS.includes(event.quadrant!) && isDate(event.recordedAt);
}

export function isSession(value: unknown): value is Session {
  if (!value || typeof value !== "object") return false;
  const session = value as Partial<Session>;
  return isId(session.id) && isDate(session.startedAt) &&
    (session.intensity == null || isSessionIntensity(session.intensity)) &&
    (session.completedAt === null || isDate(session.completedAt)) && Array.isArray(session.events) &&
    session.events.every(event => isMovement(event) && event.sessionId === session.id);
}

export function parseRecovery(value: string): Recovery {
  const parsed = JSON.parse(value) as Partial<Recovery>;
  if (parsed.version !== 1 || !isSession(parsed.session) || typeof parsed.sessionSaved !== "boolean" ||
    !Array.isArray(parsed.savedEventIds) || !parsed.savedEventIds.every(isId) ||
    !(parsed.completionRequestedAt === null || isDate(parsed.completionRequestedAt))) {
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
  return recovery.session.events.filter(event => !saved.has(event.id));
}

export function addMovement(recovery: Recovery, event: MovementEvent): Recovery {
  if (recovery.session.completedAt || recovery.completionRequestedAt) throw new Error("This session is being completed.");
  if (event.sessionId !== recovery.session.id) throw new Error("Movement belongs to a different session.");
  if (recovery.session.events.some(existing => existing.id === event.id)) return recovery;
  return { ...recovery, session: { ...recovery.session, events: [...recovery.session.events, event] } };
}

export function acknowledgeEvent(recovery: Recovery, id: string): Recovery {
  if (!recovery.session.events.some(event => event.id === id)) return recovery;
  return { ...recovery, savedEventIds: [...new Set([...recovery.savedEventIds, id])] };
}

export function mergeRemoteSession(recovery: Recovery, remote: Session): Recovery {
  if (remote.id !== recovery.session.id) throw new Error("Server returned a different session.");
  const events = new Map(remote.events.map(event => [event.id, event]));
  for (const event of recovery.session.events) if (!events.has(event.id)) events.set(event.id, event);
  return {
    ...recovery,
    sessionSaved: true,
    session: {
      ...remote,
      ...(recovery.completionRequestedAt && isSessionIntensity(recovery.session.intensity) ? { intensity: recovery.session.intensity } : {}),
      events: [...events.values()].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
    },
    savedEventIds: [...new Set([...recovery.savedEventIds, ...remote.events.map(event => event.id)])]
  };
}

export function requestCompletion(recovery: Recovery, intensity: SessionIntensity, completedAt: string): Recovery {
  if (!isSessionIntensity(intensity)) throw new Error("Choose an intensity from 1 to 3 before saving your session.");
  if (!isDate(completedAt)) throw new Error("The completion time could not be read.");
  if (recovery.completionRequestedAt || recovery.session.completedAt) return recovery;
  return { ...recovery, session: { ...recovery.session, intensity }, completionRequestedAt: completedAt };
}

export function assertCompletionIntensity(recovery: Recovery, confirmed: Session): void {
  if (recovery.completionRequestedAt && isSessionIntensity(recovery.session.intensity) && confirmed.intensity !== recovery.session.intensity) {
    throw new Error("We couldn’t confirm your session’s intensity. Your recovery copy is still here; please retry saving.");
  }
}

export function hasPendingRecovery(recovery: Recovery | null): boolean {
  return !!recovery && (!recovery.sessionSaved || pendingEvents(recovery).length > 0 || !!recovery.completionRequestedAt);
}
