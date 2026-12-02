import { Footprints, RotateCw } from "lucide-react";
import { type SessionCounts, QUADRANTS, QUADRANT_LABELS } from "@/lib/types";

export function MovementCounters({ counts }: { counts: SessionCounts }) {
  return <div className="movement-counters" aria-live="polite" aria-atomic="true">
    <div className="counter kicks"><span className="counter-icon"><Footprints size={21} strokeWidth={1.8} /></span><div><span className="counter-label">Kicks</span><strong data-testid="kick-count">{counts.kicks}</strong></div></div>
    <div className="counter rotations"><span className="counter-icon"><RotateCw size={21} strokeWidth={1.8} /></span><div><span className="counter-label">Rotations</span><strong data-testid="rotation-count">{counts.rotations}</strong></div></div>
  </div>;
}

export function QuadrantBreakdown({ counts }: { counts: SessionCounts }) {
  return <section className="breakdown" aria-labelledby="breakdown-title">
    <h2 id="breakdown-title">Around your belly</h2>
    <dl className="quadrant-breakdown">
      {QUADRANTS.map((quadrant) => <div key={quadrant}><dt>{QUADRANT_LABELS[quadrant]}</dt><dd><span className="kick-ink">{counts.quadrants[quadrant].kicks} {counts.quadrants[quadrant].kicks === 1 ? "kick" : "kicks"}</span><span aria-hidden="true" className="breakdown-separator">·</span><span className="rotation-ink">{counts.quadrants[quadrant].rotations} {counts.quadrants[quadrant].rotations === 1 ? "rotation" : "rotations"}</span></dd></div>)}
    </dl>
  </section>;
}
