import type { MovementEvent, MovementUndo, Session } from "@movement/tracker/types";
import { TrackerStoreError, type TrackerStore } from "@movement/tracker/store";

async function api<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(20_000);
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new TrackerStoreError(result?.error || "We couldn’t connect just now. Your pending movements are kept on this device.", result?.code || "REQUEST_FAILED", response.status);
  return result as T;
}

const sessionPath = (id: string) => `/api/sessions/${encodeURIComponent(id)}`;

/** Same routes and payloads as the original Google Sheets app. */
export const personalStore: TrackerStore = {
  async isConfigured() { return (await api<{ configured: boolean }>("/api/status")).configured; },
  async listSessions(signal) { return (await api<{ sessions: Session[] }>("/api/sessions", undefined, signal)).sessions; },
  async getSession(id) { return (await api<{ session: Session }>(sessionPath(id))).session; },
  async saveCompletedSession(recovery) { return (await api<{ session: Session }>(`${sessionPath(recovery.session.id)}/submit`, recovery)).session; },
  async deleteSession(id) { await api(`${sessionPath(id)}/delete`, {}); },
  async createSession(session) { return (await api<{ session: Session }>("/api/sessions", session)).session; },
  async restoreSession(recovery) { return (await api<{ session: Session }>(`${sessionPath(recovery.session.id)}/restore`, recovery)).session; },
  async addMovement(event) { return (await api<{ event: MovementEvent }>(`${sessionPath(event.sessionId)}/events`, event)).event; },
  async undoMovement(undo) { return (await api<{ undo: MovementUndo }>(`${sessionPath(undo.event.sessionId)}/events/${encodeURIComponent(undo.event.id)}/undo`, undo)).undo; },
  async completeSession(id, completion) { return (await api<{ session: Session }>(`${sessionPath(id)}/complete`, completion)).session; }
};
