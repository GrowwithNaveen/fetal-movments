"use client";

import { type ReactNode, useEffect, useState } from "react";
import { ArrowLeft, BarChart3, Check, Clock3, CloudOff, Download, Footprints, Heart, LoaderCircle, Play, RefreshCw, Undo2, Volume2, VolumeX } from "lucide-react";
import { Belly } from "./belly";
import { BabyRotation } from "./icons";
import { SessionIntensityBadge, SessionIntensityPrompt } from "./session-intensity";
import { MovementCounters } from "./movement-counts";
import { ConfirmSessionAction } from "./confirm-session-action";
import { History } from "./history";
import { formatSessionDuration, formatTime } from "./session-time";
import { useTracker } from "@movement/tracker/use-tracker";
import { useMovementFeedback } from "@movement/tracker/use-movement-feedback";
import { type MovementType, type Session, countMovements } from "@movement/tracker/types";

import type { TrackerOptions } from "@movement/tracker/store";

interface TrackerCopy {
  greeting: string;
  /** Optional app-specific onboarding copy; existing personal/account defaults stay the same. */
  readyHeading?: string;
  activeHeading?: string;
  readyMessage?: string;
  activeMessage?: string;
  summaryIntro: string;
  savedMessage: string;
  setupTitle: string;
  setupActive: string;
  setupReady: string;
}

type View = "tracking" | "history" | "summary";

