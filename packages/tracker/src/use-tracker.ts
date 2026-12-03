"use client";

import { type TrackerOptions } from "./store";
import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_SESSION_NOTES, isSessionIntensity, type MovementType, type Quadrant, type Session, type SessionIntensity } from "./types";
import {
  RECOVERY_KEY, addMovement, createRecovery, hasPendingRecovery, isSession,
  parseRecovery, pendingEvents, pendingUndos,
  undoLastMovement as removeLastMovement, requestCompletion, assertCompletedUpload, type Recovery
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
  const recoveryRef = useRef<Recovery | null>(null);
  const ownerRef = useRef(false);
  const runningRef = useRef(false);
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
    if (!ownsLock() || storageBlockedRef.current) return;
    if (runningRef.current) return;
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
      const current = recoveryRef.current;
      // Active movements and Undo stay local. Only a durable completion intent
      // can submit this snapshot, including records recovered from older clients.
      if (!current?.completionRequestedAt || !ownsLock()) return;
      if (!isSessionIntensity(current.session.intensity)) {
        setError("Choose an intensity from 1 to 3 to finish uploading this older session.");
        return;
      }
      const backupKey = `${recoveryKey}:submitted:${current.session.id}`;
      try {
        if (!localStorage.getItem(backupKey)) localStorage.setItem(backupKey, JSON.stringify(current));
      } catch {
        throw new Error("We couldn’t keep the submission backup. Your session is still on this device; allow browser storage and retry.");
      }
      const saved = await store.saveCompletedSession(current);
      assertCompletedUpload(current, saved);
      if (mountedRef.current && ownsLock() && recoveryRef.current?.session.id === current.session.id) finish(saved);
    } catch (cause) {
      if (mountedRef.current) setError(cause instanceof Error ? cause.message : "We couldn’t save just now. Your pending movements are kept on this device.");
    } finally {
      runningRef.current = false;
      if (mountedRef.current) setSyncing(false);
    }
  }, [finish, ownsLock, persist, recoveryKey, store]);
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
        if (recoveryRef.current) {
          if (recoveryRef.current.completionRequestedAt) await syncRef.current();
          return;
        }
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
      if (recoveryRef.current?.completionRequestedAt && navigator.onLine) void syncRef.current();
    }, 12_000);
    const retryOnline = () => { if (recoveryRef.current?.completionRequestedAt) void syncRef.current(); };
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
    }
  }, [hydrated, ownsLock, persist]);

  const recordMovement = useCallback((type: MovementType, quadrant: Quadrant) => {
    const current = recoveryRef.current;
    if (!current || !ownsLock() || current.completionRequestedAt || current.session.completedAt) return false;
    const next = addMovement(current, { id: crypto.randomUUID(), sessionId: current.session.id, type, quadrant, recordedAt: new Date().toISOString() });
    if (!persist(next)) return false;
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
    return true;
  }, [ownsLock, persist]);

  const completeSession = useCallback(async (intensity?: SessionIntensity, notes?: string) => {
    const current = recoveryRef.current;
    if (!current || !ownsLock()) return;
    if (!current.completionRequestedAt || !isSessionIntensity(current.session.intensity)) {
      if (!isSessionIntensity(intensity)) {
        setError("Choose an intensity from 1 to 3 before saving your session.");
        return;
      }
      if (!persist(requestCompletion({ ...current, completionRequestedAt: null }, intensity, current.completionRequestedAt ?? new Date().toISOString(), notes))) return;
    }
    await syncRef.current();
  }, [ownsLock, persist]);

  const updateNotes = useCallback((notes: string) => {
    const current = recoveryRef.current;
    if (!current || current.completionRequestedAt || notes.length > MAX_SESSION_NOTES) return;
    persist({ ...current, session: { ...current.session, notes } });
  }, [persist]);

  const cancelSession = useCallback(async () => {
    const current = recoveryRef.current;
    if (!current || !ownsLock() || current.completionRequestedAt || runningRef.current) return false;
    setSyncing(true);
    try {
      // Only older, already-uploaded active sessions need a remote cancellation.
      // New sessions have never touched Sheets and can simply be discarded locally.
      if (current.sessionSaved) await store.deleteSession(current.session.id);
      if (!persist(null)) return false;
      setError(null);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn’t cancel this session. Your local copy is still here.");
      return false;
    } finally { setSyncing(false); }
  }, [ownsLock, persist, store]);

  const retrySync = useCallback(async () => {
    if (storageBlockedRef.current) return;
    if (recoveryRef.current && !persist(recoveryRef.current)) return;
    await syncRef.current();
  }, [persist]);
  const acknowledgeCompleted = useCallback(() => setCompletedSession(null), []);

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
    needsIntensity: !!recovery?.completionRequestedAt && !isSessionIntensity(recovery?.session.intensity),
    storageError, completedSession, readOnly,
    startSession, recordMovement, undoLastMovement, completeSession, cancelSession, updateNotes, retrySync, acknowledgeCompleted,
    getRecoveryCopy
  };
}
