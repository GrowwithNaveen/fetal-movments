"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, BarChart3, Check, CloudOff, Footprints, Heart, LoaderCircle, Play, RefreshCw, Undo2, Volume2, VolumeX } from "lucide-react";
import { Belly } from "@/components/belly";
import { BabyRotation } from "@/components/icons";
import { SessionIntensityBadge, SessionIntensityPrompt } from "@/components/session-intensity";
import { MovementCounters } from "@/components/movement-counts";
import { History } from "@/components/history";
import { useTracker } from "@/hooks/use-tracker";
import { useMovementFeedback } from "@/hooks/use-movement-feedback";
import { type MovementType, type Session, countMovements } from "@/lib/types";

type View = "tracking" | "history" | "summary";

export function TrackerApp() {
  const tracker = useTracker();
  const feedback = useMovementFeedback();
  const [view, setView] = useState<View>("tracking");
  const [summary, setSummary] = useState<Session | null>(null);
  const [summaryFromHistory, setSummaryFromHistory] = useState(false);
  const [intensityPrompt, setIntensityPrompt] = useState(false);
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

  function undoLast() {
    if (!lastMovement || !tracker.undoLastMovement()) return;
    setUndoNotice(`${lastMovement.type === "kick" ? "Kick" : "Rotation"} removed`);
    setFeedbackReset((value) => value + 1);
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
    <header className="app-header">
      {view === "tracking" ? <div className="header-welcome"><h1 id="tracking-heading">Hi, Sowmya!</h1><p>{active ? "Where did you feel it?" : "Let’s track your little one."}</p></div> : <button className="back-button" onClick={back}><ArrowLeft size={19} />{summaryFromHistory && view === "summary" ? "History" : "Back"}</button>}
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
        <p className="sr-only">Tap the belly to record a kick. Press and hold to record a rotation. Your right is on the left of the screen. With a keyboard, press Enter or Space for a kick, or hold either key for a rotation.</p>
        <Belly
          interactive={active && !tracker.completing && !blocked && !intensityPrompt}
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
          {tracker.error && tracker.configured !== false && <div className="save-error" role="alert"><p>{tracker.error}</p><button className="retry-button" onClick={tracker.retrySync} aria-label="Retry saving movements"><RefreshCw size={15} />Retry saving</button></div>}
          {tracker.configured === false && <div className="setup-notice"><CloudOff size={17} /><p><strong>Google Sheets isn’t connected yet.</strong>{active ? " Your movements stay on this browser, waiting to sync. Connect your sheet to save and finish this session." : " You can try the tracker. Movements will wait in this browser until your sheet is connected."}</p></div>}
          {active && <>
            <div className="last-movement">
              {lastMovement ? <><MovementMark type={lastMovement.type} /><span>Last movement: {lastMovement.type}</span></> : <span>No movements yet</span>}
            </div>
            <div className="tracking-actions">
              <button className="undo-button" disabled={!lastMovement || tracker.completing || blocked || intensityPrompt} onClick={undoLast}><Undo2 size={19} strokeWidth={1.7} />Undo last</button>
              <button className="secondary-button finish-session" disabled={tracker.completing || blocked} onClick={() => setIntensityPrompt(true)}>
                {tracker.completing ? tracker.syncing ? <><LoaderCircle className="spin" size={18} />Saving your session…</> : <><CloudOff size={18} />Waiting to save session</> : "Done for now"}
              </button>
            </div>
            <div className={`sync-status ${tracker.hasPending || tracker.error ? "pending" : ""}`} role="status">
              {tracker.syncing ? <LoaderCircle size={15} className="spin" /> : tracker.hasPending || tracker.error ? <CloudOff size={15} /> : <Check size={15} />}
              <span>{undoNotice && <>{undoNotice} · </>}{tracker.syncing ? "Saving…" : tracker.pendingUndoCount > 0 ? `${tracker.pendingUndoCount} ${tracker.pendingUndoCount === 1 ? "undo" : "undos"} waiting to save` : tracker.pendingCount > 0 ? `${tracker.pendingCount} ${tracker.pendingCount === 1 ? "movement" : "movements"} waiting to save` : tracker.hasPending || tracker.error ? "Session waiting to save" : "Saved"}</span>
            </div>
          </>}
        </>}
      </section>}
      {view === "history" && <History onSelect={(session) => { setSummary(session); setSummaryFromHistory(true); setView("summary"); }} />}
      {view === "summary" && summary && <section className="summary-content view-enter" aria-labelledby="summary-heading">
        <div className="view-heading summary-heading">
          <span className="summary-heart"><Heart size={25} strokeWidth={1.6} /></span>
          <h1 id="summary-heading">Lovely, little moments.</h1>
          <p>Here’s your tracking summary, Sowmya.</p>
          <div className="summary-date">{new Date(summary.startedAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}<span>{new Date(summary.startedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}{summary.completedAt && <> – {new Date(summary.completedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</>}</span></div>
        </div>
        <Belly summary counts={countMovements(summary.events)} />
        <MovementCounters counts={countMovements(summary.events)} />
        {summary.intensity != null && <SessionIntensityBadge intensity={summary.intensity} />}
        <div className="summary-saved"><Check size={15} />Session saved to Google Sheets</div>
        <button className="primary-button" disabled={blocked} onClick={tracker.session ? () => setView("tracking") : startNewSession}>{tracker.session ? "Return to Current Session" : "Start new session"}<Heart size={18} /></button>
      </section>}
      {intensityPrompt && active && !tracker.completing && <SessionIntensityPrompt onCancel={() => setIntensityPrompt(false)} onSave={(intensity) => { void tracker.completeSession(intensity); }} disabled={blocked} error={tracker.storageError} />}
    </main>
  </div>;
}

function MovementMark({ type }: { type: MovementType }) {
  return type === "kick" ? <Footprints className="kick-ink" size={18} strokeWidth={1.7} /> : <BabyRotation className="rotation-ink" size={21} strokeWidth={1.65} />;
}