export function TrackerApp({ copy, banner, sessionLabel, ...options }: TrackerOptions & { copy: TrackerCopy; banner?: ReactNode; sessionLabel?: (session: Session) => string | undefined }) {
  const tracker = useTracker(options);
  const feedback = useMovementFeedback();
  const [view, setView] = useState<View>("tracking");
  const [summary, setSummary] = useState<Session | null>(null);
  const [summaryFromHistory, setSummaryFromHistory] = useState(false);
  const [intensityPrompt, setIntensityPrompt] = useState(false);
  const [cancelPrompt, setCancelPrompt] = useState(false);
  const [undoNotice, setUndoNotice] = useState("");
  const [feedbackReset, setFeedbackReset] = useState(0);

  useEffect(() => {
    if (tracker.completedSession) {
      setSummary(tracker.completedSession);
      setSummaryFromHistory(false);
      setView("summary");
      setIntensityPrompt(false);
    }
  }, [tracker.completedSession]);

  const counts = countMovements(tracker.session?.events || []);
  const active = !!tracker.session;
  const blocked = !tracker.hydrated || tracker.readOnly || !!tracker.storageError;
  const lastMovement = tracker.lastMovement;
  const summaryDuration = summary ? formatSessionDuration(summary) : null;

  function undoLast() {
    if (!lastMovement || !tracker.undoLastMovement()) return;
    setUndoNotice(`${lastMovement.type === "kick" ? "Kick" : "Rotation"} removed`);
    setFeedbackReset((value) => value + 1);
  }

  function downloadRecovery() {
    const copy = tracker.getRecoveryCopy();
    if (!copy) return;
    const url = URL.createObjectURL(new Blob([copy], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "movement-tracker-recovery.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function startNewSession() {
    feedback.prepareFeedback();
    await tracker.startSession();
    tracker.acknowledgeCompleted();
    setView("tracking");
    setSummary(null);
    setIntensityPrompt(false);
    setUndoNotice("");
  }

  function back() {
    setView(summaryFromHistory && view === "summary" ? "history" : "tracking");
  }

  return <div className={`app-shell ${active && view === "tracking" ? "is-tracking" : ""}`}>
    <a className="skip-link" href="#main-content">Skip to tracker</a>
    {banner}
    <header className="app-header">
      {view === "tracking" ? <div className="header-welcome"><h1 id="tracking-heading">{active ? copy.activeHeading ?? copy.greeting : copy.readyHeading ?? copy.greeting}</h1><p>{active ? copy.activeMessage ?? "Where did you feel it?" : copy.readyMessage ?? "Let’s track your little one."}</p></div> : <button className="back-button" onClick={back}><ArrowLeft size={19} />{summaryFromHistory && view === "summary" ? "History" : "Back"}</button>}
      <div className="header-actions">
        <button className="icon-button" aria-label={feedback.soundEnabled ? "Mute movement sounds" : "Enable movement sounds"} aria-pressed={feedback.soundEnabled} onClick={feedback.toggleSound}>
          {feedback.soundEnabled ? <Volume2 size={20} strokeWidth={1.6} /> : <VolumeX size={20} strokeWidth={1.6} />}
        </button>
        <button className={`icon-button ${view === "history" ? "is-current" : ""}`} aria-label="View movement history" onClick={() => { setSummaryFromHistory(false); setView("history"); }}><BarChart3 size={21} strokeWidth={1.6} /></button>
      </div>
    </header>
    <main id="main-content">
      {view === "tracking" && <section className="tracking-content view-enter" aria-labelledby="tracking-heading">
        <div className="welcome">
          <div className="gesture-guide"><span><Footprints size={18} strokeWidth={1.7} />Tap for a kick</span><span className="guide-divider" aria-hidden="true" /><span><BabyRotation size={21} strokeWidth={1.65} />Hold for a rotation</span></div>
        </div>
        <p className="sr-only">Tap a belly area, including the center, to record a kick. Press and hold to record a rotation. Your right is on the left of the screen. With a keyboard, press Enter or Space for a kick, or hold either key for a rotation.</p>
        <Belly
          interactive={active && !tracker.completing && !blocked && !intensityPrompt && !cancelPrompt}
          counts={active ? counts : undefined}
          onMovement={(type, quadrant) => {
            const recorded = tracker.recordMovement(type, quadrant);
            if (recorded) setUndoNotice("");
            return recorded;
          }}
          onInteractionStart={feedback.prepareFeedback}
          onFeedback={feedback.playFeedback}
          feedbackReset={feedbackReset}
          startControl={!active ? <button className="primary-button start-session" disabled={blocked} aria-busy={!tracker.hydrated} onClick={startNewSession}>{!tracker.hydrated ? <LoaderCircle className="spin" size={18} /> : <Play size={18} fill="currentColor" strokeWidth={1.5} />}Start session</button> : undefined}
        />
        {active && <MovementCounters counts={counts} />}
        {tracker.hydrated && <>
          {tracker.readOnly && <div className="notice" role="status">Your tracker is open in another tab. Use that tab to keep recording.</div>}
          {tracker.storageError && <div className="notice error-notice" role="alert">{tracker.storageError}</div>}
          {tracker.error && tracker.completing && <div className="save-error" role="alert">
            <p>{tracker.error}</p>
            <div className="recovery-actions">
              <button className="retry-button" onClick={tracker.retrySync} disabled={tracker.syncing} aria-label="Retry saving session"><RefreshCw size={15} />Retry upload</button>
              <button className="retry-button" onClick={downloadRecovery}><Download size={15} />Download recovery copy</button>
            </div>
          </div>}
          {tracker.configured === false && <div className="setup-notice"><CloudOff size={17} /><p><strong>{copy.setupTitle}</strong>{active ? copy.setupActive : copy.setupReady}</p></div>}
          {active && <>
            <div className="last-movement">
              {lastMovement ? <><MovementMark type={lastMovement.type} /><span>Last movement: {lastMovement.type}</span></> : <span>No movements yet</span>}
            </div>
            <div className="tracking-actions">
              <button className="undo-button" disabled={!lastMovement || tracker.completing || blocked || intensityPrompt} onClick={undoLast}><Undo2 size={19} strokeWidth={1.7} />Undo last</button>
              <button className="primary-button finish-session" disabled={(tracker.completing && !tracker.needsIntensity) || blocked} onClick={() => setIntensityPrompt(true)}>
                {tracker.needsIntensity ? "Choose intensity" : tracker.completing ? tracker.syncing ? <><LoaderCircle className="spin" size={18} />Saving your session…</> : <><CloudOff size={18} />Waiting to save session</> : "Complete session"}
              </button>
            </div>
            <button className="cancel-session" disabled={blocked || tracker.completing || tracker.syncing || intensityPrompt} onClick={() => setCancelPrompt(true)}>Cancel session</button>
            <div className={`sync-status ${tracker.completing ? "pending" : ""}`} role="status">
              {tracker.completing ? tracker.syncing ? <LoaderCircle size={15} className="spin" /> : <CloudOff size={15} /> : <Check size={15} />}
              <span>{undoNotice && <>{undoNotice} · </>}{tracker.completing ? tracker.syncing ? "Uploading session…" : "Completed · waiting to upload" : tracker.storageError ? "Recording paused · check device storage" : "Saved on this device"}</span>
            </div>
          </>}
        </>}
      </section>}
      {view === "history" && <History store={options.store} sessionLabel={sessionLabel} onSelect={(session) => { setSummary(session); setSummaryFromHistory(true); setView("summary"); }} />}
      {view === "summary" && summary && <section className="summary-content view-enter" aria-labelledby="summary-heading">
        <div className="view-heading summary-heading">
          {sessionLabel?.(summary) && <span className="session-source-label">{sessionLabel(summary)}</span>}
          <span className="summary-heart"><Heart size={25} strokeWidth={1.6} /></span>
          <h1 id="summary-heading">Lovely, little moments.</h1>
          <p>{copy.summaryIntro}</p>
          <div className="summary-date">{new Date(summary.startedAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}<span>{formatTime(summary.startedAt)}{summary.completedAt && <> – {formatTime(summary.completedAt)}</>}</span></div>
          {summaryDuration && <div className="session-duration summary-duration" aria-label={`Session duration: ${summaryDuration}`}><Clock3 size={13} aria-hidden="true" />{summaryDuration}</div>}
        </div>
        <Belly summary counts={countMovements(summary.events)} />
        <MovementCounters counts={countMovements(summary.events)} />
        {summary.intensity != null && <SessionIntensityBadge intensity={summary.intensity} />}
        {summary.notes && <section className="summary-notes" aria-label="Session notes"><h2>Notes</h2><p>{summary.notes}</p></section>}
        <div className="summary-saved"><Check size={15} />{sessionLabel?.(summary) ? "Fictional demo session" : copy.savedMessage}</div>
        <button className="primary-button" disabled={blocked} onClick={tracker.session ? () => setView("tracking") : startNewSession}>{tracker.session ? "Return to Current Session" : "Start new session"}<Heart size={18} /></button>
      </section>}
      {intensityPrompt && active && (!tracker.completing || tracker.needsIntensity) && <SessionIntensityPrompt initialNotes={tracker.session?.notes} onNotesChange={tracker.updateNotes} onCancel={() => setIntensityPrompt(false)} onSave={(intensity, notes) => { setIntensityPrompt(false); void tracker.completeSession(intensity, notes); }} disabled={blocked} error={tracker.storageError} />}
      {cancelPrompt && active && <ConfirmSessionAction title="Cancel this session?" confirmLabel="Cancel session" onCancel={() => setCancelPrompt(false)} onConfirm={async () => {
        if (!await tracker.cancelSession()) throw new Error("We couldn’t cancel the session. Your local copy is still here; please retry.");
        setCancelPrompt(false); setUndoNotice(""); setFeedbackReset(value => value + 1);
      }}><p>This session has {counts.kicks} {counts.kicks === 1 ? "kick" : "kicks"} and {counts.rotations} {counts.rotations === 1 ? "rotation" : "rotations"}. Its movements and notes will be discarded.</p></ConfirmSessionAction>}
    </main>
  </div>;
}

function MovementMark({ type }: { type: MovementType }) {
  return type === "kick" ? <Footprints className="kick-ink" size={18} strokeWidth={1.7} /> : <BabyRotation className="rotation-ink" size={21} strokeWidth={1.65} />;
}
