"use client";
import NoraSelect from "@/app/components/NoraSelect";
import { useEffect, useState } from "react";
import { addDays, localParts } from "@/app/lib/time";
import { ask } from "@/app/lib/dialog";
import { attendanceDuration, attendanceLabels, madridAttendanceCandidates, madridAttendanceInput, type AttendancePoint } from "@/app/lib/attendance";

const zone = "Europe/Madrid";
const field = "block min-h-11 w-full min-w-0 rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-3 text-sm";
const button = "min-h-11 rounded-full border border-[var(--p-line)] px-4 text-sm font-semibold disabled:opacity-40";
const day = (date = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const when = (value: string) => new Date(value).toLocaleString("es-ES", { timeZone: zone, dateStyle: "short", timeStyle: "medium" });
type Revision = { id: string; reason: string; actorId: string; createdAt: string; previous: AttendancePoint[]; corrected: AttendancePoint[] };
type Row = { id: string; employee: string; store: string; events: AttendancePoint[]; audit: Revision[]; status: string; incident: boolean; work: number; breaks: number; presence: number };
type Data = { restaurant: string; from: string; to: string; rows: Row[]; total: number; page: number; summary: { work: number; breaks: number; incomplete: number; incidents: number; total: number }; employees: { id: string; name: string; position: string | null }[]; stores: { id: string; name: string }[]; byEmployee: Record<string, number>; byStore: Record<string, number>; byDay: Record<string, number>; byWeek: Record<string, number>; byMonth: Record<string, number> };

function Events({ events }: { events: AttendancePoint[] }) {
  return <ol className="space-y-1 text-sm">{events.map((event, index) => <li key={index}>{attendanceLabels[event.action]} · {when(event.occurredAt)}</li>)}</ol>;
}

function MadridField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [local, setLocal] = useState(() => madridAttendanceInput(value));
  const options = madridAttendanceCandidates(local);
  return <div>
    <label className="text-xs">Fecha y hora (Madrid)<input type="datetime-local" step={1} className={field} value={local} required
      onChange={e => { setLocal(e.target.value); const choices = madridAttendanceCandidates(e.target.value); onChange(choices.length === 1 ? choices[0] : ""); }} /></label>
    {options.length === 2 && <label className="text-xs">Ocurrencia al cambiar la hora<NoraSelect className={field}
      value={options.find(option => option.slice(0, 19) === value.slice(0, 19)) ?? ""} onChange={e => onChange(e.target.value)} required>
      <option value="">Elige una hora</option><option value={options[0]}>Primera (horario de verano)</option><option value={options[1]}>Segunda (horario de invierno)</option>
    </NoraSelect></label>}
    {local && !options.length && <p className="text-xs text-red-700">Esa hora no existe en Madrid.</p>}
  </div>;
}

