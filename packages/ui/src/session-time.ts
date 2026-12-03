import type { Session } from "@movement/tracker/types";

/** Display clock times in the viewer’s local time zone, consistently across locales. */
export function formatTime(timestamp: string): string {
  const date = new Date(timestamp);
  const hours = date.getHours();
  return `${String(hours % 12 || 12).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}${hours < 12 ? "am" : "pm"}`;
}

/** Elapsed minutes and seconds; sessions over an hour keep their full minute count. */
export function formatSessionDuration(session: Pick<Session, "startedAt" | "completedAt">): string | null {
  if (!session.completedAt) return null;
  const elapsed = Date.parse(session.completedAt) - Date.parse(session.startedAt);
  if (!Number.isFinite(elapsed) || elapsed < 0) return null;
  const seconds = Math.floor(elapsed / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")} mins`;
}
