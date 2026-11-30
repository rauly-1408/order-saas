"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { attendanceDuration as duration, attendanceTimeline, type AttendanceStatus, type AttendanceAction, type AttendancePoint } from "@/app/lib/attendance";
import AttendanceHistory from "./AttendanceHistory";
type State = { status: AttendanceStatus; since: string | null; version: number; events?: AttendancePoint[]; serverNow?: string };
const eventLabels = { CLOCK_IN: "Entrada", START_BREAK: "Inicio de pausa", END_BREAK: "Reincorporación", CLOCK_OUT: "Salida" };
const labels = { OFF_SHIFT: "Fuera de turno", WORKING: "En servicio", ON_BREAK: "En pausa" };
const colors = { OFF_SHIFT: "#737373", WORKING: "#16a34a", ON_BREAK: "#d97706" };
export default function AttendanceCard({ tenant }: { tenant: string }) {
  const [history, setHistory] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [now, setNow] = useState(0);
  const offset = useRef(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const url = `/api/admin/${encodeURIComponent(tenant)}/attendance`;
  const load = useCallback(async () => {
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error("No se pudo consultar la jornada");
      const data: State = await r.json();
      offset.current = data.serverNow ? Date.parse(data.serverNow) - Date.now() : 0;
      setNow(Date.now() + offset.current); setState(previous => previous && previous.version > data.version ? previous : data); setError("");
    } catch { setError("No se pudo consultar la jornada. Inténtalo de nuevo."); }
  }, [url]);
  useEffect(() => { void load(); const timer = setInterval(() => setNow(Date.now() + offset.current), 1000); const refresh = setInterval(() => { if (!lock.current) void load(); }, 15000); return () => { clearInterval(timer); clearInterval(refresh); }; }, [load]);
  async function act(action: AttendanceAction) {
    if (!state || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, version: state.version }) });
      const data = await r.json();
      if (!r.ok) { if (r.status === 409) await load(); throw new Error(data.error ?? "No se pudo fichar"); }
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo fichar"); }
    finally { lock.current = false; setBusy(false); }
  }
  const events = state?.events ?? [];
  const current = attendanceTimeline(events, now);
  const work = current?.work ?? 0;
  const breaks = current?.breaks ?? 0;
  const button = "min-h-11 rounded-full border border-[var(--p-line)] px-4 py-2 text-sm font-medium disabled:opacity-50";
  return <section className="space-y-3 rounded-2xl border border-[var(--p-line)] p-4">
    <h2 className="font-semibold">Mi jornada</h2>
    {state ? <>
      <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ backgroundColor: colors[state.status] }} /><span className="font-medium">{labels[state.status]}</span></div>
      {state.since && <p className="text-sm text-[var(--p-muted)]">Desde {new Date(state.since).toLocaleString("es-ES", { timeZone: "Europe/Madrid" })}</p>}
      {events.length > 0 && <div className="grid grid-cols-2 gap-2"><div className="col-span-2 rounded-xl bg-[var(--p-bg)] p-4 text-center"><p className="text-xs text-[var(--p-muted)]">Tiempo efectivo trabajado</p><p className="text-3xl font-semibold tabular-nums">{duration(work)}</p></div><div className="rounded-xl bg-[var(--p-bg)] p-3"><p className="text-xs text-[var(--p-muted)]">Entrada</p><p className="font-semibold">{new Date(events[0].occurredAt).toLocaleTimeString("es-ES", {timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit"})}</p></div><div className="rounded-xl bg-[var(--p-bg)] p-3"><p className="text-xs text-[var(--p-muted)]">Pausas acumuladas</p><p className="font-semibold tabular-nums">{duration(breaks)}</p></div></div>}
      <div className="flex flex-wrap gap-2">
        {state.status === "OFF_SHIFT" ? <button className={button} disabled={busy} onClick={() => void act("CLOCK_IN")}>Iniciar jornada</button> : <>
          <button className={button} disabled={busy} onClick={() => void act(state.status === "WORKING" ? "START_BREAK" : "END_BREAK")}>{state.status === "WORKING" ? "Iniciar pausa" : "Reanudar jornada"}</button>
          <button className={button} disabled={busy} onClick={() => void act("CLOCK_OUT")}>Finalizar jornada</button>
        </>}
      </div>
      {events.length > 0 && <details className="border-t border-[var(--p-line)] pt-3"><summary className="cursor-pointer text-sm font-semibold">Historial de la última jornada</summary><ul className="mt-2 space-y-2">{events.map((e, index) => <li key={index} className="flex justify-between gap-2 text-sm"><span>{eventLabels[e.action] ?? e.action}</span><time dateTime={e.occurredAt} className="tabular-nums text-[var(--p-muted)]">{new Date(e.occurredAt).toLocaleString("es-ES", {timeZone:"Europe/Madrid"})}</time></li>)}</ul></details>}
    </> : <button className={button} onClick={() => void load()}>Consultar jornada</button>}
    <button type="button" className={button} aria-expanded={history} onClick={() => setHistory(!history)}>{history ? "Ocultar historial personal" : "Consultar historial personal"}</button>
    {history && <AttendanceHistory tenant={tenant} personal />}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
  </section>;
}
