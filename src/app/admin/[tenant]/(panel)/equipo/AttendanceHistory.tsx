"use client";
import NoraChevron from "@/app/components/NoraChevron";
import { ActionMenu } from "@/app/components/AnchoredMenu";
import NoraSelect from "@/app/components/NoraSelect";
import { CalendarDays, Download, Printer, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { addDays, localParts } from "@/app/lib/time";
import { ask } from "@/app/lib/dialog";
import { attendanceDuration, attendanceLabels, madridAttendanceCandidates, madridAttendanceInput, type AttendancePoint } from "@/app/lib/attendance";

const zone = "Europe/Madrid";
const field = "block box-border min-h-11 w-full min-w-0 max-w-full rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-3 text-sm";
const disclosure = "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden";
const button = "min-h-11 rounded-full border border-[var(--p-line)] px-4 text-sm font-semibold disabled:opacity-40";
const jornadaDay = new Intl.DateTimeFormat("es-ES", { timeZone: zone, weekday: "long", day: "numeric", month: "long" });
const clock = new Intl.DateTimeFormat("es-ES", { timeZone: zone, hour: "2-digit", minute: "2-digit" });
const when = (value: string) => new Date(value).toLocaleString("es-ES", { timeZone: zone, dateStyle: "short", timeStyle: "medium" });
type Revision = { id: string; reason: string; actorId: string; createdAt: string; previous: AttendancePoint[]; corrected: AttendancePoint[] };
type Row = { id: string; employee: string; store: string; events: AttendancePoint[]; audit: Revision[]; status: string; incident: boolean; work: number; breaks: number; presence: number };
type Data = { restaurant: string; from: string; to: string; rows: Row[]; total: number; page: number; summary: { work: number; breaks: number; incomplete: number; incidents: number; total: number }; employees: { id: string; name: string; position: string | null }[]; stores: { id: string; name: string }[]; byEmployee: Record<string, number>; byStore: Record<string, number>; byDay: Record<string, number>; byWeek: Record<string, number>; byMonth: Record<string, number> };

const dateDisplay = new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

function ReportDate({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="block min-w-0">
    <span className="mb-1.5 block text-xs font-medium text-[var(--p-muted)]">{label}</span>
    <span className="relative flex min-h-11 items-center gap-2 rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-2.5 focus-within:ring-2 focus-within:ring-[var(--p-brand)] sm:px-3">
      <CalendarDays size={16} className="shrink-0 text-[var(--p-brand)]" aria-hidden />
      <span className="truncate text-sm font-medium tabular-nums text-[var(--p-ink)]" aria-hidden>{value ? dateDisplay.format(new Date(value + "T00:00:00Z")) : "Elegir fecha"}</span>
      <input type="date" aria-label={label} value={value} onChange={event => onChange(event.target.value)}
        className="absolute inset-0 h-full w-full min-w-0 cursor-pointer opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full" />
    </span>
  </label>;
}

function DisclosureCue({ closed = "Abrir", open = "Cerrar" }: { closed?: string; open?: string }) {
  return <span aria-hidden className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--workspace-line,var(--p-line))] bg-[var(--workspace-tint,var(--p-brand-soft))] px-2.5 text-xs font-semibold text-[var(--workspace-ink,var(--p-brand))]">
    <span className="group-open/disclosure:hidden">{closed}</span>
    <span className="hidden group-open/disclosure:inline">{open}</span>
    <NoraChevron className="group-open/disclosure:rotate-180" />
  </span>;
}

const hourGroups = [
  { key: "byEmployee", label: "Empleado" },
  { key: "byStore", label: "Local" },
  { key: "byDay", label: "Día" },
  { key: "byWeek", label: "Semana" },
  { key: "byMonth", label: "Mes" },
] as const;
const monthDisplay = new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", month: "long", year: "numeric" });

