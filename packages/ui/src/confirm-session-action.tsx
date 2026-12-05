"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";

export function ConfirmSessionAction({ title, children, confirmLabel, cancelLabel = "Keep session", onConfirm, onCancel }: {
  title: string; children: ReactNode; confirmLabel: string;
  onConfirm: () => Promise<void>; onCancel: () => void; cancelLabel?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const dialog = dialogRef.current!;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    dialog.showModal();
    cancelRef.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close(); document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={dialogRef} className="intensity-dialog confirm-dialog" aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
    <h2>{title}</h2>
    <div className="confirm-description">{children}</div>
    {error && <p className="intensity-error" role="alert">{error}</p>}
    <button className="primary-button danger-button" disabled={busy} onClick={async () => {
      setBusy(true); setError(null);
      try { await onConfirm(); }
      catch (cause) { setError(cause instanceof Error ? cause.message : "We couldn’t confirm this action. Please retry."); setBusy(false); }
    }}>{busy && <LoaderCircle size={17} className="spin" />}{busy ? "Please wait…" : confirmLabel}</button>
    <button ref={cancelRef} className="keep-tracking" disabled={busy} onClick={onCancel}>{cancelLabel}</button>
  </dialog>;
}
