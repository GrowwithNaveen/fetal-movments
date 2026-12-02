"use client";

import { useEffect, useState } from "react";
import { BarChart3, ChevronRight, RefreshCw } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { type Session, countMovements } from "@/lib/types";
import { SessionIntensityBadge } from "@/components/session-intensity";

export function History({ onSelect }: { onSelect: (session: Session) => void }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null);
    fetch("/api/sessions", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "We couldn’t load your history. Please try again.");
        setSessions((data.sessions as Session[]).filter((session) => session.completedAt).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)));
      })
      .catch((error: Error) => { if (error.name !== "AbortError") setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt]);
  const chartData = [...sessions].reverse().map((session) => ({
    id: session.id, label: new Date(session.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    time: new Date(session.startedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
    fullDate: new Date(session.startedAt).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }),
    ...countMovements(session.events)
  }));
  return <section className="history-content view-enter" aria-labelledby="history-heading">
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
            return <button className="session-row" key={session.id} onClick={() => onSelect(session)}>
              <span><strong>{new Date(session.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</strong><span className="session-time">{new Date(session.startedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" })}</span></span>
              <span className="session-row-counts"><span className="kick-ink">{counts.kicks} {counts.kicks === 1 ? "kick" : "kicks"}</span><span className="rotation-ink">{counts.rotations} {counts.rotations === 1 ? "rotation" : "rotations"}</span>{session.intensity != null && <SessionIntensityBadge intensity={session.intensity} compact />}</span><ChevronRight size={17} />
            </button>;
          })}
        </section>
      </>}
  </section>;
}
