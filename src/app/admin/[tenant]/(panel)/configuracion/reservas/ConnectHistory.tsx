"use client";
import NoraSelect from "@/app/components/NoraSelect";
import { useState } from "react";
import { ghostBtn } from "../ui";

type Entry = { id: string; event: string; channel: string; status: string; createdAt: string };
const labels: Record<string,string> = { created: "Solicitud de reserva", confirmed: "Confirmación", cancelled: "Cancelación", reminder: "Recordatorio", waitlist_joined: "Lista de espera", waitlist_available: "Mesa disponible", staff_created: "Aviso al equipo", staff_cancelled: "Cancelación al equipo" };
const states: Record<string,string> = { PENDING: "Pendiente de envío", ATTEMPTING: "Resultado pendiente", ACCEPTED: "Aceptado por proveedor", FAILED_OR_UNKNOWN: "Fallido o sin confirmar" };
export default function ConnectHistory({ tenant }: { tenant: string }) {
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [configured, setConfigured] = useState<boolean | null>(null);
  async function load() {
    setBusy(true); setError("");
    try {
      const res = await fetch(`/api/admin/${encodeURIComponent(tenant)}/reservas/comunicaciones`, { cache: "no-store" });
      if (!res.ok) throw new Error("No se pudo consultar la actividad");
      const data = await res.json();
      setRows(data.rows); setConfigured(data.emailConfigured);
    } catch { setError("No se pudo consultar la actividad. Inténtalo de nuevo."); }
    finally { setBusy(false); }
  }
  const visible = rows?.filter(r => filter === "all" || r.status === filter);
  return <section className="space-y-3 rounded-xl border border-[var(--p-line)] p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Actividad de comunicaciones</h3>
      <button type="button" className={ghostBtn} disabled={busy} onClick={load}>{busy ? "Consultando…" : rows ? "Actualizar" : "Ver actividad"}</button>
    </div>
    {configured !== null && <p className="text-xs text-[var(--p-muted)]">{configured ? "Credencial de correo configurada" : "Correo sin configurar"}</p>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    {rows && <>
      <label className="flex flex-wrap items-center gap-2 text-sm">Estado
        <NoraSelect className="rounded-lg border border-[var(--p-line)] bg-transparent p-2" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">Todos</option>{Object.entries(states).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
        </NoraSelect>
      </label>
      <p className="text-xs text-[var(--p-muted)]">Últimos 100 intentos registrados. Aceptado no significa entregado.</p>
      {!visible?.length && <p className="py-4 text-sm text-[var(--p-muted)]">No hay comunicaciones para mostrar.</p>}
      <div className="divide-y divide-[var(--p-line)]">{visible?.map(r => <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
        <div><p className="font-medium">{labels[r.event] ?? r.event}</p><p className="text-xs text-[var(--p-muted)]">{new Date(r.createdAt).toLocaleString("es-ES")} · {r.channel}</p></div>
        <span className="text-xs">{states[r.status] ?? r.status}</span>
      </div>)}</div>
    </>}
  </section>;
}
