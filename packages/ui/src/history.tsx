"use client";

import { useEffect, useState } from "react";
import { BarChart3, ChevronRight, Clock3, RefreshCw, Trash2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { type Session, countMovements } from "@movement/tracker/types";
import { ConfirmSessionAction } from "./confirm-session-action";
import { SessionIntensityBadge } from "./session-intensity";
import { formatSessionDuration, formatTime } from "./session-time";

import type { TrackerStore } from "@movement/tracker/store";

export function History({ store, onSelect, sessionLabel }: { store: TrackerStore; onSelect: (session: Session) => void; sessionLabel?: (session: Session) => string | undefined }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Session | null>(null);
  const [deleteNotice, setDeleteNotice] = useState("");
  const deletingCounts = deleting ? countMovements(deleting.events) : null;
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null);
    store.listSessions(controller.signal)
      .then((sessions) => {
        setSessions(sessions.filter((session) => session.completedAt).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)));
      })
      .catch((error: Error) => { if (error.name !== "AbortError") setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt, store]);
  const chartData = sessions.map((session) => ({
    id: session.id, label: new Date(session.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    time: formatTime(session.startedAt),
    fullDate: `${new Date(session.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} · ${formatTime(session.startedAt)}`,
    ...countMovements(session.events)
  }));
  return <section className="history-content view-enter" aria-labelledby="history-heading">
    {deleteNotice && <p className="history-delete-notice" role="status">{deleteNotice}</p>}
    <div className="view-heading"><span className="eyebrow">Your little collection</span><h1 id="history-heading">Movement history</h1><p>Little moments, kept together.</p></div>
    {loading ? <div className="empty-state" role="status"><span className="empty-icon"><RefreshCw className="spin" size={26} /></span><p>Finding your moments…</p></div>
      : error ? <div className="empty-state"><span className="empty-icon"><BarChart3 size={28} /></span><h2>History needs a moment</h2><p role="alert">{error}</p><button className="secondary-button" onClick={() => setAttempt((n) => n + 1)}><RefreshCw size={16} />Try again</button></div>
      : sessions.length === 0 ? <div className="empty-state"><span className="empty-icon"><BarChart3 size={30} strokeWidth={1.6} /></span><h2>Your story starts here</h2><p>Your tracking history will appear here as you record your baby’s movements.</p></div>
      : <>
        <section className="history-chart" aria-label="Kicks and rotations across your sessions">
          <div className="chart-legend"><span><i className="kick-swatch" />Kicks</span><span><i className="rotation-swatch" />Rotations</span></div>
          <div className="chart-scroll"><div style={{ height: 245, minWidth: Math.max(300, chartData.length * 72) }}>
            <ResponsiveContainer width="100%" height="100%"><BarChart data={chartData} margin={{ top: 12, right: 10, left: -20, bottom: 16 }} barGap={4}>
              <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="#E8E6E0" />
              <XAxis dataKey="id" axisLine={false} tickLine={false} interval={0} height={42} tick={({ x, y, payload }) => {
                const item = chartData.find((entry) => entry.id === payload.value);
                return <text x={x} y={Number(y) + 13} textAnchor="middle" fill="#716B66" fontSize={11}><tspan x={x}>{item?.label}</tspan><tspan x={x} dy={15}>{item?.time}</tspan></text>;
              }} />
              <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "#716B66", fontSize: 12 }} width={40} />
              <Tooltip cursor={{ fill: "#FAF5ED" }} labelFormatter={(_label, payload) => payload?.[0]?.payload.fullDate || ""} contentStyle={{ borderRadius: 14, border: "1px solid #EAE1D6", fontSize: 13 }} />
              <Bar dataKey="kicks" name="Kicks" fill="#DE9E8B" radius={[5, 5, 0, 0]} maxBarSize={24} />
              <Bar dataKey="rotations" name="Rotations" fill="#9AB9C9" radius={[5, 5, 0, 0]} maxBarSize={24} />
            </BarChart></ResponsiveContainer>
          </div></div>
        </section>
        <section className="session-list" aria-labelledby="past-title"><div className="list-heading"><h2 id="past-title">Past sessions</h2><span>{sessions.length} {sessions.length === 1 ? "session" : "sessions"}</span></div>
          {sessions.map((session) => {
            const counts = countMovements(session.events);
            const duration = formatSessionDuration(session);
            return <div className="session-list-item" key={session.id}><button className="session-row" onClick={() => onSelect(session)}>
              <span>{sessionLabel?.(session) && <span className="session-source-label">{sessionLabel(session)}</span>}<strong>{new Date(session.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</strong><span className="session-time">{formatTime(session.startedAt)}</span>{duration && <span className="session-duration" aria-label={`Session duration: ${duration}`}><Clock3 size={13} aria-hidden="true" />{duration}</span>}</span>
              <span className="session-row-counts"><span className="kick-ink">{counts.kicks} {counts.kicks === 1 ? "kick" : "kicks"}</span><span className="rotation-ink">{counts.rotations} {counts.rotations === 1 ? "rotation" : "rotations"}</span>{session.intensity != null && <SessionIntensityBadge intensity={session.intensity} compact />}</span><ChevronRight size={17} />
            </button><button className="delete-session-button" aria-label={`Delete session from ${new Date(session.startedAt).toLocaleDateString()} at ${formatTime(session.startedAt)}`} onClick={() => { setDeleting(session); setDeleteNotice(""); }}><Trash2 size={17} strokeWidth={1.6} aria-hidden="true" /></button></div>;
          })}
        </section>
      </>}
    {deleting && <ConfirmSessionAction title="Delete this session?" confirmLabel="Delete session" onCancel={() => setDeleting(null)} onConfirm={async () => {
      await store.deleteSession(deleting.id);
      setSessions(current => current.filter(session => session.id !== deleting.id));
      setDeleting(null); setDeleteNotice("Session removed from history.");
    }}><div className="delete-session-details"><p>{new Date(deleting.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} · {formatTime(deleting.startedAt)}</p><p>{deletingCounts?.kicks} {deletingCounts?.kicks === 1 ? "kick" : "kicks"} · {deletingCounts?.rotations} {deletingCounts?.rotations === 1 ? "rotation" : "rotations"}</p></div></ConfirmSessionAction>}
  </section>;
}
