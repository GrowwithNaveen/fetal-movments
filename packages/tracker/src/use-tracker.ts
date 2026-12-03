"use client";

import { isMissingSession, type TrackerOptions } from "./store";
import { useCallback, useEffect, useRef, useState } from "react";
import { isSessionIntensity, type MovementType, type Quadrant, type Session, type SessionIntensity } from "./types";
import {
  RECOVERY_KEY, acknowledgeEvent, addMovement, createRecovery, hasPendingRecovery,
  isMovement, isMovementUndo, isSession, mergeRemoteSession, parseRecovery, pendingEvents, pendingUndos,
  acknowledgeUndo, undoLastMovement as removeLastMovement, requestCompletion, assertCompletionIntensity, assertCompletionUndos, type Recovery
} from "./recovery";

const PERSONAL_LOCK_NAME = "baby-movement-tracker:active-session";
const STORAGE_MESSAGE = "Your browser couldn’t keep a recovery copy. Please allow browser storage before recording more movements.";

export function useTracker({ store, recoveryKey = RECOVERY_KEY, lockName = PERSONAL_LOCK_NAME }: TrackerOptions) {
  const leaseKey = `${lockName}:lease`;
  const [hydrated, setHydrated] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [completedSession, setCompletedSession] = useState<Session | null>(null);
  const [readOnly, setReadOnly] = useState(true);
  const [missingSession, setMissingSession] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const restoringRef = useRef(false);
  const recoveryRef = useRef<Recovery | null>(null);
  const ownerRef = useRef(false);
  const runningRef = useRef(false);
  const rerunRef = useRef(false);
  const mountedRef = useRef(false);
  const storageBlockedRef = useRef(false);
  const leaseOwnerRef = useRef<string | null>(null);
  const usesLeaseRef = useRef(false);
  const syncRef = useRef<() => Promise<void>>(async () => {});

  const setCurrent = useCallback((value: Recovery | null) => {
    recoveryRef.current = value;
    if (mountedRef.current) setRecovery(value);
  }, []);

  const ownsLock = useCallback(() => {
    if (!ownerRef.current) return false;
    if (!usesLeaseRef.current) return true;
    try {
      const lease = JSON.parse(localStorage.getItem(leaseKey) || "null");
      const owns = lease?.id === leaseOwnerRef.current && lease.expiresAt > Date.now();
      if (!owns) { ownerRef.current = false; setReadOnly(true); }
      return owns;
    } catch { return false; }
  }, [leaseKey]);

  // A local write always precedes the visible update or network request. If it fails,
  // recording pauses instead of pretending that a movement has a recovery copy.
  const persist = useCallback((value: Recovery | null): boolean => {
    if (!ownsLock() || storageBlockedRef.current) return false;
    try {
      if (value) localStorage.setItem(recoveryKey, JSON.stringify(value));
      else localStorage.removeItem(recoveryKey);
      setCurrent(value);
      setStorageError(null);
      return true;
    } catch {
      setStorageError(STORAGE_MESSAGE);
      return false;
    }
  }, [ownsLock, setCurrent, recoveryKey]);

  const finish = useCallback((session: Session) => {
    if (persist(null)) {
      setCompletedSession(session);
      setError(null);
    }
  }, [persist]);

  const sync = useCallback(async () => {
    if (!ownsLock() || storageBlockedRef.current || restoringRef.current) return;
    if (runningRef.current) { rerunRef.current = true; return; }
    runningRef.current = true;
    setSyncing(true);
    try {
      const status = { configured: await store.isConfigured() };
      if (!mountedRef.current || !ownsLock()) return;
      setConfigured(status.configured);
      if (!status.configured) return;
      setError(null);
      if (!recoveryRef.current) {
        const response = { sessions: await store.listSessions() };
        if (!Array.isArray(response.sessions) || !response.sessions.every(isSession)) throw new Error("We couldn’t read your sessions. Please retry the connection.");
        if (!mountedRef.current || !ownsLock()) return;
        const active = response.sessions.filter(session => !session.completedAt)
          .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
        if (!recoveryRef.current && active && !persist(createRecovery(active, true))) return;
      }
      do {
        rerunRef.current = false;
        let current = recoveryRef.current;
        if (!current || !ownsLock()) break;

        let response: { session: Session };
        try {
          response = current.sessionSaved
            ? { session: await store.getSession(current.session.id) }
            : { session: await store.createSession({ id: current.session.id, startedAt: current.session.startedAt }) };
        } catch (cause) {
          if (current.sessionSaved && isMissingSession(cause) && mountedRef.current) setMissingSession(true);
          throw cause;
        }
        if (!isSession(response.session)) throw new Error("We couldn’t read the saved session. Your recovery copy is still here.");
        if (response.session.id !== current.session.id) throw new Error("The server returned a different session. Your recovery copy has been kept.");
        if (!mountedRef.current || !ownsLock()) break;
        current = recoveryRef.current;
        if (!current || current.session.id !== response.session.id) break;
        if (response.session.completedAt) assertCompletionIntensity(current, response.session);
        current = mergeRemoteSession(current, response.session);
        if (!persist(current)) break;
        setMissingSession(false);

        while (ownsLock()) {
          current = recoveryRef.current;
          if (!current) break;
          // Removals take priority, including a movement whose upload was still
          // in flight when Undo was pressed. Stable IDs make the tombstone safe
          // to retry even when the original acknowledgement was lost.
          const undo = pendingUndos(current)[0];
          if (undo) {
            const saved = { undo: await store.undoMovement(undo) };
            if (!isMovementUndo(saved.undo) || saved.undo.event.id !== undo.event.id || saved.undo.event.sessionId !== undo.event.sessionId) {
              throw new Error("We couldn’t confirm this movement removal. It is still pending on this device.");
            }
            if (!mountedRef.current || !ownsLock()) break;
            current = recoveryRef.current;
            if (!current || current.session.id !== undo.event.sessionId) break;
            if (!persist(acknowledgeUndo(current, saved.undo))) return;
            continue;
          }
          if (current.session.completedAt) break;
          const event = pendingEvents(current)[0];
          if (!event) break;
          const saved = { event: await store.addMovement(event) };
          if (!isMovement(saved.event) || saved.event.id !== event.id || saved.event.sessionId !== event.sessionId ||
            saved.event.type !== event.type || saved.event.quadrant !== event.quadrant || saved.event.recordedAt !== event.recordedAt) {
            throw new Error("We couldn’t confirm this movement. It is still pending on this device.");
          }
          if (!mountedRef.current || !ownsLock()) break;
          current = recoveryRef.current;
          if (!current || current.session.id !== event.sessionId) break;
          if (!persist(acknowledgeEvent(current, event.id))) return;
        }

        current = recoveryRef.current;
        if (current?.session.completedAt) {
          if (pendingEvents(current).length) throw new Error("This session was completed elsewhere. Your unsaved movements are still kept on this device; please keep this page open.");
          assertCompletionUndos(current, response.session);
          const confirmed = new Set(response.session.events.map(event => event.id));
          if (current.session.events.some(event => !confirmed.has(event.id))) throw new Error("We couldn’t confirm every saved movement in this summary. Your recovery copy is still here; please retry.");
          if (mountedRef.current && ownsLock()) finish(response.session);
          break;
        }
        if (current && ownsLock() && current.completionRequestedAt && pendingEvents(current).length === 0 && pendingUndos(current).length === 0) {
          const result = { session: await store.completeSession(current.session.id, { completedAt: current.completionRequestedAt, ...(isSessionIntensity(current.session.intensity) ? { intensity: current.session.intensity } : {}) }) };
          if (!isSession(result.session) || result.session.id !== current.session.id || !result.session.completedAt) {
            throw new Error("We couldn’t confirm your summary yet. Your session is still kept on this device.");
          }
          // A successful response must acknowledge every movement we sent before
          // the recovery record can be removed.
          const confirmed = new Set(result.session.events.map(event => event.id));
          if (current.session.events.some(event => !confirmed.has(event.id))) throw new Error("Your summary hasn’t confirmed every movement yet. Please retry saving.");
          assertCompletionIntensity(current, result.session);
          assertCompletionUndos(current, result.session);
          if (mountedRef.current && ownsLock()) finish(result.session);
        }
      } while (rerunRef.current && recoveryRef.current && ownsLock());
    } catch (cause) {
      if (mountedRef.current) setError(cause instanceof Error ? cause.message : "We couldn’t save just now. Your pending movements are kept on this device.");
    } finally {
      runningRef.current = false;
      if (mountedRef.current) setSyncing(false);
    }
  }, [finish, ownsLock, persist, store]);
  syncRef.current = sync;

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    let releaseLock: (() => void) | undefined;
    let acquiring = false;

    function loadLocal() {
      try {
        const value = localStorage.getItem(recoveryKey);
        setCurrent(value ? parseRecovery(value) : null);
      } catch {
        storageBlockedRef.current = true;
        setStorageError("We couldn’t read your recovery copy. It has been left untouched. Please keep this browser’s data before troubleshooting.");
      }
      setHydrated(true);
    }

    async function restoreRemote() {
      try {
        const status = { configured: await store.isConfigured() };
        if (cancelled) return;
        setConfigured(status.configured);
        if (!status.configured || !ownerRef.current || storageBlockedRef.current) return;
        if (recoveryRef.current) { await syncRef.current(); return; }
        const response = { sessions: await store.listSessions() };
        if (cancelled || !ownsLock() || recoveryRef.current) return;
        if (!Array.isArray(response.sessions) || !response.sessions.every(isSession)) throw new Error("We couldn’t read your sessions. Please retry the connection.");
        const active = response.sessions.filter(session => !session.completedAt)
          .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
        if (active) persist(createRecovery(active, true));
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "We couldn’t connect just now.");
      }
    }

    async function acquire() {
      if (cancelled || acquiring || ownerRef.current || storageBlockedRef.current) return;
      acquiring = true;
      try {
        if (navigator.locks) {
          await navigator.locks.request(lockName, { ifAvailable: true }, async lock => {
            if (!lock || cancelled) return;
            ownerRef.current = true;
            setReadOnly(false);
            loadLocal();
            void restoreRemote();
            await new Promise<void>(resolve => { releaseLock = resolve; if (cancelled) resolve(); });
            ownerRef.current = false;
          });
        } else {
          // Older browsers use a short renewable lease. Recheck it before every
          // write; a tab that loses ownership cannot mutate the recovery record.
          usesLeaseRef.current = true;
          const lease = JSON.parse(localStorage.getItem(leaseKey) || "null");
          if (!lease || lease.expiresAt < Date.now() || lease.id === leaseOwnerRef.current) {
            const id = leaseOwnerRef.current ||= crypto.randomUUID();
            localStorage.setItem(leaseKey, JSON.stringify({ id, expiresAt: Date.now() + 8_000 }));
            ownerRef.current = true;
            setReadOnly(false);
            loadLocal();
            void restoreRemote();
          }
        }
      } catch (cause) {
        if (!cancelled && !(cause instanceof DOMException && cause.name === "AbortError")) setStorageError(STORAGE_MESSAGE);
      } finally { acquiring = false; }
    }

    loadLocal();
    void acquire();
    void store.isConfigured().then(result => { if (!cancelled) setConfigured(result); }).catch(() => {});
    const ownershipTimer = window.setInterval(() => {
      if (usesLeaseRef.current && ownsLock()) {
        try { localStorage.setItem(leaseKey, JSON.stringify({ id: leaseOwnerRef.current, expiresAt: Date.now() + 8_000 })); }
        catch { setStorageError(STORAGE_MESSAGE); ownerRef.current = false; setReadOnly(true); }
      } else void acquire();
    }, 2_500);
    const retryTimer = window.setInterval(() => {
      if (hasPendingRecovery(recoveryRef.current) && navigator.onLine) void syncRef.current();
    }, 12_000);
    const retryOnline = () => { if (hasPendingRecovery(recoveryRef.current)) void syncRef.current(); };
    const onStorage = (event: StorageEvent) => { if (event.key === recoveryKey && !ownerRef.current) loadLocal(); };
    window.addEventListener("online", retryOnline);
    window.addEventListener("storage", onStorage);
    return () => {
      cancelled = true;
      mountedRef.current = false;
      ownerRef.current = false;
      releaseLock?.();
      clearInterval(ownershipTimer);
      clearInterval(retryTimer);
      window.removeEventListener("online", retryOnline);
      window.removeEventListener("storage", onStorage);
      if (usesLeaseRef.current) {
        try {
          const lease = JSON.parse(localStorage.getItem(leaseKey) || "null");
          if (lease?.id === leaseOwnerRef.current) localStorage.removeItem(leaseKey);
        } catch { /* Keep existing data if storage is unavailable. */ }
      }
    };
  }, [ownsLock, persist, setCurrent, store, recoveryKey, lockName, leaseKey]);

  const startSession = useCallback(async () => {
    if (!hydrated || !ownsLock() || recoveryRef.current || storageBlockedRef.current) return;
    const session: Session = { id: crypto.randomUUID(), startedAt: new Date().toISOString(), completedAt: null, events: [] };
    if (persist(createRecovery(session))) {
      setCompletedSession(null);
      setError(null);
      void syncRef.current();
    }
  }, [hydrated, ownsLock, persist]);

  const recordMovement = useCallback((type: MovementType, quadrant: Quadrant) => {
    const current = recoveryRef.current;
    if (!current || !ownsLock() || current.completionRequestedAt || current.session.completedAt) return false;
    const next = addMovement(current, { id: crypto.randomUUID(), sessionId: current.session.id, type, quadrant, recordedAt: new Date().toISOString() });
    if (!persist(next)) return false;
    void syncRef.current();
    return true;
  }, [ownsLock, persist]);

  const undoLastMovement = useCallback(() => {
    const current = recoveryRef.current;
    if (!current || !ownsLock() || storageBlockedRef.current || current.completionRequestedAt || current.session.completedAt) return false;
    const last = current.session.events.at(-1);
    if (!last) return false;
    // Preserve timestamp ordering if another device's clock was slightly ahead.
    const undoneAt = new Date(Math.max(Date.now(), Date.parse(last.recordedAt))).toISOString();
    if (!persist(removeLastMovement(current, undoneAt))) return false;
    void syncRef.current();
    return true;
  }, [ownsLock, persist]);

  const completeSession = useCallback(async (intensity?: SessionIntensity) => {
    const current = recoveryRef.current;
    if (!current || !ownsLock()) return;
    if (!current.completionRequestedAt) {
      if (!isSessionIntensity(intensity)) {
        setError("Choose an intensity from 1 to 3 before saving your session.");
        return;
      }
      if (!persist(requestCompletion(current, intensity, new Date().toISOString()))) return;
    }
    await syncRef.current();
  }, [ownsLock, persist]);

  const retrySync = useCallback(async () => {
    if (storageBlockedRef.current) return;
    if (recoveryRef.current && !persist(recoveryRef.current)) return;
    await syncRef.current();
  }, [persist]);
  const acknowledgeCompleted = useCallback(() => setCompletedSession(null), []);

  const restoreMissingSession = useCallback(async () => {
    const current = recoveryRef.current;
    if (!current || !missingSession || !ownsLock() || runningRef.current || restoringRef.current || storageBlockedRef.current) return;
    // Keep a separate immutable copy BEFORE making any restoration request.
    try {
      localStorage.setItem(`${recoveryKey}:backup:${current.session.id}:${crypto.randomUUID()}`, JSON.stringify(current));
    } catch {
      setError("We couldn’t keep a separate backup, so no restoration was attempted. Download your recovery copy first and allow browser storage.");
      return;
    }
    restoringRef.current = true;
    setRestoring(true);
    try {
      const remote = await store.restoreSession(current);
      if (!isSession(remote)) throw new Error("The restored session could not be confirmed. Your backup is still here; please retry.");
      if (!mountedRef.current || !ownsLock()) return;
      const latest = recoveryRef.current;
      if (!latest || latest.session.id !== current.session.id) return;
      if (!persist(mergeRemoteSession(latest, remote))) return;
      setMissingSession(false);
      setError(null);
      restoringRef.current = false;
      await syncRef.current();
    } catch (cause) {
      if (mountedRef.current) setError(cause instanceof Error ? cause.message : "Your recovery copy is safe. Restoration could not be confirmed yet.");
    } finally {
      restoringRef.current = false;
      if (mountedRef.current) setRestoring(false);
    }
  }, [missingSession, ownsLock, persist, recoveryKey, store]);

  const getRecoveryCopy = useCallback(() => {
    try { return localStorage.getItem(recoveryKey) ?? (recoveryRef.current ? JSON.stringify(recoveryRef.current) : null); }
    catch { return recoveryRef.current ? JSON.stringify(recoveryRef.current) : null; }
  }, [recoveryKey]);

  return {
    hydrated, configured, session: recovery?.session ?? null,
    pendingCount: recovery ? pendingEvents(recovery).length : 0,
    pendingUndoCount: recovery ? pendingUndos(recovery).length : 0,
    lastMovement: recovery?.session.events.at(-1) ?? null,
    hasPending: hasPendingRecovery(recovery), syncing, error,
    completing: !!recovery?.completionRequestedAt,
    storageError, completedSession, readOnly, missingSession, restoring,
    startSession, recordMovement, undoLastMovement, completeSession, retrySync, acknowledgeCompleted,
    restoreMissingSession, getRecoveryCopy
  };
}
