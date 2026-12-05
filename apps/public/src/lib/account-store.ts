import { assertCompletedUpload, isSession, parseRecovery, type Recovery } from "@movement/tracker/recovery";
import { TrackerStoreError, type TrackerStore } from "@movement/tracker/store";

export interface AccountIdentity { userId: string; accessToken: string }
export interface AccountTransport {
  identity: () => Promise<AccountIdentity | null>;
  rpc: (name: string, args: Record<string, unknown>, accessToken: string, signal?: AbortSignal) => Promise<unknown>;
}

export function accountStorageKeys(project: string, userId: string) {
  const prefix = `movement-tracker:public-account:${project}:${userId}`;
  return { recoveryKey: `${prefix}:recovery:v1`, lockName: `${prefix}:active-session` };
}

/** Each request is pinned to the verified owner's token, including across an
 * account switch while a request is in flight. No demo/personal keys are read. */
export function createAccountStore(ownerId: string, transport: AccountTransport): TrackerStore & { invalidate: () => void } {
  let active = true;
  async function rpc(name: string, args: Record<string, unknown> = {}, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (!active) throw new TrackerStoreError("Sign in to this account again. Your local session has been kept.", "AUTH_CHANGED", 401);
    const identity = await transport.identity();
    signal?.throwIfAborted();
    if (!active || !identity || identity.userId !== ownerId) throw new TrackerStoreError("Your sign-in changed. This session stays with its original account.", "AUTH_CHANGED", 401);
    return transport.rpc(name, args, identity.accessToken, signal);
  }
  function session(value: unknown) {
    if (!isSession(value) || !value.completedAt) throw new TrackerStoreError("We couldn’t confirm the saved session. Your local copy is still here.", "INVALID_RESPONSE", 502);
    return value;
  }
  const localOnly = async (): Promise<never> => { throw new TrackerStoreError("Movements stay on this device until you complete the session.", "COMPLETION_REQUIRED", 400); };
  return {
    invalidate() { active = false; },
    async isConfigured() { return active; },
    async listSessions(signal) {
      const result = await rpc("list_tracker_sessions", {}, signal);
      if (!Array.isArray(result)) throw new TrackerStoreError("We couldn’t read your history. Please retry.", "INVALID_RESPONSE", 502);
      return result.map(session);
    },
    async getSession(id) {
      const result = session(await rpc("get_tracker_session", { p_session_id: id }));
      if (result.id !== id) throw new TrackerStoreError("The saved session did not match the request.", "INVALID_RESPONSE", 502);
      return result;
    },
    async saveCompletedSession(input) {
      const recovery: Recovery = parseRecovery(JSON.stringify(input));
      if (!recovery.completionRequestedAt || recovery.session.intensity == null) return localOnly();
      const result = session(await rpc("save_completed_session", { p_recovery: recovery }));
      assertCompletedUpload(recovery, result);
      return result;
    },
    async deleteSession(id) { await rpc("delete_tracker_session", { p_session_id: id }); },
    createSession: localOnly, restoreSession: localOnly, addMovement: localOnly,
    undoMovement: localOnly, completeSession: localOnly,
  };
}

export function createRpcTransport(url: string, publishableKey: string, request: typeof fetch = fetch): AccountTransport["rpc"] {
  return async (name, args, token, signal) => {
    let response: Response;
    try {
      response = await request(`${url}/rest/v1/rpc/${name}`, {
        method: "POST", credentials: "omit", cache: "no-store", signal,
        headers: { apikey: publishableKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new TrackerStoreError("We couldn’t reach your account. Your session is still on this device; please retry.", "UNAVAILABLE", 503);
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 401 || data?.code === "PGRST301" || data?.code === "PGRST303") throw new TrackerStoreError("Please sign in again to save. Your session is still on this device.", "AUTH_REQUIRED", 401);
      if (data?.code === "P0001" && String(data.message).includes("SESSION_DELETED")) throw new TrackerStoreError("This session was deleted. Your local copy has been kept; it will not be uploaded again.", "SESSION_DELETED", 409);
      if (data?.code === "P0002") throw new TrackerStoreError("This session could not be found in your account.", "SESSION_NOT_FOUND", 404);
      if (data?.code === "23505") throw new TrackerStoreError("The saved session differs from this copy. Both copies have been kept for review.", "SESSION_CONFLICT", 409);
      throw new TrackerStoreError(response.status >= 500 ? "Saving is unavailable right now. Your session is still on this device; please retry." : "We couldn’t save this session. Your local copy has been kept for review.", "SAVE_FAILED", response.status);
    }
    return data;
  };
}
