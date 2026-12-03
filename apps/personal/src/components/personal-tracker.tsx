"use client";

import { TrackerApp } from "@movement/ui/tracker-app";
import { personalStore } from "@/lib/tracker-store";

export function PersonalTracker() {
  return <TrackerApp store={personalStore} copy={{
    greeting: "Hi, Sowmya!",
    summaryIntro: "Here’s your tracking summary, Sowmya.",
    savedMessage: "Session saved to Google Sheets",
    setupTitle: "Google Sheets isn’t connected yet.",
    setupActive: " Your movements stay on this browser, waiting to sync. Connect your sheet to save and finish this session.",
    setupReady: " You can try the tracker. Movements will wait in this browser until your sheet is connected."
  }} />;
}
