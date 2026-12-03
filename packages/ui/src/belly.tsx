"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Footprints } from "lucide-react";
import { BabyRotation } from "./icons";
import { type MovementType, type Quadrant, type SessionCounts, QUADRANT_LABELS } from "@movement/tracker/types";

interface BellyProps {
  interactive?: boolean;
  counts?: SessionCounts;
  onMovement?: (type: MovementType, quadrant: Quadrant) => boolean;
  onFeedback?: (type: MovementType) => void;
  onInteractionStart?: () => void;
  startControl?: ReactNode;
  feedbackReset?: number;
  summary?: boolean;
}
const positions: Quadrant[] = ["upper_right", "upper_left", "lower_right", "lower_left", "center"];

export function Belly({ interactive = false, counts, onMovement, onFeedback, onInteractionStart, startControl, feedbackReset = 0, summary = false }: BellyProps) {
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
  useEffect(() => {
    cancel();
    if (clearFeedback.current) clearTimeout(clearFeedback.current);
    setFeedback(null);
  }, [feedbackReset]);

  function record(type: MovementType, quadrant: Quadrant) {
    if (!interactive) return;
    if (onMovement?.(type, quadrant) === false) return;
    setFeedback({ quadrant, type, key: Date.now() });
    if (clearFeedback.current) clearTimeout(clearFeedback.current);
    clearFeedback.current = setTimeout(() => setFeedback(null), 850);
    // Optional sensory feedback must never interrupt a recorded movement.
    try { onFeedback?.(type); } catch { /* Recording still succeeds if a browser blocks feedback. */ }
  }
  function begin(quadrant: Quadrant, x: number, y: number, pointer: number) {
    if (!interactive || gesture.current) return;
    try { onInteractionStart?.(); } catch { /* Feedback is optional. */ }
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

  return <div className={`belly-wrap ${summary ? "belly-summary" : startControl ? "belly-ready" : "belly-active"}`}>
    <div className="belly-illustration">
      <svg className="belly-outline" viewBox="0 0 360 450" fill="none" aria-hidden="true">
        <ellipse cx="180" cy="225" rx="164" ry="217" fill="var(--belly-fill, #FFE5D5)" />
        <path d="M91 158C57 166 43 215 51 269C57 309 78 336 100 323C124 309 132 272 125 234C118 199 118 151 91 158Z" fill="var(--belly-highlight, #FFF5EB)" opacity=".7" />
        <g className="belly-linework" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 184C24 123 48 77 83 56C102 44 124 32 135 21C141 15 148 20 143 27C137 36 111 48 78 67" />
          <path d="M79 66C112 39 166 32 194 46C171 41 132 42 107 56C139 45 178 46 209 53C222 56 217 66 204 66C170 60 136 60 109 68C139 62 172 65 199 70C212 73 206 81 193 81C166 76 141 77 119 83C142 79 163 80 187 84C200 87 195 94 182 96C139 97 110 105 84 117C64 122 54 146 45 180C32 230 32 294 50 346C65 390 98 416 139 427" />
          <path d="M206 29C200 22 215 22 228 27C276 43 309 91 326 146C343 198 343 259 336 304C333 326 330 338 316 340C298 343 266 335 242 338C231 339 233 347 245 352C255 357 267 355 275 358C286 362 276 368 262 373C233 383 206 383 181 380C166 379 153 375 144 377C133 379 141 389 153 393C174 399 202 401 224 398C238 396 245 401 231 404C210 408 181 404 157 400C141 397 131 393 127 398C123 405 139 413 151 417C173 425 198 425 220 421C233 419 237 423 222 427C200 433 173 429 154 424C143 421 140 427 152 431C194 446 247 427 280 405C320 378 342 337 351 302" />
        </g>
      </svg>
      <div className="belly-regions" role="group" aria-label="Belly regions, including the center, viewed from the front. Your right is on the left of the screen.">
        {positions.map((quadrant) => {
          const activeFeedback = feedback?.quadrant === quadrant;
          const regionCounts = counts?.quadrants[quadrant];
          const showCounts = !!regionCounts && !startControl;
          const countLabel = regionCounts ? `${regionCounts.kicks} ${regionCounts.kicks === 1 ? "kick" : "kicks"}, ${regionCounts.rotations} ${regionCounts.rotations === 1 ? "rotation" : "rotations"}` : "No movements yet";
          const content = <>
            {quadrant === "center" && !startControl && <svg className="center-navel" viewBox="0 0 24 18" fill="none" aria-hidden="true"><path d="M4 7C5 15 17 17 20 8C22 2 15 1 15 5C15 8 20 8 20 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>}
            {showCounts && (regionCounts.kicks > 0 || regionCounts.rotations > 0) ? <span className="quadrant-numbers" aria-hidden="true">
              {regionCounts.kicks > 0 && <span className="quadrant-icon-count kick-ink"><Footprints size={20} strokeWidth={1.7} /><span>{regionCounts.kicks}</span></span>}
              {regionCounts.rotations > 0 && <span className="quadrant-icon-count rotation-ink"><BabyRotation size={20} strokeWidth={1.7} /><span>{regionCounts.rotations}</span></span>}
            </span> : null}
            {activeFeedback && <span key={feedback.key} className={`movement-feedback ${feedback.type}`} aria-hidden="true">{feedback.type === "kick" ? <Footprints size={17} /> : <BabyRotation size={17} />}<span>+1</span></span>}
          </>;
          return interactive ? <button
            key={quadrant}
            className={`quadrant ${quadrant} ${holding === quadrant ? "is-holding" : ""} ${activeFeedback ? "is-highlighted" : ""}`}
            aria-label={`${QUADRANT_LABELS[quadrant]}: tap for a kick, hold for a rotation`}
            aria-description={countLabel}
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
              if (event.detail === 0 && Date.now() > ignoreClickUntil.current) {
                try { onInteractionStart?.(); } catch { /* Feedback is optional. */ }
                record("kick", quadrant);
              }
            }}
          >{content}</button> : <div className={`quadrant ${quadrant}`} key={quadrant} role={startControl ? undefined : "img"} aria-label={startControl ? undefined : `${QUADRANT_LABELS[quadrant]}: ${countLabel}.`} aria-hidden={startControl ? true : undefined}>{content}</div>;
        })}
      </div>
      {startControl && <div className="belly-start-overlay">{startControl}</div>}
    </div>
    <span className="sr-only" aria-live="polite">{feedback ? `${feedback.type === "kick" ? "Kick" : "Rotation"} recorded in ${QUADRANT_LABELS[feedback.quadrant].toLowerCase()}` : ""}</span>
  </div>;
}
