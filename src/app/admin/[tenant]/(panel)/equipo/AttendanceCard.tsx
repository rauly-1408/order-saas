"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AttendanceStatus, AttendanceAction } from "@/app/lib/attendance";
type State = { status: AttendanceStatus; since: string | null; version: number };
const labels = { OFF_SHIFT: "Fuera de turno", WORKING: "En servicio", ON_BREAK: "En pausa" };
const colors = { OFF_SHIFT: "#737373", WORKING: "#16a34a", ON_BREAK: "#d97706" };
export default function AttendanceCard({ tenant }: { tenant: string }) {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const url = `/api/admin/${encodeURIComponent(tenant)}/attendance`;
  const load = useCallback(async () => {
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error("No se pudo consultar la jornada");
      setState(await r.json()); setError("");
    } catch { setError("No se pudo consultar la jornada. Inténtalo de nuevo."); }
  }, [url]);
  useEffect(() => { void load(); }, [load]);
  async function act(action: AttendanceAction) {
    if (!state || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, version: state.version }) });
      const data = await r.json();
      if (!r.ok) { if (r.status === 409) await load(); throw new Error(data.error ?? "No se pudo fichar"); }
      setState(data);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo fichar"); }
    finally { lock.current = false; setBusy(false); }
  }
  const button = "min-h-11 rounded-full border border-[var(--p-line)] px-4 py-2 text-sm font-medium disabled:opacity-50";
  return <section className="space-y-3 rounded-2xl border border-[var(--p-line)] p-4">
    <h2 className="font-semibold">Mi jornada</h2>
    {state ? <>
      <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ backgroundColor: colors[state.status] }} /><span className="font-medium">{labels[state.status]}</span></div>
      {state.since && <p className="text-sm text-[var(--p-muted)]">Desde {new Date(state.since).toLocaleString("es-ES", { timeZone: "Europe/Madrid" })}</p>}
      <div className="flex flex-wrap gap-2">
        {state.status === "OFF_SHIFT" ? <button className={button} disabled={busy} onClick={() => void act("CLOCK_IN")}>Iniciar jornada</button> : <>
          <button className={button} disabled={busy} onClick={() => void act(state.status === "WORKING" ? "START_BREAK" : "END_BREAK")}>{state.status === "WORKING" ? "Iniciar pausa" : "Reanudar jornada"}</button>
          <button className={button} disabled={busy} onClick={() => void act("CLOCK_OUT")}>Finalizar jornada</button>
        </>}
      </div>
    </> : <button className={button} onClick={() => void load()}>Consultar jornada</button>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
  </section>;
}
