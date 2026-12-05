import { DEMO_HISTORY_KEY, DEMO_LOCK_NAME, DEMO_RECOVERY_KEY } from "./browser-store";
import { createSampleSessions } from "./sample-sessions";

export function resetDemoStorage(storage: Storage): void {
  // Enumerate only known demo records. Never clear all storage or touch personal keys.
  const recoveryKeys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key === DEMO_RECOVERY_KEY || key?.startsWith(`${DEMO_RECOVERY_KEY}:submitted:`)) recoveryKeys.push(key);
  }
  storage.setItem(DEMO_HISTORY_KEY, JSON.stringify({ version: 1, sessions: createSampleSessions(), undos: [] }));
  for (const key of recoveryKeys) storage.removeItem(key);
}

export async function resetBrowserDemo(): Promise<void> {
  // The tracker unmounts before this call, releasing this tab's recording lock.
  if (navigator.locks) {
    await navigator.locks.request(DEMO_LOCK_NAME, { ifAvailable: true }, lock => {
      if (!lock) throw new Error("Close the other demo tabs before resetting this demo. Nothing has been reset.");
      resetDemoStorage(localStorage);
    });
  } else {
    const lease = JSON.parse(localStorage.getItem(`${DEMO_LOCK_NAME}:lease`) || "null");
    if (lease?.expiresAt > Date.now()) throw new Error("Close the other demo tabs, then wait a moment and try again. Nothing has been reset.");
    resetDemoStorage(localStorage);
  }
}
