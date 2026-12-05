import { assertCompletedUpload, isMovement, isMovementUndo, isSession, parseRecovery, type Recovery } from "@movement/tracker/recovery";
import { isSessionIntensity, type MovementEvent, type MovementUndo, type Session } from "@movement/tracker/types";
import { TrackerStoreError, type TrackerStore } from "@movement/tracker/store";
import { createSampleSessions } from "./sample-sessions";

export const DEMO_HISTORY_KEY = "movement-tracker:public-demo:history:v1";
export const DEMO_RECOVERY_KEY = "movement-tracker:public-demo:recovery:v1";
export const DEMO_LOCK_NAME = "movement-tracker:public-demo:active-session";

interface DemoData { version: 1; sessions: Session[]; undos: MovementUndo[]; deletedSessionIds?: string[] }
type BrowserStorage = Pick<Storage, "getItem" | "setItem">;

/** Browser-only, with no API calls, credentials, or personal app imports.
 * Storage access is deferred until a client interaction, never during SSR.
 */
export function createBrowserStore(storage: () => BrowserStorage = () => window.localStorage, includeSamples = false): TrackerStore {
  function read(): DemoData {
    const value = storage().getItem(DEMO_HISTORY_KEY);
    if (!value) return { version: 1, sessions: includeSamples ? createSampleSessions() : [], undos: [] };
    const data = JSON.parse(value) as DemoData;
    if (data.version !== 1 || !Array.isArray(data.sessions) || !data.sessions.every(isSession) ||
      !Array.isArray(data.undos) || !data.undos.every(isMovementUndo) || (data.deletedSessionIds !== undefined && (!Array.isArray(data.deletedSessionIds) || !data.deletedSessionIds.every(id => typeof id === "string")))) {
      throw new Error("We couldn’t read this browser’s demo history. Your existing data has been left untouched.");
    }
    return data;
  }
  function write(data: DemoData) { storage().setItem(DEMO_HISTORY_KEY, JSON.stringify(data)); }
  function assertNotDeleted(data: DemoData, id: string) {
    if (data.deletedSessionIds?.includes(id)) throw new TrackerStoreError("This session was deleted. Your local copy has been kept; it will not be uploaded again.", "SESSION_DELETED", 409);
  }
  function find(data: DemoData, id: string) {
    assertNotDeleted(data, id);
    const session = data.sessions.find(session => session.id === id);
    if (!session) throw new TrackerStoreError("This demo session could not be found in this browser.", "SESSION_NOT_FOUND", 404);
    return session;
  }
  function editable(session: Session) {
    if (session.completedAt) throw new Error("This session is already complete.");
  }
  function sameEvent(a: MovementEvent, b: MovementEvent) {
    return a.id === b.id && a.sessionId === b.sessionId && a.type === b.type && a.quadrant === b.quadrant && a.recordedAt === b.recordedAt;
  }
  function mergeRecovery(input: Recovery, data: DemoData, finalizing = false): Session {
      const recovery = parseRecovery(JSON.stringify(input));
      assertNotDeleted(data, recovery.session.id);
      let session = data.sessions.find(saved => saved.id === recovery.session.id);
      if (session && Date.parse(session.startedAt) !== Date.parse(recovery.session.startedAt)) throw new Error("The demo session differs from your backup. Both copies need review.");
      if (session?.intensity != null && recovery.session.intensity != null && session.intensity !== recovery.session.intensity && (!finalizing || session.completedAt)) throw new Error("The demo intensity differs from your backup. Both copies need review.");
      if (!session) {
        session = { id: recovery.session.id, startedAt: recovery.session.startedAt, completedAt: null, events: [] };
        data.sessions.push(session);
      }
      const corrections = new Map(data.undos.map(undo => [undo.event.id, undo]));
      const events = new Map(session.events.map(event => [event.id, event]));
      for (const event of recovery.session.events) {
        const existing = data.sessions.flatMap(saved => saved.events).find(saved => saved.id === event.id) ?? corrections.get(event.id)?.event;
        if (existing && !sameEvent(existing, event)) throw new Error("A demo movement differs from your backup. Both copies need review.");
        if (session.completedAt && !events.has(event.id)) throw new Error("This demo session is already complete. Your backup has been kept for review.");
        events.set(event.id, event);
      }
      for (const undo of recovery.pendingUndos ?? []) {
        const previous = corrections.get(undo.event.id);
        const original = data.sessions.flatMap(saved => saved.events).find(saved => saved.id === undo.event.id);
        if ((original && !sameEvent(original, undo.event)) || (previous && (!sameEvent(previous.event, undo.event) || Date.parse(previous.undoneAt) > Date.parse(undo.undoneAt)))) throw new Error("A demo correction differs from your backup. Both copies need review.");
        if (session.completedAt && !previous) throw new Error("This demo session is already complete. Your backup has been kept for review.");
        if (!previous) corrections.set(undo.event.id, undo);
      }
      const removed = new Set([...(session.undoneEventIds ?? []), ...(recovery.session.undoneEventIds ?? [])]);
      for (const undo of corrections.values()) if (undo.event.sessionId === session.id) removed.add(undo.event.id);
      for (const id of removed) {
        if (!corrections.has(id) || corrections.get(id)!.event.sessionId !== session.id) throw new Error("An earlier correction needs its original record. Your backup has been kept for review.");
        events.delete(id);
      }
      session.events = [...events.values()].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
      if (session.intensity == null && recovery.session.intensity != null) session.intensity = recovery.session.intensity;
      if (recovery.session.notes !== undefined && !session.completedAt) session.notes = recovery.session.notes;
      if (removed.size) session.undoneEventIds = [...removed];
      data.undos = [...corrections.values()];
      // One browser storage write: a failed restore never saves a partial draft.
      return session;
  }
  return {
    async isConfigured() { return true; },
    async listSessions(signal) { signal?.throwIfAborted(); const data = read(); return data.sessions.filter(session => !data.deletedSessionIds?.includes(session.id)); },
    async getSession(id) { return find(read(), id); },
    async createSession(input) {
      const data = read();
      assertNotDeleted(data, input.id);
      const previous = data.sessions.find(session => session.id === input.id);
      if (previous) {
        if (previous.startedAt !== input.startedAt) throw new Error("This session ID is already in use.");
        return previous;
      }
      const session = { ...input, completedAt: null, events: [] };
      if (!isSession(session)) throw new Error("This session could not be read.");
      data.sessions.push(session);
      write(data);
      return session;
    },
    async restoreSession(input) {
      const data = read();
      const session = mergeRecovery(input, data);
      write(data);
      return session;
    },
    async saveCompletedSession(input) {
      const recovery = parseRecovery(JSON.stringify(input));
      if (!recovery.completionRequestedAt || !isSessionIntensity(recovery.session.intensity)) throw new Error("Complete the session and choose its intensity before uploading.");
      const data = read();
      const session = mergeRecovery(recovery, data, true);
      const latest = Math.max(Date.parse(session.startedAt), ...session.events.map(event => Date.parse(event.recordedAt)), ...(recovery.pendingUndos ?? []).map(undo => Date.parse(undo.undoneAt)));
      if (Date.parse(recovery.completionRequestedAt) < latest) throw new Error("The completion time is before a recorded movement. Please check your device’s clock.");
      if (!session.completedAt) {
        session.completedAt = recovery.completionRequestedAt;
        session.intensity = recovery.session.intensity;
        session.notes = recovery.session.notes ?? "";
      }
      assertCompletedUpload(recovery, session);
      write(data);
      return session;
    },
    async deleteSession(id) {
      const data = read();
      if (!data.sessions.some(session => session.id === id) || data.deletedSessionIds?.includes(id)) return;
      data.deletedSessionIds = [...(data.deletedSessionIds ?? []), id];
      write(data);
    },
    async addMovement(event) {
      if (!isMovement(event)) throw new Error("This movement could not be read.");
      const data = read();
      const session = find(data, event.sessionId);
      const removed = data.undos.find(undo => undo.event.id === event.id);
      const previous = data.sessions.flatMap(session => session.events).find(existing => existing.id === event.id) ?? removed?.event;
      if (previous) {
        if (!sameEvent(previous, event)) throw new Error("This movement ID is already in use.");
        return previous;
      }
      editable(session);
      session.events.push(event);
      write(data);
      return event;
    },
    async undoMovement(undo) {
      if (!isMovementUndo(undo)) throw new Error("This correction could not be read.");
      const data = read();
      const session = find(data, undo.event.sessionId);
      const previous = data.undos.find(existing => existing.event.id === undo.event.id);
      if (previous) {
        if (!sameEvent(previous.event, undo.event)) throw new Error("This correction belongs to a different movement.");
        return previous;
      }
      editable(session);
      const original = data.sessions.flatMap(session => session.events).find(event => event.id === undo.event.id);
      if (original && !sameEvent(original, undo.event)) throw new Error("This correction belongs to a different movement.");
      session.events = session.events.filter(event => event.id !== undo.event.id);
      session.undoneEventIds = [...new Set([...(session.undoneEventIds ?? []), undo.event.id])];
      data.undos.push(undo);
      write(data);
      return undo;
    },
    async completeSession(id, completion) {
      if (!isSessionIntensity(completion.intensity)) throw new Error("Choose an intensity from 1 to 3 before saving your session.");
      if (!Number.isFinite(Date.parse(completion.completedAt))) throw new Error("The completion time could not be read.");
      const data = read();
      const session = find(data, id);
      if (!session.completedAt) {
        session.completedAt = completion.completedAt;
        session.intensity = completion.intensity;
        write(data);
      }
      return session;
    }
  };
}
