"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, BarChart3, Check, Cloud, CloudOff, Footprints, Heart, LoaderCircle, RotateCw, RefreshCw, Sun } from "lucide-react";
import { Belly } from "@/components/belly";
import { MovementCounters, QuadrantBreakdown } from "@/components/movement-counts";
import { History } from "@/components/history";
import { useTracker } from "@/hooks/use-tracker";
import { type Session, countMovements } from "@/lib/types";

type View = "tracking" | "history" | "summary";
export function TrackerApp() {
  const tracker = useTracker();
  const [view, setView] = useState<View>("tracking");
  const [summary, setSummary] = useState<Session | null>(null);
  const [summaryFromHistory, setSummaryFromHistory] = useState(false);
  const [today, setToday] = useState("");
  useEffect(() => setToday(new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })), []);
  useEffect(() => {
    if (tracker.completedSession) {
      setSummary(tracker.completedSession); setSummaryFromHistory(false); setView("summary");
    }
  }, [tracker.completedSession]);
  const counts = countMovements(tracker.session?.events || []);
  const active = !!tracker.session;
  async function startNewSession() {
    await tracker.startSession();
    tracker.acknowledgeCompleted();
    setView("tracking"); setSummary(null);
  }
  function back() { setView(summaryFromHistory && view === "summary" ? "history" : "tracking"); }

  return <div className={`app-shell ${active && view === "tracking" ? "is-tracking" : ""}`}>
    <a className="skip-link" href="#main-content">Skip to tracker</a>
    <header className="app-header">
      {view === "tracking" ? <div className="brand"><span className="brand-mark"><Heart size={22} strokeWidth={1.7} /></span><span>baby movement<span className="brand-second">tracker</span></span></div> : <button className="back-button" onClick={back}><ArrowLeft size={19} />{summaryFromHistory && view === "summary" ? "History" : "Back"}</button>}
      <button className={`icon-button ${view === "history" ? "is-current" : ""}`} aria-label="View movement history" onClick={() => { setSummaryFromHistory(false); setView("history"); }}><BarChart3 size={21} strokeWidth={1.7} /></button>
    </header>
    <main id="main-content">
      {view === "tracking" && <div className="view-enter">
        <div className="welcome">
          <span className="eyebrow">{today || "A little moment together"}</span>
          <h1>Hello, Sowmya! {!active && <Sun className="hello-sun" size={31} strokeWidth={1.5} />}</h1>
          <p>{active ? "Tap the spot where you feel your little one." : <>Let’s keep track of your little one’s movements,<br className="desktop-break" /> one moment at a time.</>}</p>
        </div>
        {active && <MovementCounters counts={counts} />}
        <Belly interactive={active && !tracker.completing && !tracker.readOnly && !tracker.storageError} onMovement={tracker.recordMovement} />
        <div className="gesture-guide"><span><Footprints size={17} />Tap for a kick</span><span className="guide-divider" /><span><RotateCw size={17} />Hold for a rotation</span></div>
        <p className="sr-only">Tap to record a kick · Press and hold to record a rotation. With a keyboard, press Enter or Space for a kick, or hold either key for a rotation.</p>
        {active && <QuadrantBreakdown counts={counts} />}
        {!tracker.hydrated ? <div className="loading-session" role="status"><LoaderCircle size={17} className="spin" />Opening your tracker…</div> : <>
          {tracker.readOnly && <div className="notice" role="status">Your tracker is open in another tab. Use that tab to keep recording.</div>}
          {tracker.storageError && <div className="notice error-notice" role="alert">{tracker.storageError}</div>}
          {active && <div className={`sync-status ${tracker.hasPending || tracker.error ? "pending" : ""}`} role="status">
            {tracker.syncing ? <LoaderCircle size={15} className="spin" /> : tracker.hasPending || tracker.error ? <CloudOff size={15} /> : <Cloud size={15} />}
            <span>{tracker.syncing ? "Saving your moments…" : tracker.pendingCount > 0 ? `${tracker.pendingCount} ${tracker.pendingCount === 1 ? "movement" : "movements"} waiting to save` : tracker.hasPending || tracker.error ? "Session waiting to save" : "All moments saved to Google Sheets"}</span>
            {tracker.error && tracker.configured !== false && <button onClick={tracker.retrySync} aria-label="Retry saving movements"><RefreshCw size={15} />Retry</button>}
          </div>}
          {tracker.error && tracker.configured !== false && <p className="save-error" role="alert">{tracker.error}</p>}
          {tracker.configured === false && <div className="setup-notice"><CloudOff size={17} /><p><strong>Google Sheets isn’t connected yet.</strong>{active ? " Your movements stay on this browser, waiting to sync. Connect your sheet to save and finish this session." : " You can try the tracker. Movements will wait in this browser until your sheet is connected."}</p></div>}
          <button className="primary-button" disabled={tracker.completing || tracker.readOnly || !!tracker.storageError} onClick={active ? tracker.completeSession : startNewSession}>
            {tracker.completing ? tracker.syncing ? <><LoaderCircle className="spin" size={19} />Saving your session…</> : <><CloudOff size={19} />Waiting to save session</> : active ? <><Check size={20} />Done for now</> : <>Start Tracking<Heart size={19} strokeWidth={1.8} /></>}
          </button>
          {!active && <p className="start-hint">Just you, your little one, and a moment together.</p>}
        </>}
      </div>}
      {view === "history" && <History onSelect={(session) => { setSummary(session); setSummaryFromHistory(true); setView("summary"); }} />}
      {view === "summary" && summary && <div className="view-enter">
        <div className="view-heading summary-heading"><span className="summary-heart"><Heart size={25} strokeWidth={1.6} /></span><h1>Lovely, little moments.</h1><p>Here’s your tracking summary, Sowmya.</p><div className="summary-date">{new Date(summary.startedAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}<span>{new Date(summary.startedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}{summary.completedAt && <> – {new Date(summary.completedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</>}</span></div></div>
        <MovementCounters counts={countMovements(summary.events)} />
        <Belly summary counts={countMovements(summary.events)} />
        <QuadrantBreakdown counts={countMovements(summary.events)} />
        <div className="summary-saved"><Check size={15} />Session saved to Google Sheets</div>
        <button className="primary-button" disabled={tracker.readOnly || !!tracker.storageError} onClick={tracker.session ? () => setView("tracking") : startNewSession}>{tracker.session ? "Return to Current Session" : "Start New Session"}<Heart size={18} /></button>
      </div>}
    </main>
    <footer className="safety-note"><Heart size={14} strokeWidth={1.6} /><p>This tracker is for personal record-keeping and does not replace guidance from your maternity care team. Contact your maternity care team promptly if you notice reduced or changed movements. Do not wait for the app to assess them.</p></footer>
  </div>;
}
