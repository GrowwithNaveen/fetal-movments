"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { IntensityIcon } from "./icons";
import { MAX_SESSION_NOTES, type SessionIntensity } from "@movement/tracker/types";

export const INTENSITY_LABELS: Record<SessionIntensity, string> = {
  1: "Gentle", 2: "Moderate", 3: "Strong"
};
const levels = [1, 2, 3] as const;

export function SessionIntensityBadge({ intensity, compact = false }: { intensity: SessionIntensity; compact?: boolean }) {
  if (compact) return <span className="history-intensity"><IntensityIcon level={intensity} size={19} />Intensity {intensity}/3</span>;
  return <div className="session-intensity"><span>Session intensity</span><strong><IntensityIcon level={intensity} size={28} />{intensity} — {INTENSITY_LABELS[intensity]}</strong></div>;
}

export function SessionIntensityPrompt({ onSave, onCancel, onNotesChange, initialNotes = "", disabled = false, error }: {
  onSave: (intensity: SessionIntensity, notes: string) => void;
  onCancel: () => void;
  onNotesChange: (notes: string) => void;
  initialNotes?: string;
  disabled?: boolean;
  error?: string | null;
}) {
  const [selected, setSelected] = useState<SessionIntensity | null>(null);
  const [notes, setNotes] = useState(initialNotes);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    headingRef.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected && !previousFocus.hasAttribute("disabled")) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  return <dialog ref={dialogRef} className="intensity-dialog" aria-labelledby="intensity-heading" aria-describedby="intensity-description" onCancel={(event) => { event.preventDefault(); onCancel(); }} onKeyDown={(event) => {
    if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
    const dialog = event.currentTarget;
    const radios = [...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]:not(:disabled)')];
    const entryRadio = radios.find((radio) => radio.checked) ?? radios[0];
    const controls = [...dialog.querySelectorAll<HTMLElement>('input:not(:disabled), textarea:not(:disabled), button:not(:disabled)')].filter((control) => !(control instanceof HTMLInputElement && control.type === "radio") || control === entryRadio);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && (document.activeElement === first || document.activeElement === headingRef.current)) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault(); first.focus();
    }
  }}>
    <form onSubmit={(event) => { event.preventDefault(); if (selected && !disabled) onSave(selected, notes); }}>
      <h2 ref={headingRef} id="intensity-heading" tabIndex={-1}>How strong did the movements feel?</h2>
      <p id="intensity-description">Choose one for this session.</p>
      <fieldset className="intensity-options">
        <legend className="sr-only">Session movement intensity</legend>
        {levels.map((level) => <label key={level} className={`intensity-option intensity-${level}`}>
          <input type="radio" name="session-intensity" value={level} checked={selected === level} onChange={() => setSelected(level)} aria-label={`${level} — ${INTENSITY_LABELS[level]}`} disabled={disabled} required />
          <span className="intensity-option-visual">
            <span className="intensity-check" aria-hidden="true">{selected === level && <Check size={14} />}</span>
            <IntensityIcon level={level} size={42} />
            <strong>{level}</strong>
            <span>{INTENSITY_LABELS[level]}</span>
          </span>
        </label>)}
      </fieldset>
      <label className="session-notes-label" htmlFor="session-notes">Notes <span>(optional)</span></label>
      <textarea id="session-notes" className="session-notes-input" rows={3} maxLength={MAX_SESSION_NOTES} placeholder="Anything you’d like to remember?" value={notes} disabled={disabled} onChange={event => { setNotes(event.target.value); onNotesChange(event.target.value); }} aria-describedby="notes-limit" />
      <p id="notes-limit" className="notes-limit">{notes.length.toLocaleString()} / 2,000 characters</p>
      {error && <p className="intensity-error" role="alert">{error}</p>}
      <button type="submit" className="primary-button" disabled={!selected || disabled}>Save session</button>
      <button type="button" className="keep-tracking" onClick={onCancel}>Back to tracking</button>
    </form>
  </dialog>;
}
