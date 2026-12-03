import type { MovementEvent, MovementUndo, Session, SessionIntensity } from "./types";
import type { Recovery } from "./recovery";

export class TrackerStoreError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) { super(message); }
}

export function isMissingSession(error: unknown): boolean {
  return error instanceof TrackerStoreError && error.status === 404 && error.code === "SESSION_NOT_FOUND";
}

/** Storage boundary shared by the personal HTTP API and the public browser demo.
 * A future authenticated Supabase adapter implements this same contract.
 */
export interface TrackerStore {
  isConfigured(): Promise<boolean>;
  listSessions(signal?: AbortSignal): Promise<Session[]>;
  getSession(id: string): Promise<Session>;
  saveCompletedSession(recovery: Recovery): Promise<Session>;
  deleteSession(id: string): Promise<void>;
  createSession(session: Pick<Session, "id" | "startedAt">): Promise<Session>;
  restoreSession(recovery: Recovery): Promise<Session>;
  addMovement(event: MovementEvent): Promise<MovementEvent>;
  undoMovement(undo: MovementUndo): Promise<MovementUndo>;
  completeSession(id: string, completion: { completedAt: string; intensity?: SessionIntensity }): Promise<Session>;
}

export interface TrackerOptions {
  store: TrackerStore;
  /** Keep the personal app's original keys so existing recovery is preserved. */
  recoveryKey?: string;
  lockName?: string;
}
