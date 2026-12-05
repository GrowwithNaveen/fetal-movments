"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { TrackerApp } from "@movement/ui/tracker-app";
import { ConfirmSessionAction } from "@movement/ui/confirm-session-action";
import { createBrowserStore, DEMO_LOCK_NAME, DEMO_RECOVERY_KEY } from "@/lib/browser-store";
import { isSampleSession } from "@/lib/sample-sessions";
import { resetBrowserDemo } from "@/lib/reset-demo";

const demoStore = createBrowserStore(undefined, true);

export function DemoTracker() {
  const [resetPrompt, setResetPrompt] = useState(false);
  if (resetPrompt) return <div className="public-demo"><div className="app-shell demo-reset-shell">
    <h1>Movement tracker demo</h1>
    <ConfirmSessionAction title="Reset this demo?" confirmLabel="Reset demo" cancelLabel="Keep demo" onCancel={() => setResetPrompt(false)} onConfirm={async () => {
      await resetBrowserDemo(); setResetPrompt(false);
    }}><p>This removes your demo sessions, notes and unfinished draft from this browser, then restores the three fictional sample sessions.</p></ConfirmSessionAction>
  </div></div>;
  return <div className="public-demo"><TrackerApp store={demoStore} recoveryKey={DEMO_RECOVERY_KEY} lockName={DEMO_LOCK_NAME}
    sessionLabel={session => isSampleSession(session) ? "Sample session" : undefined}
    banner={<nav className="demo-topbar" aria-label="Demo navigation"><Link href="/" prefetch={false} className="demo-home"><ArrowLeft size={19} aria-hidden="true" />Demo</Link></nav>}
    copy={{
      greeting: "Movement tracker",
      readyHeading: "Ready when you are", activeHeading: "Where did you feel it?",
      readyMessage: "", activeMessage: "",
      summaryIntro: "Here’s your tracking summary.",
      savedMessage: "Demo session saved in this browser",
      setupTitle: "Demo storage isn’t available.",
      setupActive: " Allow browser storage to save and finish this demo session.",
      setupReady: " Allow browser storage to try the demo."
    }} /><footer className="public-demo-footer" aria-label="Demo information">
      <p>Demo sessions stay in this browser.</p>
      <div><span>Sample sessions are fictional.</span><button onClick={() => setResetPrompt(true)}>Reset demo</button></div>
    </footer></div>;
}
