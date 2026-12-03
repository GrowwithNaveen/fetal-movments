import type { SessionCounts } from "@movement/tracker/types";

export function MovementCounters({ counts }: { counts: SessionCounts }) {
  return <div className="movement-counters" aria-live="polite" aria-atomic="true">
    <div className="counter kicks"><strong data-testid="kick-count">{counts.kicks}</strong><span className="counter-label">{counts.kicks === 1 ? "kick" : "kicks"}</span></div>
    <div className="counter rotations"><strong data-testid="rotation-count">{counts.rotations}</strong><span className="counter-label">{counts.rotations === 1 ? "rotation" : "rotations"}</span></div>
  </div>;
}
