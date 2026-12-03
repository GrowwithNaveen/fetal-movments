"use client";

import { TrackerApp } from "@movement/ui/tracker-app";
import { createBrowserStore, DEMO_LOCK_NAME, DEMO_RECOVERY_KEY } from "@/lib/browser-store";

const demoStore = createBrowserStore();

export function DemoTracker() {
  return <TrackerApp store={demoStore} recoveryKey={DEMO_RECOVERY_KEY} lockName={DEMO_LOCK_NAME}
    banner={<p className="demo-notice">Demo · Your sessions stay in this browser.</p>}
    copy={{
      greeting: "Movement tracker",
      summaryIntro: "Here’s your tracking summary.",
      savedMessage: "Demo session saved in this browser",
      setupTitle: "Demo storage isn’t available.",
      setupActive: " Allow browser storage to save and finish this demo session.",
      setupReady: " Allow browser storage to try the demo."
    }} />;
}
