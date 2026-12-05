import type { MovementType, Quadrant, Session, SessionIntensity } from "@movement/tracker/types";

// These fixed, fictional records are independent of personal or account data.
const SAMPLE_PREFIX = "public-demo-sample-";
export const isSampleSession = (session: Session) => session.id.startsWith(SAMPLE_PREFIX);

export function createSampleSessions(): Session[] {
  const regions: Quadrant[] = ["upper_right", "upper_left", "center", "lower_right", "lower_left"];
  return [
    { hour: 9, kicks: 5, rotations: 2, intensity: 1 },
    { hour: 14, kicks: 8, rotations: 1, intensity: 2 },
    { hour: 20, kicks: 6, rotations: 3, intensity: 3 },
  ].map(({ hour, kicks, rotations, intensity }, index) => {
    const id = `${SAMPLE_PREFIX}${index + 1}`;
    const start = Date.UTC(2026, 10, 20, hour);
    const types: MovementType[] = [...Array<MovementType>(kicks).fill("kick"), ...Array<MovementType>(rotations).fill("rotation")];
    return {
      id, startedAt: new Date(start).toISOString(), completedAt: new Date(start + 8 * 60_000 + 33_000).toISOString(),
      intensity: intensity as SessionIntensity,
      notes: "Fictional session for trying the demo. Your own notes will appear here after you complete a session.",
      events: types.map((type, movement) => ({
        id: `${id}-movement-${movement + 1}`, sessionId: id, type,
        quadrant: regions[movement % regions.length], recordedAt: new Date(start + (movement + 1) * 30_000).toISOString(),
      })),
    };
  });
}
