"use client";

import { TrackerApp } from "@movement/ui/tracker-app";
import { personalStore } from "@/lib/tracker-store";

export function PersonalTracker() {
  return <TrackerApp store={personalStore} copy={{
    greeting: "Hi, Sowmya!",
    summaryIntro: "Here’s your tracking summary, Sowmya.",
    savedMessage: "Session saved to Google Sheets",
    setupTitle: "Google Sheets isn’t connected yet.",
    setupActive: " Your movements stay on this device. You can complete the session now; it will upload when the sheet reconnects.",
    setupReady: " You can try the tracker. Movements stay on this device and upload only after you complete a session."
  }} />;
}
