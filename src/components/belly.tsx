"use client";

import { useEffect, useRef, useState } from "react";
import { Heart } from "lucide-react";
import { type MovementType, type Quadrant, type SessionCounts, QUADRANT_LABELS } from "@/lib/types";

interface BellyProps {
  interactive?: boolean;
  counts?: SessionCounts;
  onMovement?: (type: MovementType, quadrant: Quadrant) => boolean;
  summary?: boolean;
}
const positions: Quadrant[] = ["upper_right", "upper_left", "lower_right", "lower_left"];

export function Belly({ interactive = false, counts, onMovement, summary = false }: BellyProps) {
  const [feedback, setFeedback] = useState<{ quadrant: Quadrant; type: MovementType; key: number } | null>(null);
  const [holding, setHolding] = useState<Quadrant | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearFeedback = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gesture = useRef<{ quadrant: Quadrant; x: number; y: number; pointer: number; held: boolean } | null>(null);
  const ignoreClickUntil = useRef(0);

  function cancel() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    gesture.current = null;
    setHolding(null);
  }
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (clearFeedback.current) clearTimeout(clearFeedback.current);
  }, []);
  useEffect(() => { if (!interactive) cancel(); }, [interactive]);

  function record(type: MovementType, quadrant: Quadrant) {
    if (!interactive) return;
    if (onMovement?.(type, quadrant) === false) return;
    setFeedback({ quadrant, type, key: Date.now() });
    if (clearFeedback.current) clearTimeout(clearFeedback.current);
    clearFeedback.current = setTimeout(() => setFeedback(null), 850);
    if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(12);
  }
  function begin(quadrant: Quadrant, x: number, y: number, pointer: number) {
    if (!interactive || gesture.current) return;
    gesture.current = { quadrant, x, y, pointer, held: false };
    setHolding(quadrant);
    timer.current = setTimeout(() => {
      if (!gesture.current) return;
      gesture.current.held = true;
      record("rotation", quadrant);
      setHolding(null);
    }, 550);
  }
  function finish(pointer: number) {
    if (!gesture.current || gesture.current.pointer !== pointer) return;
    const { quadrant, held } = gesture.current;
    cancel();
    if (!held) record("kick", quadrant);
    ignoreClickUntil.current = Date.now() + 100;
  }

  return <div className={`belly-wrap ${summary ? "belly-summary" : ""}`}>
    <div className="body-directions"><span>Your right</span><span>Your left</span></div>
    <div className="belly-illustration">
      <svg className="belly-outline" viewBox="0 0 340 298" fill="none" aria-hidden="true">
        <path d="M88 13C110 24 126 26 170 26C214 26 230 24 252 13" stroke="#E5B99F" strokeWidth="2" strokeLinecap="round" />
        <path d="M89 16C58 50 29 107 29 167C29 236 76 280 170 280C264 280 311 236 311 167C311 107 282 50 251 16" fill="#FBE5D7" stroke="#E6BBA4" strokeWidth="1.5" />
        <path d="M33 169C16 177 18 207 38 216M307 169C324 177 322 207 302 216" stroke="#E6BBA4" strokeWidth="2" strokeLinecap="round" />
        <path d="M60 247C93 263 127 270 170 270C213 270 247 263 280 247L270 285H70L60 247Z" fill="#FFFAF3" stroke="#E6BBA4" strokeWidth="1.5" />
        <path d="M91 266L94 282M115 272L117 285M225 272L223 285M249 266L246 282" stroke="#EACBB6" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <div className="belly-regions" role="group" aria-label="Belly quadrants, viewed from the front. Your right is on the left of the screen.">
        {positions.map((quadrant) => {
          const activeFeedback = feedback?.quadrant === quadrant;
          const content = <>
            <span className="quadrant-name">{QUADRANT_LABELS[quadrant]}</span>
            {summary && counts ? <span className="quadrant-numbers"><span className="kick-ink">{counts.quadrants[quadrant].kicks} <span>{counts.quadrants[quadrant].kicks === 1 ? "kick" : "kicks"}</span></span><span className="rotation-ink">{counts.quadrants[quadrant].rotations} <span>{counts.quadrants[quadrant].rotations === 1 ? "rotation" : "rotations"}</span></span></span> : <span className="quadrant-dot" aria-hidden="true" />}
            {activeFeedback && <span key={feedback.key} className={`movement-feedback ${feedback.type}`} aria-hidden="true">{feedback.type === "kick" ? "+1 kick" : "+1 rotation"}</span>}
          </>;
          return interactive ? <button
            key={quadrant}
            className={`quadrant ${quadrant} ${holding === quadrant ? "is-holding" : ""} ${activeFeedback ? "is-highlighted" : ""}`}
            aria-label={`${QUADRANT_LABELS[quadrant]}: tap for a kick, hold for a rotation`}
            onPointerDown={(event) => {
              if (event.button !== 0 || !event.isPrimary || gesture.current) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              begin(quadrant, event.clientX, event.clientY, event.pointerId);
            }}
            onPointerMove={(event) => {
              const current = gesture.current;
              if (current?.pointer === event.pointerId && Math.hypot(event.clientX - current.x, event.clientY - current.y) > 14) cancel();
            }}
            onPointerUp={(event) => finish(event.pointerId)}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onContextMenu={(event) => event.preventDefault()}
            onKeyDown={(event) => {
              if (event.key !== " " && event.key !== "Enter") return;
              event.preventDefault();
              if (!event.repeat) begin(quadrant, 0, 0, -1);
            }}
            onKeyUp={(event) => {
              if (event.key !== " " && event.key !== "Enter") return;
              event.preventDefault(); finish(-1);
            }}
            onBlur={() => { if (gesture.current?.pointer === -1) cancel(); }}
            onClick={(event) => {
              if (event.detail === 0 && Date.now() > ignoreClickUntil.current) record("kick", quadrant);
            }}
          >{content}</button> : <div className={`quadrant ${quadrant}`} key={quadrant}>{content}</div>;
        })}
        <span className="belly-heart" aria-hidden="true"><Heart size={17} strokeWidth={1.7} /></span>
      </div>
    </div>
    <p className="body-caption">Front view · left and right follow your body</p>
    <span className="sr-only" aria-live="polite">{feedback ? `${feedback.type === "kick" ? "Kick" : "Rotation"} recorded in ${QUADRANT_LABELS[feedback.quadrant].toLowerCase()}` : ""}</span>
  </div>;
}
