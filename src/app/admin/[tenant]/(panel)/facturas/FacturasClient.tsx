"use client";

import { afterCommit } from "@/app/lib/afterCommit";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePrintPreview } from "../PrintPreview";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

// Factura completa a nombre del cliente en tres pasos: buscar su ticket, poner
// sus datos y emitir. Después se abre la hoja para imprimir o enviar por email.
// Ver docs/VERIFACTU.md

type OrderInfo = {
  id: string;
  orderNumber: number | null;
  createdAt: string;
  customerName: string;
  totalCents: number;
  paymentStatus: string;
  status: string;
  items: { quantity: number; productName: string }[];
  invoices: { id: string; invoiceType: string; numSerie: string; recipientName: string | null }[];
};
type Recent = { id: string; orderId: string; saleTicket?: boolean; invoiceType: string; aeatStatus: string | null; numSerie: string; issueDate: string; totalCents: number; recipientName: string | null; recipientNif: string | null; order: { orderNumber: number | null } };
type Lookup = { enabled: boolean; email: boolean; order?: OrderInfo | null; recent?: Recent[]; total?: number; error?: string };

const euros = (c: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(c / 100);
const documentLabel = (type: string) => ({ F2: "Ticket", F1: "Factura", F3: "Factura sustitutiva", R1: "Rectificativa", R5: "Ticket rectificativo" } as Record<string, string>)[type] ?? type;
const FIELD = "mt-1 min-h-11 min-w-0 max-w-full w-full rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-3 text-[15px]";
const CARD = "rounded-2xl bg-[var(--p-surface)] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-5";

export default function FacturasClient({ tenant, initialOrder, initialTicket, initialHistoryType }: { tenant: string; initialOrder: string | null; initialTicket: string | null; initialHistoryType: "all" | "F2" | "F1" | "R" }) {
  const api = `/api/admin/${tenant}/facturas`;
  const router = useRouter();
  const printer = usePrintPreview(tenant);
  const [info, setInfo] = useState<Lookup | null>(null);
  const [creating, setCreating] = useState(Boolean(initialOrder || initialTicket));
  const [showFilters, setShowFilters] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [historyError, setHistoryError] = useState("");
  const [selected, setSelected] = useState<Recent[]>([]);
  const [historyType, setHistoryType] = useState(initialHistoryType);
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyDate, setHistoryDate] = useState("");
  const historyParams = new URLSearchParams({
    type: historyType, search: historyQuery, date: historyDate,
    page: String(page), pageSize: String(pageSize),
  }).toString();
  const [loadedParams, setLoadedParams] = useState("");
  const historyReady = loadedParams === historyParams;
  const history = historyReady ? info?.recent ?? [] : [];
  const total = historyReady ? info?.total ?? 0 : 0;
  const pageCount = Math.max(1, Math.ceil((info?.total ?? 0) / pageSize));
  const selectedIds = new Set(selected.map(row => row.id));
  const allOnPageSelected = history.every(row => selectedIds.has(row.id));

  function resetHistory() {
    setPage(1);
    setSelected([]);
  }

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`${api}?${historyParams}`, { cache: "no-store", signal: controller.signal });
        const data = await res.json() as Lookup;
        if (!res.ok) throw new Error(data.error || "No se pudieron cargar los documentos");
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, Math.ceil((data.total ?? 0) / pageSize));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setInfo(old => ({ ...data, order: old?.order }));
        setHistoryError("");
        setLoadedParams(historyParams);
      } catch (e) {
        if (controller.signal.aborted) return;
        setInfo(old => old ? { ...old, recent: [], total: 0 } : old);
        setHistoryError(e instanceof Error ? e.message : "No se pudieron cargar los documentos");
        setLoadedParams(historyParams);
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [api, historyParams, page, pageSize]);

  function exportSummary(rows: Recent[]) {
    const cell = (value: string) => '"' + (/^[\s]*[=+@-]/.test(value) ? "'" + value : value).replace(/"/g, '""') + '"';
    const lines = [["Documento", "Fecha", "Tipo", "Importe EUR", "Estado AEAT"], ...rows.map(r => [r.numSerie, r.issueDate, r.invoiceType, (r.totalCents / 100).toFixed(2).replace(".", ","), r.aeatStatus ?? ""])];
    const blob = new Blob(["\uFEFF" + lines.map(row => row.map(cell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = "resumen-documental.csv";
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function printSummary(rows: Recent[]) {
    const win = window.open("", "_blank");
    if (!win) { window.alert("Permite las ventanas emergentes para imprimir."); return; }
    const doc = win.document;
    doc.title = "Resumen interno de documentos";
    const heading = doc.createElement("h1");
    heading.textContent = "Resumen interno · No es una factura";
    doc.body.append(heading);
    const table = doc.createElement("table");
    table.style.cssText = "width:100%;border-collapse:collapse;font:14px sans-serif";
    for (const values of [["Documento", "Fecha", "Tipo", "Importe"], ...rows.map(r => [r.numSerie, String(r.issueDate).slice(0,10), r.invoiceType, euros(r.totalCents)])]) {
      const tr = table.insertRow();
      for (const value of values) { const td = tr.insertCell(); td.textContent = value; td.style.cssText = "padding:8px;border-bottom:1px solid #ccc"; }
    }
    doc.body.append(table);
    const note = doc.createElement("p");
    note.textContent = rows.length + " documentos. Los tickets sustituidos y las rectificativas pueden corresponder a una misma venta; este listado no representa la recaudación.";
    doc.body.append(note);
    win.focus();
    win.print();
  }
  const [query, setQuery] = useState(initialTicket ?? "");
  const [order, setOrder] = useState<OrderInfo | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [form, setForm] = useState({ nif: "", name: "", address: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lookup = useCallback(
    async (params: string) => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await fetch(`${api}?${params}`, { cache: "no-store" });
        const data = (await res.json()) as Lookup;
        if (!res.ok) throw new Error(data.error ?? "No se pudo buscar");
        setInfo((i) => ({ ...i, ...data, recent: i?.recent, total: i?.total }));
        setOrder(data.order ?? null);
        if (!data.order) setSearchError(data.error ?? "No encontramos ese ticket");
      } catch (e) {
        setSearchError(e instanceof Error ? e.message : "No se pudo buscar");
      } finally {
        setSearching(false);
      }
    },
    [api]
  );

  useEffect(() => {
    return afterCommit(() => {
      if (initialOrder) lookup(`pedido=${encodeURIComponent(initialOrder)}`);
      else if (initialTicket) lookup(`buscar=${encodeURIComponent(initialTicket)}`);
    });
  }, [api, initialOrder, initialTicket, lookup]);

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: order.id, ...form }) });
      const data = (await res.json()) as { id?: string; error?: string };
      if (!res.ok || !data.id) throw new Error(data.error ?? "No se pudo hacer la factura");
      router.push(`/admin/${tenant}/factura/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo hacer la factura");
      setBusy(false);
    }
  }

  const full = order?.invoices.find((i) => i.invoiceType === "F1" || i.invoiceType === "F3");
  const ticket = order?.invoices.find((i) => i.invoiceType === "F2");
  const blocked = order && (order.status === "CANCELLED" || order.paymentStatus !== "PAID" || order.invoices.some((i) => i.invoiceType.startsWith("R")));

  const pageButtonClass = "inline-grid min-h-11 min-w-11 place-items-center rounded-lg border border-[var(--p-line)] bg-[var(--p-surface)] text-[var(--p-ink)] enabled:hover:bg-[var(--p-bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--p-brand)] disabled:opacity-45";

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-[28px] font-bold tracking-tight sm:text-[34px]">{creating ? "Nueva factura" : "Facturas y tickets"}</h1><p className="text-sm text-[var(--p-muted)]">{creating ? "Emite una factura a partir de un ticket." : "Gestiona tus documentos fiscales."}</p></div>
        <button type="button" disabled={busy} onClick={() => setCreating(v => !v)} className="p-press inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--p-brand)] px-4 text-sm font-semibold text-white">{creating ? "← Volver al histórico" : "+ Nueva factura"}</button>
      </div>
      {creating && <>

      {info && !info.enabled && (
        <div className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Para hacer facturas, activa VeriFactu</p>
          <p className="mt-1">
            Hace falta la razón social y el NIF del negocio. Ve a{" "}
            <Link href={`/admin/${tenant}/configuracion/facturacion`} className="-my-3 py-3 font-semibold underline">
              Configuración → Facturación
            </Link>
            .
          </p>
        </div>
      )}

      {/* 1. Buscar el ticket */}
      <section className={CARD}>
        <h2 className="text-[17px] font-semibold">1. Busca el ticket</h2>
        <p className="text-xs text-[var(--p-muted)]">El número de la factura simplificada del ticket (T2026-000012) o el número del pedido (83).</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) lookup(`buscar=${encodeURIComponent(query.trim())}`);
          }}
          className="mt-3 flex gap-2"
        >
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="T2026-000012 o 83" aria-label="Número del ticket o del pedido" inputMode="text" autoCapitalize="characters" className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-3 text-[15px]" />
          <button type="submit" disabled={searching || !query.trim()} className="p-press min-h-11 shrink-0 rounded-full bg-[var(--p-ink)] px-5 text-sm font-semibold text-white disabled:opacity-40">
            {searching ? "Buscando…" : "Buscar"}
          </button>
        </form>
        {searchError && <p className="mt-2 text-sm text-[var(--p-accent)]">{searchError}</p>}

        {order && (
          <div className="mt-4 rounded-xl bg-[var(--p-bg)] p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">
                Pedido {order.orderNumber != null ? `#${order.orderNumber}` : ""} · {order.customerName}
              </p>
              <p className="text-lg font-bold tabular-nums">{euros(order.totalCents)}</p>
            </div>
            <p className="text-xs text-[var(--p-muted)]">
              {new Date(order.createdAt).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
              {ticket ? ` · Ticket ${ticket.numSerie}` : ""}
            </p>
            <p className="mt-1 line-clamp-2 text-sm text-[var(--p-muted)]">{order.items.map((i) => `${i.quantity}× ${i.productName}`).join(", ")}</p>
          </div>
        )}
      </section>

      {/* 2. Datos del cliente y emitir */}
      {order && full && (
        <section className={CARD}>
          <p className="font-semibold">Este pedido ya tiene factura: {full.numSerie}</p>
          <p className="text-sm text-[var(--p-muted)]">A nombre de {full.recipientName}. Solo se hace una por pedido.</p>
          <Link href={`/admin/${tenant}/factura/${full.id}`} className="p-press mt-3 inline-flex min-h-11 items-center rounded-full bg-[var(--p-brand)] px-5 text-sm font-semibold text-white">
            Ver, imprimir o enviar
          </Link>
        </section>
      )}
      {order && !full && blocked && (
        <section className={`${CARD} text-sm`}>
          {order.paymentStatus !== "PAID" && order.status !== "CANCELLED" ? "Este pedido aún no está cobrado: cóbralo primero y luego haz la factura." : "Este pedido está cancelado o devuelto: no se puede facturar."}
        </section>
      )}
      {order && !full && !blocked && (
        <form onSubmit={issue} className={CARD}>
          <h2 className="text-[17px] font-semibold">2. Datos del cliente</h2>
          <p className="text-xs text-[var(--p-muted)]">Tal como deben salir en su factura.{ticket ? ` Sustituirá al ticket ${ticket.numSerie}.` : ""}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              NIF / CIF
              <input required value={form.nif} onChange={(e) => setForm({ ...form, nif: e.target.value.toUpperCase() })} placeholder="B12345678" autoCapitalize="characters" className={FIELD} />
            </label>
            <label className="block text-sm">
              Razón social o nombre
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Empresa S.L." className={FIELD} />
            </label>
            <label className="block text-sm sm:col-span-2">
              Domicilio fiscal
              <input required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Calle Mayor, 1, 18001 Granada" className={FIELD} />
            </label>
            {info?.email && (
              <label className="block text-sm sm:col-span-2">
                Email para enviársela (opcional)
                <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="facturas@empresa.com" className={FIELD} />
              </label>
            )}
          </div>
          {error && <p className="mt-3 text-sm text-[var(--p-accent)]">{error}</p>}
          <button type="submit" disabled={busy || !info?.enabled} className="p-press mt-4 min-h-12 w-full rounded-full bg-[var(--p-brand)] px-5 text-base font-semibold text-white disabled:opacity-40 sm:w-auto">
            {busy ? "Haciendo la factura…" : `Hacer factura de ${euros(order.totalCents)}`}
          </button>
        </form>
      )}

      </>}
      {!creating && <>
      <section className="rounded-2xl bg-[var(--p-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="space-y-3 p-3 sm:p-5">
          <div className="flex min-w-0 flex-wrap gap-1 rounded-xl bg-[var(--p-bg)] p-1" role="group" aria-label="Tipo de documento">
            {([["all","Todos"],["F2","Tickets"],["F1","Facturas"],["R","Rectificativas"]] as const).map(([value,label]) => <button key={value} type="button" aria-pressed={historyType === value} onClick={() => {if (historyType !== value) { setHistoryType(value); resetHistory(); }}} className={`min-h-11 flex-auto whitespace-nowrap rounded-lg px-1.5 text-xs font-semibold sm:px-3 sm:text-sm ${historyType === value ? "bg-[var(--p-surface)] shadow-sm text-[var(--p-ink)]" : "text-[var(--p-muted)]"}`}>{label}</button>)}
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-[var(--p-bg)] px-3 focus-within:ring-2 focus-within:ring-[var(--p-brand)]">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="shrink-0 text-[var(--p-muted)]"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
              <input aria-label="Buscar documentos" placeholder="Buscar documentos" value={historyQuery} onChange={e => { setHistoryQuery(e.target.value); resetHistory(); }} className="min-h-12 min-w-0 flex-1 bg-transparent! px-0 text-base shadow-none! outline-none"/>
              {historyQuery && <button type="button" aria-label="Borrar búsqueda" onClick={() => { setHistoryQuery(""); resetHistory(); }} className="min-h-11 px-1">×</button>}
            </div>
            <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(v => !v)} className="flex min-h-12 shrink-0 items-center gap-1 rounded-xl border border-[var(--p-line)] px-3 text-sm font-medium"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 7h16M7 12h10M10 17h4"/></svg>Filtros{historyDate ? " · 1" : ""}</button>
          </div>
          {showFilters && <div className="min-w-0 rounded-xl bg-[var(--p-bg)] p-3"><label className="block min-w-0 text-xs font-medium">Fecha de emisión<input aria-label="Fecha de emisión" type="date" value={historyDate} onChange={e => { setHistoryDate(e.target.value); resetHistory(); }} className={FIELD + " block appearance-none box-border"} /></label><button type="button" onClick={() => {setHistoryDate("");setHistoryQuery("");setHistoryType("all");resetHistory();}} className="mt-2 min-h-10 text-sm font-medium underline">Limpiar filtros</button></div>}
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--p-muted)]">
            <span aria-live="polite">{historyReady && !historyError && `${total} documentos`}</span>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <label className="flex items-center gap-2.5 font-medium">
                <span>Por página</span>
                <span className="relative inline-flex shrink-0 rounded-xl bg-[var(--p-surface)] ring-1 ring-[var(--p-line)] transition hover:ring-[var(--p-brand)]">
                  <select
                    value={pageSize}
                    onChange={e => { setPageSize(Number(e.target.value)); setPage(1); }}
                    className="min-h-11 w-20 cursor-pointer appearance-none bg-transparent! py-0 pl-3.5 pr-9 text-base font-semibold tabular-nums text-[var(--p-ink)]"
                  >
                    {[10, 20, 30, 40, 50].map(size => <option key={size} value={size}>{size}</option>)}
                  </select>
                  <ChevronDown aria-hidden="true" size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--p-brand)]" />
                </span>
              </label>
              {(history.length > 0 || selecting) && <button type="button" onClick={() => { setSelecting(v => !v); setSelected([]); }} className="min-h-11 font-semibold text-[var(--p-ink)]">{selecting ? "Cancelar selección" : "Seleccionar"}</button>}
            </div>
          </div>
          {selecting && <div className="flex flex-wrap items-center gap-2">
            {history.length > 0 && <button type="button" className="min-h-11 rounded-full border border-[var(--p-line)] px-3 text-sm" onClick={() => setSelected(old => allOnPageSelected ? old.filter(row => !history.some(item => item.id === row.id)) : [...old, ...history.filter(row => !selectedIds.has(row.id))])}>
              {allOnPageSelected ? "Deseleccionar esta página" : "Seleccionar esta página"}
            </button>}
            {selected.length > 0 && <button type="button" onClick={() => printSummary(selected)} className="min-h-11 rounded-full bg-[var(--p-brand)] px-4 text-sm font-semibold text-white">Imprimir resumen ({selected.length})</button>}
            {selected.length > 0 && <button type="button" onClick={() => exportSummary(selected)} className="min-h-11 rounded-full border border-[var(--p-line)] px-4 text-sm font-semibold">Exportar CSV</button>}
          </div>}
        </div>
        {!historyReady ? (
          <p className="px-5 py-6 text-sm text-[var(--p-muted)]">Cargando…</p>
        ) : historyError ? (
          <p role="alert" className="px-5 py-6 text-sm">{historyError}</p>
        ) : !history.length ? (
          <div className="flex flex-col items-center px-6 pb-12 pt-8 text-center"><div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-[var(--p-bg)] text-[var(--p-muted)]"><svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/></svg></div><p className="font-semibold">{historyQuery || historyDate || historyType !== "all" ? "Sin resultados" : "Todavía no hay documentos"}</p><p className="mt-1 max-w-xs text-sm text-[var(--p-muted)]">{historyQuery || historyDate || historyType !== "all" ? "Prueba con otros filtros o términos de búsqueda." : "Los tickets y facturas emitidos aparecerán aquí automáticamente."}</p></div>
        ) : (
          <ul className="divide-y divide-[var(--p-line)] border-t border-[var(--p-line)]">
            {history.map((r) => {
              const rowClass = "flex min-w-0 flex-1 min-h-14 items-center gap-3 px-4 py-2.5 text-left hover:bg-black/[0.02] sm:px-5";
              const content = <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{r.invoiceType === "F2" ? "Ticket" : r.recipientName || documentLabel(r.invoiceType)}</span>
                  <span className="block truncate text-xs text-[var(--p-muted)]">
                    {r.numSerie} · {documentLabel(r.invoiceType)} · {String(r.issueDate).slice(0, 10)}{r.recipientNif ? ` · NIF ${r.recipientNif}` : ""}{r.aeatStatus ? ` · ${r.aeatStatus}` : ""}
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">{euros(r.totalCents)}</span>
              </>;
              return <li key={r.id} className={selecting ? "flex items-center pl-4" : "flex items-center"}>
                {selecting && <input type="checkbox" className="h-5 w-5 shrink-0" aria-label={`Seleccionar ${r.numSerie}`} checked={selectedIds.has(r.id)} onChange={e => setSelected(old => e.target.checked ? [...old, r] : old.filter(row => row.id !== r.id))} />}
                {r.invoiceType === "F2" && r.orderId ? (
                  <button type="button" className={rowClass} onClick={() => printer.showIssuedTicket(r.orderId, r.saleTicket ? null : r.id, r.numSerie)}>{content}</button>
                ) : <Link href={`/admin/${tenant}/factura/${r.id}`} className={rowClass}>{content}</Link>}
              </li>;
            })}
          </ul>
        )}
        {pageCount > 1 && (
          <nav aria-label="Paginación de documentos" className="flex items-center justify-end gap-3 border-t border-[var(--p-line)] px-4 py-2 sm:px-5">
            <span aria-live="polite" className="text-sm tabular-nums text-[var(--p-muted)]">Página {page} de {pageCount}</span>
            <div className="flex gap-1">
              <button type="button" aria-label="Página anterior" title="Página anterior" disabled={!historyReady || page <= 1} onClick={() => setPage(current => current - 1)} className={pageButtonClass}>
                <ChevronLeft aria-hidden="true" size={18} />
              </button>
              <button type="button" aria-label="Página siguiente" title="Página siguiente" disabled={!historyReady || page >= pageCount} onClick={() => setPage(current => current + 1)} className={pageButtonClass}>
                <ChevronRight aria-hidden="true" size={18} />
              </button>
            </div>
          </nav>
        )}
      </section>
      </>}
      {printer.node}
    </div>
  );
}