function HoursBreakdown({ data }: { data: Data }) {
  const [group, setGroup] = useState<(typeof hourGroups)[number]["key"]>("byEmployee");
  const isDate = group !== "byEmployee" && group !== "byStore";
  const values = Object.entries(data[group]).sort(([a, hoursA], [b, hoursB]) =>
    isDate ? b.localeCompare(a) : hoursB - hoursA || a.localeCompare(b, "es"));
  const label = hourGroups.find(option => option.key === group)?.label;

  return <details className="report-disclosure group/disclosure rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)]">
    <summary className={disclosure + " rounded-t-2xl px-3 py-2 sm:px-4"}>Desglose de horas <DisclosureCue /></summary>
    <div className="report-content space-y-3 border-t border-[var(--p-line)] p-3 sm:p-4">
      <div role="group" aria-label="Agrupar horas por" className="flex flex-wrap gap-1.5 rounded-xl bg-[var(--p-bg)] p-1.5">
        {hourGroups.map(option => <button key={option.key} type="button" aria-pressed={group === option.key} onClick={() => setGroup(option.key)}
          className={`report-choice min-h-11 rounded-lg px-3 text-xs font-semibold sm:text-sm ${group === option.key ? "bg-[var(--workspace-dark,#133c32)] text-white" : "text-[var(--p-ink)] hover:bg-[var(--p-surface)]"}`}>{option.label}</button>)}
      </div>
      {values.length === 0 ? <p className="px-2 py-3 text-sm text-[var(--p-muted)]">No hay horas para este desglose.</p> :
        <div key={group} className="report-enter overflow-hidden rounded-xl border border-[var(--p-line)]">
          <table className="w-full table-fixed text-sm">
            <thead className="bg-[var(--p-bg)] text-xs"><tr>
              <th scope="col" className="px-3 py-2 text-left font-semibold">{label}</th>
              <th scope="col" className="w-32 px-3 py-2 text-right font-semibold">Horas efectivas</th>
            </tr></thead>
            <tbody className="divide-y divide-[var(--p-line)]">
              {values.map(([key, total]) => {
                const date = isDate ? new Date((group === "byMonth" ? key + "-01" : key) + "T00:00:00Z") : null;
                const name = !date || Number.isNaN(date.getTime()) ? key : group === "byMonth" ? monthDisplay.format(date) : dateDisplay.format(date);
                return <tr key={key}>
                  <th scope="row" className="break-words px-3 py-2.5 text-left font-medium">{group === "byWeek" ? `Semana del ${name}` : name}</th>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{attendanceDuration(total)}</td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>}
    </div>
  </details>;
}

function Events({ events }: { events: AttendancePoint[] }) {
  return <ol className="space-y-1 text-sm">{events.map((event, index) => <li key={index}>{attendanceLabels[event.action]} · {when(event.occurredAt)}</li>)}</ol>;
}

function MadridField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [local, setLocal] = useState(() => madridAttendanceInput(value));
  const options = madridAttendanceCandidates(local);
  const localDate = local.slice(0, 10);
  return <div className="min-w-0">
    <label className="block min-w-0">
      <span className="mb-1.5 block text-xs font-medium text-[var(--p-muted)]">Fecha y hora (Madrid)</span>
      <span className="relative flex min-h-11 items-center gap-2 rounded-xl border border-[var(--p-line)] bg-[var(--p-bg)] px-3 focus-within:ring-2 focus-within:ring-[var(--p-brand)]">
        <CalendarDays size={16} className="shrink-0 text-[var(--p-brand)]" aria-hidden />
        <span className="text-sm font-medium tabular-nums text-[var(--p-ink)]" aria-hidden>
          {localDate ? `${dateDisplay.format(new Date(localDate + "T00:00:00Z"))}, ${local.slice(11, 16)}` : "Elegir fecha y hora"}
        </span>
        <input type="datetime-local" step={1} value={local} required
          className="absolute inset-0 h-full w-full min-w-0 cursor-pointer opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full"
          onChange={e => { setLocal(e.target.value); const choices = madridAttendanceCandidates(e.target.value); onChange(choices.length === 1 ? choices[0] : ""); }} />
      </span>
    </label>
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
  return <details className="group/correction mt-3 rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-3">
    <summary className={disclosure}>{row ? "Corregir jornada" : "Registrar jornada omitida"}<span aria-hidden className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-[var(--p-brand-soft)] px-2 text-xs text-[var(--p-brand)]"><span className="group-open/correction:hidden">Abrir</span><span className="hidden group-open/correction:inline">Cerrar</span><NoraChevron className="group-open/correction:rotate-180" /></span></summary>
    <form className="space-y-2 border-t border-[var(--p-line)] py-3" onSubmit={async (event) => {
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
      {events.map((event, index) => <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]" key={event.id}>
        <label className="block min-w-0"><span className="mb-1.5 block text-xs font-medium text-[var(--p-muted)]">Evento {index + 1}</span><NoraSelect className={field} value={event.action} onChange={e => setEvents(list => list.map((item, i) => i === index ? { ...item, action: e.target.value as AttendancePoint["action"] } : item))}>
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
  const [filters, setFilters] = useState(() => {
    const today = localParts(new Date(), zone);
    return { from: personal ? addDays(today.ymd, 1 - today.isoWeekday) : addDays(today.ymd, -6), to: today.ymd, employee: "", store: "", position: "" };
  });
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
  const filtered = [filters.employee, filters.store, filters.position].filter(Boolean).length;
  const dates = <div className="grid min-w-0 grid-cols-2 gap-3 sm:max-w-md">
    <ReportDate label="Desde" value={filters.from} onChange={value => filter("from", value)} />
    <ReportDate label="Hasta" value={filters.to} onChange={value => filter("to", value)} />
  </div>;
  return <section className="min-w-0 space-y-4 rounded-3xl border border-[var(--p-line)] bg-[var(--workspace-wash,var(--p-bg))] p-3 sm:p-5" style={{ "--p-bg": "var(--workspace-tint, #eef2ef)", "--p-surface": "var(--workspace-paper, #fff)", "--p-line": "var(--workspace-line, #cdd8d2)" } as React.CSSProperties}>
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-base font-semibold tracking-tight sm:text-lg">{personal ? "Mis fichajes" : "Registro de jornadas"}</h2>
      <ActionMenu label="Exportar" width={192}
        className="flex min-h-11 items-center gap-2 rounded-lg border border-[var(--p-line)] bg-[var(--p-surface)] px-2.5 text-sm font-semibold text-[var(--p-ink)]"
        button={<><Download size={16} aria-hidden /> Exportar <NoraChevron /></>}>
        {close => <>
          <a href={`${url}&format=csv`} onClick={close} className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm hover:bg-[var(--p-bg)]"><Download size={16} aria-hidden /> Descargar CSV</a>
          <button type="button" className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-[var(--p-bg)] disabled:opacity-40" disabled={printing} onClick={() => { close(); void print(); }}><Printer size={16} aria-hidden /> Imprimir / PDF</button>
        </>}
      </ActionMenu>
    </div>
    <div className="space-y-3 rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-3 sm:p-4">
      <div className="flex flex-wrap gap-1.5" aria-label="Periodos rápidos">{presets.map(([label, period]) => {
        const today = localParts(new Date(), zone);
        const from = period === "month" ? today.ymd.slice(0, 7) + "-01" : period === "week" ? addDays(today.ymd, 1 - today.isoWeekday) : today.ymd;
        const selected = filters.from === from && filters.to === today.ymd;
        return <button type="button" key={period} aria-pressed={selected} className={`report-choice min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${selected ? "border-[var(--p-brand)] bg-[var(--p-brand)] text-[var(--p-on-brand)]" : "border-[var(--p-line)] bg-[var(--p-surface)]"}`} onClick={() => {
          setPage(1); setFilters(current => ({ ...current, from, to: today.ymd }));
        }}>{label}</button>;
      })}</div>
      {personal ? <details className="group/disclosure rounded-xl border border-[var(--p-line)] bg-[var(--p-bg)] px-3">
        <summary className={disclosure}>Elegir fechas <DisclosureCue /></summary>
        {dates}
      </details> : dates}
      {!personal && <details className="group/disclosure rounded-xl border border-[var(--p-line)] bg-[var(--p-bg)] px-3">
        <summary className={disclosure}><span className="flex items-center gap-2"><SlidersHorizontal size={16} aria-hidden /> Filtros{filtered > 0 && ` (${filtered})`}</span><DisclosureCue /></summary>
        <div className="grid gap-2 pb-3 sm:grid-cols-3">
          <label className="min-w-0 text-xs">Empleado<NoraSelect aria-label="Empleado" className={field} value={filters.employee} onChange={e => filter("employee", e.target.value)}><option value="">Todos</option>{data?.employees.map(e => <option key={e.id} value={e.id}>{e.name ?? "Empleado"}</option>)}</NoraSelect></label>
          <label className="min-w-0 text-xs">Local<NoraSelect aria-label="Local" className={field} value={filters.store} onChange={e => filter("store", e.target.value)}><option value="">Todos</option>{data?.stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</NoraSelect></label>
          <label className="min-w-0 text-xs">Puesto<NoraSelect aria-label="Puesto" className={field} value={filters.position} onChange={e => filter("position", e.target.value)}><option value="">Todos</option>{[...new Set(data?.employees.map(e => e.position).filter(Boolean))].map(p => <option key={p} value={p ?? ""}>{p}</option>)}</NoraSelect></label>
          {filtered > 0 && <button type="button" className={button} onClick={() => { setPage(1); setFilters(current => ({ ...current, employee: "", store: "", position: "" })); }}>Limpiar filtros</button>}
        </div>
      </details>}
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!data && !error && <p role="status" className="text-sm">Cargando fichajes…</p>}
    {data && !error && <>
      {data.summary.total > 0 && <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {[
          ["Horas efectivas", attendanceDuration(data.summary.work)], ["En pausas", attendanceDuration(data.summary.breaks)],
          ["Jornadas", data.summary.total], ["Incompletas", data.summary.incomplete], ["Incidencias", data.summary.incidents],
        ].slice(0, personal ? 3 : 5).map(([label, value], index) => <div key={label} className={`min-w-0 rounded-xl px-3 py-2.5 ${index === 0 ? "bg-[var(--workspace-dark,#133c32)] text-white" : "border border-[var(--p-line)] bg-[var(--p-surface)]"}`}>
          <dt className={`text-xs ${index === 0 ? "text-white/90" : "text-[var(--p-muted)]"}`}>{label}</dt><dd className="text-base font-semibold tabular-nums">{value}</dd>
        </div>)}
      </dl>}
      {!data.rows.length && <div className="rounded-xl border border-dashed border-[var(--p-line)] px-4 py-6 text-center">
        <CalendarDays size={22} className="mx-auto mb-2 text-[var(--p-muted)]" aria-hidden />
        <p className="text-sm font-semibold">No hay jornadas en este periodo</p>
        <p className="mt-1 text-xs text-[var(--p-muted)]">Cambia las fechas o revisa los filtros.</p>
      </div>}
      {data.rows.length > 0 && <h3 className="pt-1 text-sm font-semibold">Jornadas registradas</h3>}
      {data.rows.map(row => {
        const first = row.events[0];
        const last = row.events.findLast(event => event.action === "CLOCK_OUT");
        const active = row.status === "Abierta";
        return <details key={row.id} className="report-disclosure group/disclosure overflow-hidden rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] open:border-[var(--p-brand)]">
        <summary className={disclosure + " min-h-16 flex-wrap px-3 py-3 hover:bg-[var(--p-bg)] group-open/disclosure:bg-[var(--p-brand-soft)] sm:flex-nowrap sm:px-4"}>
          <div className="min-w-0 flex-1 basis-full sm:basis-auto">
            <p className="break-words first-letter:uppercase">{personal && first ? jornadaDay.format(new Date(first.occurredAt)) : `${row.employee} · ${row.store}`}</p>
            <p className="mt-1 text-xs font-normal tabular-nums text-[var(--p-muted)]">
              {personal ? <>
                {first && `Entrada ${clock.format(new Date(first.occurredAt))}`}
                {last && !active && ` · Salida ${clock.format(new Date(last.occurredAt))}`}
              </> : first && when(first.occurredAt)}
            </p>
          </div>
          <div className="flex w-full shrink-0 items-center justify-between gap-2 sm:w-auto">
            <div className="flex flex-wrap items-center gap-x-2 sm:block sm:text-right">
              <p className="tabular-nums">{attendanceDuration(row.work)}</p>
              <p className={`text-xs font-medium ${active ? "text-[var(--p-brand)]" : "text-[var(--p-muted)]"}`}>{row.incident ? "Incidencia" : active ? "En curso" : row.status}</p>
            </div>
            <DisclosureCue closed="Ver fichajes" open="Ocultar fichajes" />
          </div>
        </summary>
        <div className="report-content border-t border-[var(--p-line)] bg-[var(--p-bg)] px-3 py-4 sm:px-4">
        <p className="mb-3 text-xs font-medium text-[var(--p-muted)]">Presencia {attendanceDuration(row.presence)} · Pausas {attendanceDuration(row.breaks)}</p>
        <Events events={row.events} />
        {row.audit.map(item => <details key={item.id} className="mt-2 rounded-lg bg-[var(--p-bg)] p-2 text-sm"><summary>Corrección · {when(item.createdAt)} · {item.reason}</summary><p>Responsable {item.actorId}</p><p className="font-semibold">Antes</p><Events events={item.previous} /><p className="font-semibold">Después</p><Events events={item.corrected} /></details>)}
        {!personal && <Correction key={row.audit[0]?.id ?? "original"} row={row} endpoint={endpoint} onSaved={() => setRevision(value => value + 1)} />}
        </div>
      </details>; })}
      {!personal && data.summary.total > 0 && <HoursBreakdown data={data} />}
      {!personal && <Correction key={revision} people={data} endpoint={endpoint} onSaved={() => setRevision(value => value + 1)} />}
      {data.total > 20 && <div className="flex flex-wrap items-center gap-2"><button className={button} disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button><span className="text-sm">Página {data.page}</span><button className={button} disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Siguiente</button></div>}
    </>}
  </section>;
}
