export const CORNER_QUADRANTS = ["upper_left", "upper_right", "lower_left", "lower_right"] as const;
export const QUADRANTS = [...CORNER_QUADRANTS, "center"] as const;
export type Quadrant = (typeof QUADRANTS)[number];
export type MovementType = "kick" | "rotation";
export type SessionIntensity = 1 | 2 | 3;
export const MAX_SESSION_NOTES = 2000;
export function isSessionIntensity(value: unknown): value is SessionIntensity {
  return value === 1 || value === 2 || value === 3;
}
export const QUADRANT_LABELS: Record<Quadrant, string> = {
  upper_left: "Upper left", upper_right: "Upper right", lower_left: "Lower left", lower_right: "Lower right", center: "Center"
};
export interface MovementEvent {
  id: string;
  sessionId: string;
  type: MovementType;
  quadrant: Quadrant;
  recordedAt: string;
}
export interface MovementUndo {
  event: MovementEvent;
  undoneAt: string;
}
export interface Session {
  id: string;
  startedAt: string;
  completedAt: string | null;
  intensity?: SessionIntensity | null;
  notes?: string;
  events: MovementEvent[];
  undoneEventIds?: string[];
}
export interface Counts { kicks: number; rotations: number }
export interface SessionCounts extends Counts { quadrants: Record<Quadrant, Counts> }
export function countMovements(events: MovementEvent[]): SessionCounts {
  const result: SessionCounts = { kicks: 0, rotations: 0, quadrants: {
    upper_left: { kicks: 0, rotations: 0 }, upper_right: { kicks: 0, rotations: 0 },
    lower_left: { kicks: 0, rotations: 0 }, lower_right: { kicks: 0, rotations: 0 }, center: { kicks: 0, rotations: 0 }
  }};
  const seen = new Set<string>();
  for (const event of events) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    const key = event.type === "kick" ? "kicks" : "rotations";
    result[key]++;
    result.quadrants[event.quadrant][key]++;
  }
  return result;
}
