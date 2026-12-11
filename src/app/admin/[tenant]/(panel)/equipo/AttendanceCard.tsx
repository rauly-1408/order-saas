"use client";
import { ArrowDownToLine, CirclePause, Clock3, Coffee, LogOut, Play, Timer } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { attendanceDuration as duration, attendanceTimeline, type AttendanceStatus, type AttendanceAction, type AttendancePoint } from "@/app/lib/attendance";
import AttendanceHistory from "./AttendanceHistory";
type State = { status: AttendanceStatus; since: string | null; version: number; events?: AttendancePoint[]; serverNow?: string };
const eventLabels = { CLOCK_IN: "Entrada", START_BREAK: "Inicio de pausa", END_BREAK: "Reincorporación", CLOCK_OUT: "Salida" };
const labels = { OFF_SHIFT: "Fuera de turno", WORKING: "En servicio", ON_BREAK: "En pausa" };
const indicator = { OFF_SHIFT: "bg-white/55", WORKING: "bg-emerald-300", ON_BREAK: "bg-amber-300" };
const time = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" });
const weekday = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "long" });
const primary = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#143e33] disabled:opacity-60";
const secondary = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/35 px-5 py-3 text-sm font-semibold text-white disabled:opacity-60";
export default function AttendanceCard({ tenant, overview = false }: { tenant: string; overview?: boolean }) {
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
  const working = state?.status === "WORKING";
  const active = Boolean(state && state.status !== "OFF_SHIFT");
  const readings = [
    { label: "Horas efectivas", value: duration(work), icon: Timer },
    { label: "Entrada", value: events[0] ? time.format(new Date(events[0].occurredAt)) : "—", icon: ArrowDownToLine },
    { label: "Pausa acumulada", value: duration(breaks), icon: Coffee },
  ];

  return <section aria-label="Fichaje" className="min-w-0 space-y-4">
    <div className={`relative overflow-hidden rounded-[1.4rem] bg-[#123a30] text-white ${overview ? "p-5 sm:p-8 lg:p-9" : "p-4"}`}>
      {overview && <div aria-hidden className="pointer-events-none absolute -right-20 -top-32 h-96 w-96 rounded-full border border-white/15 bg-white/[0.03] shadow-[0_0_0_28px_rgba(255,255,255,.035),0_0_0_56px_rgba(255,255,255,.025)]" />}
      <div className={`relative flex flex-wrap items-start justify-between gap-4 ${overview ? "sm:gap-8" : ""}`}>
        <div>
          <div className="flex items-center gap-2 text-sm text-emerald-50/85">
            <Clock3 size={16} aria-hidden />
            <span className="first-letter:uppercase">{now ? weekday.format(new Date(now)) : "Jornada"}</span>
          </div>
          <h2 className={`mt-3 flex items-center gap-2 font-semibold tracking-tight ${overview ? "text-3xl sm:text-5xl" : "text-xl"}`}>
            {state && <span className={`size-2.5 shrink-0 rounded-full ${indicator[state.status]}`} aria-hidden />}
            {state ? labels[state.status] : error ? "Jornada sin conexión" : "Consultando jornada…"}
          </h2>
          {active && state?.since && <p className="mt-2 text-sm text-emerald-50/85">{working ? "En servicio desde" : "Pausa desde"} las {time.format(new Date(state.since))}</p>}
        </div>
        {overview && <div className="hidden rounded-2xl border border-white/20 bg-white/10 p-4 sm:block"><Clock3 size={32} strokeWidth={1.4} aria-hidden /></div>}
      </div>
      <div className={`relative grid gap-2 ${overview ? "mt-6 sm:flex" : "mt-4 sm:flex"}`} aria-busy={busy}>
        {state ? active ? <>
          <button type="button" className={primary} disabled={busy} onClick={() => void act(working ? "START_BREAK" : "END_BREAK")}>
            {working ? <CirclePause size={18} aria-hidden /> : <Play size={18} aria-hidden />}{working ? "Iniciar pausa" : "Reanudar jornada"}
          </button>
          <button type="button" className={secondary} disabled={busy} onClick={() => void act("CLOCK_OUT")}><LogOut size={18} aria-hidden />Finalizar jornada</button>
        </> : <button type="button" className={primary} disabled={busy} onClick={() => void act("CLOCK_IN")}><Play size={18} aria-hidden />{busy ? "Fichando…" : "Fichar entrada"}</button> :
          error && <button type="button" className={primary} onClick={() => void load()}>Volver a consultar</button>}
      </div>
    </div>
    {error && <p role="alert" className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-[var(--p-ink)]">{error}</p>}
    {events.length > 0 && <>
      <div className="grid gap-2 sm:grid-cols-3">
        {readings.map(({ label, value, icon: Icon }) => <div key={label} className="flex items-center gap-3 rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] p-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--p-brand-soft)] text-[var(--p-brand)]"><Icon size={17} aria-hidden /></span>
          <div><p className="text-xs text-[var(--p-muted)]">{label}</p><p className="font-semibold tabular-nums">{value}</p></div>
        </div>)}
      </div>
      <details className="rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-4">
        <summary className="cursor-pointer py-3 text-sm font-semibold">{active ? "Fichajes de esta jornada" : "Fichajes de la última jornada"}</summary>
        <ul className="divide-y divide-[var(--p-line)] pb-2">{events.map((event, index) => <li key={index} className="flex flex-wrap justify-between gap-x-3 py-2 text-sm">
          <span>{eventLabels[event.action]}</span><time dateTime={event.occurredAt} className="tabular-nums text-[var(--p-muted)]">{new Date(event.occurredAt).toLocaleString("es-ES", { timeZone: "Europe/Madrid" })}</time>
        </li>)}</ul>
      </details>
    </>}
    {!overview && <><button type="button" className="min-h-11 rounded-xl border border-[var(--p-line)] px-4 text-sm font-semibold" aria-expanded={history} onClick={() => setHistory(!history)}>{history ? "Ocultar historial personal" : "Consultar historial personal"}</button>
      {history && <AttendanceHistory tenant={tenant} personal />}</>}
  </section>;
}
