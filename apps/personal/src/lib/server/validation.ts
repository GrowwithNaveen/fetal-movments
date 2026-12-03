import { MAX_SESSION_NOTES, QUADRANTS, isSessionIntensity, type MovementEvent, type MovementUndo, type SessionIntensity } from "@movement/tracker/types";
import { TrackerError } from "./errors";
import { parseRecovery, type Recovery } from "@movement/tracker/recovery";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function validateRecoveryRestore(value: unknown, sessionId: string): Recovery {
  let recovery: Recovery;
  try { recovery = parseRecovery(JSON.stringify(value)); }
  catch { throw new TrackerError("This recovery copy could not be read. The original has been left untouched.", "INVALID_RECOVERY"); }
  if (validateId(recovery.session.id) !== sessionId) throw new TrackerError("This backup belongs to a different session.", "INVALID_RECOVERY");
  validateTimestamp(recovery.session.startedAt);
  if (recovery.session.completedAt) validateTimestamp(recovery.session.completedAt);
  if (recovery.completionRequestedAt) validateTimestamp(recovery.completionRequestedAt);
  for (const event of recovery.session.events) validateEvent(event, sessionId);
  for (const undo of recovery.pendingUndos ?? []) validateUndo(undo, sessionId, validateId(undo.event.id));
  for (const id of recovery.session.undoneEventIds ?? []) validateId(id);
  return recovery;
}
export function validateCompletedUpload(value: unknown, sessionId: string): Recovery {
  const recovery = validateRecoveryRestore(value, sessionId);
  if (!recovery.completionRequestedAt || !isSessionIntensity(recovery.session.intensity)) throw new TrackerError("Complete the session and choose its intensity before uploading.", "INVALID_RECORD");
  if (recovery.session.completedAt && recovery.session.completedAt !== recovery.completionRequestedAt) throw new TrackerError("The session completion times differ.", "INVALID_RECORD");
  if ((recovery.session.notes?.length ?? 0) > MAX_SESSION_NOTES) throw new TrackerError("Please keep notes to 2,000 characters.", "INVALID_RECORD");
  return recovery;
}
export function validateIntensity(value: unknown): SessionIntensity | undefined {
  // Missing values support retries from clients/recovery records predating intensity.
  if (value === undefined) return undefined;
  if (!isSessionIntensity(value)) throw new TrackerError("Choose an intensity from 1 to 3 before saving your session.", "INVALID_RECORD");
  return value;
}
export function validateId(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) {
    throw new TrackerError("This record has an invalid identifier. Please try again.", "INVALID_RECORD");
  }
  return value.toLowerCase();
}
export function validateTimestamp(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) {
    throw new TrackerError("This record has an invalid date. Please try again.", "INVALID_RECORD");
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 19) !== value.slice(0, 19) || date.getTime() > Date.now() + 5 * 60_000) {
    throw new TrackerError("This record has an invalid date. Please check your device’s clock.", "INVALID_RECORD");
  }
  return date.toISOString();
}
export function validateEvent(value: unknown, sessionId: string): MovementEvent {
  if (!value || typeof value !== "object") throw new TrackerError("This movement could not be read. Please retry.", "INVALID_RECORD");
  const event = value as Record<string, unknown>;
  if ((event.type !== "kick" && event.type !== "rotation") || !QUADRANTS.includes(event.quadrant as never)) {
    throw new TrackerError("This movement could not be read. Please retry.", "INVALID_RECORD");
  }
  const eventSessionId = validateId(event.sessionId);
  if (eventSessionId !== sessionId) throw new TrackerError("This movement belongs to a different session.", "INVALID_RECORD");
  return { id: validateId(event.id), sessionId, type: event.type, quadrant: event.quadrant as MovementEvent["quadrant"], recordedAt: validateTimestamp(event.recordedAt) };
}

export function validateUndo(value: unknown, sessionId: string, eventId: string): MovementUndo {
  if (!value || typeof value !== "object") throw new TrackerError("This undo could not be read. Please retry.", "INVALID_RECORD");
  const body = value as Record<string, unknown>;
  const event = validateEvent(body.event, sessionId);
  if (event.id !== eventId) throw new TrackerError("This undo belongs to a different movement.", "INVALID_RECORD");
  const undoneAt = validateTimestamp(body.undoneAt);
  if (Date.parse(undoneAt) < Date.parse(event.recordedAt)) throw new TrackerError("The undo time is before the movement. Please check your device’s clock.", "INVALID_RECORD");
  return { event, undoneAt };
}