function Correction({ row, endpoint, onSaved, people }: { row?: Row; endpoint: string; onSaved: () => void; people?: Pick<Data, "employees" | "stores"> }) {
  const [events, setEvents] = useState(() => (row?.events ?? [
    { action: "CLOCK_IN", occurredAt: new Date(Date.now() - 3_600_000).toISOString() },
    { action: "CLOCK_OUT", occurredAt: new Date().toISOString() },
  ] as AttendancePoint[]).map((event, id) => ({ ...event, id })));
  const [nextId, setNextId] = useState(events.length);
  const [employeeId, setEmployeeId] = useState("");
  const [storeId, setStoreId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  return <details className="mt-3 border-t border-[var(--p-line)] pt-2">
    <summary className="min-h-10 cursor-pointer text-sm font-semibold">{row ? "Corregir jornada" : "Registrar jornada omitida"}</summary>
    <form className="space-y-2" onSubmit={async (event) => {
      event.preventDefault();
      if (saving || events.some(event => !event.occurredAt) || !(await ask("¿Guardar la corrección de esta jornada?", { confirm: "Guardar corrección" }))) return;
      setSaving(true); setError("");
      try {
        const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...(row ? { shiftId: row.id, revision: row.audit[0]?.id ?? null, previous: row.events } : { employeeId, storeId }), events: events.map(({ action, occurredAt }) => ({ action, occurredAt })), reason }) });
        const json = await response.json();
        if (!response.ok) throw new Error(json.error);
        onSaved();
      } catch (error) { setError(error instanceof Error ? error.message : "No se pudo guardar"); }
      finally { setSaving(false); }
    }}>
      {!row && people && <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs">Empleado<NoraSelect className={field} required value={employeeId} onChange={e => setEmployeeId(e.target.value)}><option value="">Seleccionar</option>{people.employees.map(person => <option key={person.id} value={person.id}>{person.name ?? "Empleado"}</option>)}</NoraSelect></label>
        <label className="text-xs">Local<NoraSelect className={field} required value={storeId} onChange={e => setStoreId(e.target.value)}><option value="">Seleccionar</option>{people.stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</NoraSelect></label>
      </div>}
      {events.map((event, index) => <div className="grid items-end gap-2 sm:grid-cols-[1fr_2fr_auto]" key={event.id}>
        <label className="text-xs">Evento {index + 1}<NoraSelect className={field} value={event.action} onChange={e => setEvents(list => list.map((item, i) => i === index ? { ...item, action: e.target.value as AttendancePoint["action"] } : item))}>
          {Object.entries(attendanceLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </NoraSelect></label>
        <MadridField value={event.occurredAt} onChange={value => setEvents(list => list.map((item, i) => i === index ? { ...item, occurredAt: value } : item))} />
        {index > 0 && <button className={button} type="button" onClick={() => setEvents(list => list.filter((_, i) => i !== index))}>Quitar del cálculo</button>}
      </div>)}
      <button type="button" className={button} onClick={() => { setEvents(list => [...list, { id: nextId, action: "CLOCK_OUT", occurredAt: new Date().toISOString() }]); setNextId(nextId + 1); }}>Añadir fichaje omitido</button>
      <label className="block text-xs">Motivo<input required maxLength={500} className={field} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <button className={button} disabled={saving || !reason.trim() || events.some(event => !event.occurredAt)}>{saving ? "Guardando…" : "Guardar corrección"}</button>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </form>
  </details>;
}

export default function AttendanceHistory({ tenant, personal = false }: { tenant: string; personal?: boolean }) {
  const [filters, setFilters] = useState(() => ({ from: day(new Date(Date.now() - 6 * 86_400_000)), to: day(), employee: "", store: "", position: "" }));
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [printing, setPrinting] = useState(false);
  const endpoint = `/api/admin/${encodeURIComponent(tenant)}/attendance/history`;
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  if (personal) query.set("personal", "1");
  const url = `${endpoint}?${query}`;
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${url}&page=${page}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => { const body = await response.json(); if (!response.ok) throw new Error(body.error); return body; })
      .then(body => { if (!controller.signal.aborted) { setData(body); setError(""); } })
      .catch(error => { if (!controller.signal.aborted) setError(error.message || "No se pudo cargar el historial"); });
    return () => controller.abort();
  }, [url, page, revision]);
  function filter(key: keyof typeof filters, value: string) {
    setPage(1); setFilters(current => ({ ...current, [key]: value }));
  }
  async function print() {
    const popup = window.open("", "_blank");
    if (!popup) { setError("Permite las ventanas emergentes para imprimir."); return; }
    popup.opener = null;
    setPrinting(true);
    try {
      const response = await fetch(`${url}&format=print`);
      const report: Data & { error?: string } = await response.json();
      if (!response.ok) throw new Error(report.error);
      popup.document.title = "Control horario";
      const append = (tag: string, content: string) => {
        const node = popup.document.createElement(tag); node.textContent = content; popup.document.body.appendChild(node);
      };
      append("h1", report.restaurant + " · Control horario");
      append("p", report.from + " — " + report.to + " · Europe/Madrid");
      for (const row of report.rows) {
        append("h2", row.employee + " · " + row.store);
        append("p", `Presencia ${attendanceDuration(row.presence)} · Efectivo ${attendanceDuration(row.work)} · Pausas ${attendanceDuration(row.breaks)} · ${row.status}`);
        for (const event of row.events) append("p", attendanceLabels[event.action] + " · " + when(event.occurredAt));
        for (const item of row.audit) {
          append("p", `Corrección · ${when(item.createdAt)} · ${item.actorId} · ${item.reason}`);
          append("p", "Antes: " + item.previous.map(e => attendanceLabels[e.action] + " " + when(e.occurredAt)).join(" · "));
          append("p", "Después: " + item.corrected.map(e => attendanceLabels[e.action] + " " + when(e.occurredAt)).join(" · "));
        }
      }
      popup.focus(); popup.print();
    } catch (error) { popup.close(); setError(error instanceof Error ? error.message : "No se pudo imprimir"); }
    finally { setPrinting(false); }
  }
  const presets = [
    ["Hoy", "day"], ["Semana actual", "week"], ["Mes actual", "month"],
  ] as const;
  return <section className="space-y-4 rounded-2xl border border-[var(--p-line)] p-4">
    <h2 className="font-semibold">{personal ? "Historial personal" : "Historial e informes"}</h2>
    <div className="flex flex-wrap gap-2">{presets.map(([label, period]) => <button key={label} className={button} onClick={() => {
      const today = localParts(new Date(), zone);
      setPage(1); setFilters(f => ({ ...f, to: today.ymd, from: period === "month" ? today.ymd.slice(0, 7) + "-01" : period === "week" ? addDays(today.ymd, 1 - today.isoWeekday) : today.ymd }));
    }}>{label}</button>)}</div>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      <label className="text-xs">Desde<input type="date" className={field} value={filters.from} onChange={e => filter("from", e.target.value)} /></label>
      <label className="text-xs">Hasta<input type="date" className={field} value={filters.to} onChange={e => filter("to", e.target.value)} /></label>
      {!personal && <>
        <label className="text-xs">Empleado<NoraSelect className={field} value={filters.employee} onChange={e => filter("employee", e.target.value)}><option value="">Todos</option>{data?.employees.map(e => <option key={e.id} value={e.id}>{e.name ?? "Empleado"}</option>)}</NoraSelect></label>
        <label className="text-xs">Local<NoraSelect className={field} value={filters.store} onChange={e => filter("store", e.target.value)}><option value="">Todos</option>{data?.stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</NoraSelect></label>
        <label className="text-xs">Puesto<NoraSelect className={field} value={filters.position} onChange={e => filter("position", e.target.value)}><option value="">Todos</option>{[...new Set(data?.employees.map(e => e.position).filter(Boolean))].map(p => <option key={p} value={p ?? ""}>{p}</option>)}</NoraSelect></label>
      </>}
    </div>
    <div className="flex flex-wrap gap-2"><a href={`${url}&format=csv`} className={button + " inline-flex items-center"}>Descargar CSV</a><button className={button} disabled={printing} onClick={() => void print()}>Imprimir / Guardar PDF</button></div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!data && !error && <p className="animate-pulse text-sm">Cargando fichajes…</p>}
    {data && !error && <>
      <p className="text-sm"><strong>{attendanceDuration(data.summary.work)}</strong> efectivas · {attendanceDuration(data.summary.breaks)} en pausas · {data.summary.total} jornadas · {data.summary.incomplete} incompletas · {data.summary.incidents} incidencias</p>
      {!personal && <div className="grid gap-2 sm:grid-cols-3">{([["Por empleado", data.byEmployee], ["Por local", data.byStore], ["Por día", data.byDay], ["Por semana (lunes)", data.byWeek], ["Por mes", data.byMonth]] as const).map(([label, values]) =>
        <details key={label} className="rounded-xl bg-[var(--p-bg)] p-3"><summary className="cursor-pointer text-sm font-semibold">{label}</summary>
          {Object.entries(values).map(([name, total]) => <p key={name} className="mt-1 break-words text-sm">{name} · {attendanceDuration(total)}</p>)}
        </details>)}</div>}
      {!personal && <Correction key={revision} people={data} endpoint={endpoint} onSaved={() => setRevision(value => value + 1)} />}
      {!data.rows.length && <p className="text-sm text-[var(--p-muted)]">No hay jornadas para el periodo seleccionado.</p>}
      {data.rows.map(row => <details key={row.id} className="rounded-xl border border-[var(--p-line)] p-3">
        <summary className="cursor-pointer"><span className="block font-semibold">{row.employee} · {row.store}</span><span className="text-xs">{when(row.events[0].occurredAt)} · {row.status}{row.incident ? " · Incidencia" : ""} · {attendanceDuration(row.work)} efectivas</span></summary>
        <p className="my-2 text-sm">Presencia {attendanceDuration(row.presence)} · Pausas {attendanceDuration(row.breaks)}</p>
        <Events events={row.events} />
        {row.audit.map(item => <details key={item.id} className="mt-2 rounded-lg bg-[var(--p-bg)] p-2 text-sm"><summary>Corrección · {when(item.createdAt)} · {item.reason}</summary><p>Responsable {item.actorId}</p><p className="font-semibold">Antes</p><Events events={item.previous} /><p className="font-semibold">Después</p><Events events={item.corrected} /></details>)}
        {!personal && <Correction key={row.audit[0]?.id ?? "original"} row={row} endpoint={endpoint} onSaved={() => setRevision(value => value + 1)} />}
      </details>)}
      {data.total > 20 && <div className="flex flex-wrap items-center gap-2"><button className={button} disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button><span className="text-sm">Página {data.page}</span><button className={button} disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Siguiente</button></div>}
    </>}
  </section>;
}
