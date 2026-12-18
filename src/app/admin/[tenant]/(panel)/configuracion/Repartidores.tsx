"use client";

import { Plus } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import { toast } from "./ui";

type Rider = {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  active: boolean;
};

type RiderForm = { name: string; phone: string; notes: string };
const emptyForm: RiderForm = { name: "", phone: "", notes: "" };

function BikeIcon({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="18.5" cy="17.5" r="3.5" />
      <circle cx="5.5" cy="17.5" r="3.5" />
      <circle cx="15" cy="5" r="1" />
      <path d="M12 17.5V14l-3-3 4-3 2 3h2" />
    </svg>
  );
}

const inputClass = "w-full rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-3 py-2.5 text-sm text-[var(--p-ink)] outline-none focus:border-[var(--p-brand)]";
const addButtonClass = "p-press inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--p-brand)] px-4 py-2 text-sm font-semibold text-white sm:w-auto";
const buttonClass = "p-press inline-flex h-9 items-center justify-center rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-3 text-sm font-medium disabled:opacity-50";

export default function Repartidores({ tenant }: { tenant: string }) {
  const titleId = useId();
  const api = `/api/admin/${tenant}/repartidores`;
  const [riders, setRiders] = useState<Rider[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<RiderForm>(emptyForm);
  const [accessCode, setAccessCode] = useState<{ name: string; code: string } | null>(null);
  const [generatingCode, setGeneratingCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(api, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as { couriers?: Rider[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? "No se pudieron cargar los repartidores");
      setRiders(Array.isArray(json.couriers) ? json.couriers : []);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  function retryLoad() {
    setLoading(true);
    setLoadError(false);
    void load();
  }

  function startCreate() {
    setEditingId(null);
    setForm(emptyForm);
    setFormOpen(true);
  }

  function startEdit(rider: Rider) {
    setEditingId(rider.id);
    setForm({ name: rider.name, phone: rider.phone ?? "", notes: rider.notes ?? "" });
    setFormOpen(true);
  }

  async function save() {
    if (!form.name.trim()) {
      toast("Introduce el nombre del repartidor", false);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(editingId ? `${api}/${editingId}` : api, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = (await res.json().catch(() => ({}))) as { courier?: Rider; error?: string };
      if (!res.ok || !json.courier) throw new Error(json.error ?? "No se pudo guardar el repartidor");
      setRiders((current) => editingId
        ? current.map((r) => r.id === editingId ? json.courier! : r)
        : [...current, json.courier!].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "es")));
      setFormOpen(false);
      setForm(emptyForm);
      setEditingId(null);
      toast(editingId ? "Repartidor actualizado" : "Repartidor agregado");
    } catch (error) {
      toast(error instanceof Error ? error.message : "No se pudo guardar el repartidor", false);
    } finally {
      setSaving(false);
    }
  }

  async function generateAccessCode(rider: Rider) {
    if (!window.confirm(`Generar un nuevo código para ${rider.name}? El código anterior dejará de funcionar.`)) return;
    setGeneratingCode(rider.id);
    try {
      const res = await fetch(`${api}/${rider.id}/codigo`, { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
      if (!res.ok || !json.code) throw new Error(json.error ?? "No se pudo generar el código");
      setAccessCode({ name: rider.name, code: json.code });
    } catch (error) {
      toast(error instanceof Error ? error.message : "No se pudo generar el código", false);
    } finally {
      setGeneratingCode(null);
    }
  }

  async function setActive(rider: Rider, active: boolean) {
    const action = active ? "reactivar" : "dar de baja";
    if (!window.confirm(`¿Quieres ${action} a ${rider.name}?`)) return;
    try {
      const res = await fetch(`${api}/${rider.id}`, {
        method: active ? "PATCH" : "DELETE",
        ...(active ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active: true }) } : {}),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? `No se pudo ${action} el repartidor`);
      setRiders((current) => current.map((r) => r.id === rider.id ? { ...r, active } : r)
        .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "es")));
      toast(active ? "Repartidor reactivado" : "Repartidor dado de baja");
    } catch (error) {
      toast(error instanceof Error ? error.message : `No se pudo ${action} el repartidor`, false);
    }
  }

  const activeCount = riders.filter((r) => r.active).length;

  return (
    <section aria-labelledby={titleId} className="rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-4 md:col-span-2 md:p-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 id={titleId} className="text-lg font-semibold leading-6 text-[var(--p-ink)]">Repartidores</h3>
            {!loading && !loadError && riders.length > 0 && (
              <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium tabular-nums ${activeCount ? "bg-[var(--p-brand-soft)] text-[var(--p-brand-strong)]" : "bg-[var(--p-bg)] text-[var(--p-muted)]"}`}>
                {activeCount} {activeCount === 1 ? "activo" : "activos"}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-[var(--p-muted)]">Gestiona tu equipo de reparto a domicilio.</p>
        </div>
        {!loading && !loadError && riders.length > 0 && !formOpen && (
          <button type="button" onClick={startCreate} className={`${addButtonClass} shrink-0`}>
            <Plus aria-hidden="true" size={16} className="shrink-0" />
            Añadir repartidor
          </button>
        )}
      </header>

      {formOpen && (
        <div className="mt-5 rounded-xl border border-[var(--p-line)] bg-[var(--p-bg)] p-4">
          <h4 className="mb-3 text-sm font-semibold text-[var(--p-ink)]">{editingId ? "Editar repartidor" : "Nuevo repartidor"}</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-[var(--p-muted)]">Nombre *
              <input autoFocus maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nombre y apellido" className={`${inputClass} mt-1.5`} />
            </label>
            <label className="text-xs font-medium text-[var(--p-muted)]">Teléfono
              <input maxLength={30} type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="600 000 000" className={`${inputClass} mt-1.5`} />
            </label>
            <label className="text-xs font-medium text-[var(--p-muted)] sm:col-span-2">Notas (opcional)
              <textarea maxLength={500} rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Información interna…" className={`${inputClass} mt-1.5 resize-y`} />
            </label>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" disabled={saving} onClick={() => setFormOpen(false)} className={buttonClass}>Cancelar</button>
            <button type="button" disabled={saving} onClick={() => void save()} className="p-press inline-flex h-9 items-center justify-center rounded-xl bg-[var(--p-brand)] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Guardando…" : editingId ? "Guardar cambios" : "Guardar repartidor"}</button>
          </div>
        </div>
      )}

      <div className={formOpen && !riders.length ? "" : "mt-4"}>
        {loading ? (
          <p role="status" className="rounded-xl bg-[var(--p-bg)] p-3 text-sm text-[var(--p-muted)]">Cargando repartidores…</p>
        ) : loadError ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-[var(--p-bg)] p-3">
            <p role="alert" className="text-sm text-[var(--p-ink)]">No se pudieron cargar los repartidores.</p>
            <button type="button" onClick={retryLoad} className={buttonClass}>Reintentar</button>
          </div>
        ) : riders.length === 0 ? (
          formOpen ? null : (
            <div className="grid gap-3 rounded-xl bg-[var(--p-bg)] p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-4">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--p-brand-soft)] text-[var(--p-brand)]">
                  <BikeIcon className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--p-ink)]">Aún no hay repartidores</p>
                  <p className="mt-0.5 text-sm text-[var(--p-muted)]">Añade uno para asignarle pedidos y darle un código de acceso.</p>
                </div>
              </div>
              <button type="button" onClick={startCreate} className={addButtonClass}>
                <Plus aria-hidden="true" size={16} className="shrink-0" />
                Añadir repartidor
              </button>
            </div>
          )
        ) : (
          <ul className="divide-y divide-[var(--p-line)]">
            {riders.map((rider) => (
              <li key={rider.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-[var(--p-ink)]">{rider.name}</p>
                    <span className={rider.active ? "rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700" : "rounded-full bg-[var(--p-bg)] px-2 py-0.5 text-xs font-medium text-[var(--p-muted)]"}>{rider.active ? "Activo" : "Inactivo"}</span>
                  </div>
                  {rider.phone && <p className="mt-1 text-sm text-[var(--p-muted)]">{rider.phone}</p>}
                  {rider.notes && <p className="mt-1 whitespace-pre-wrap text-xs text-[var(--p-muted)]">{rider.notes}</p>}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {rider.active && <button type="button" disabled={generatingCode === rider.id} onClick={() => void generateAccessCode(rider)} className={buttonClass}>{generatingCode === rider.id ? "Generando…" : "Código de acceso"}</button>}
                  <button type="button" onClick={() => startEdit(rider)} className={buttonClass}>Editar</button>
                  <button type="button" onClick={() => void setActive(rider, !rider.active)} className={buttonClass}>{rider.active ? "Dar de baja" : "Reactivar"}</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!loading && !loadError && riders.length > 0 && (
        <p className="mt-2 border-t border-[var(--p-line)] pt-3 text-xs text-[var(--p-muted)]">
          Los repartidores inactivos se conservan en el historial y pueden reactivarse.
        </p>
      )}

      {accessCode && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="rider-code-title">
          <style>{`@media print { body * { visibility: hidden !important; } [data-rider-print], [data-rider-print] * { visibility: visible !important; } [data-rider-print] { position: fixed; inset: 0; display: grid; place-content: center; background: white; color: black; } }`}</style>
          <div data-rider-print className="w-full max-w-sm rounded-2xl bg-[var(--p-surface)] p-6 shadow-2xl">
            <div className="print:hidden">
              <h4 id="rider-code-title" className="text-lg font-bold text-[var(--p-ink)]">Código de acceso generado</h4>
              <p className="mt-1 text-sm text-[var(--p-muted)]">Entrégaselo a {accessCode.name}. Por seguridad, solo se muestra ahora; si lo pierdes tendrás que generar otro.</p>
            </div>
            <div className="my-6 rounded-xl border border-dashed border-[var(--p-line)] p-5 text-center">
              <p className="text-xs font-semibold uppercase tracking-widest text-[var(--p-muted)]">{accessCode.name}</p>
              <p className="mt-2 font-mono text-3xl font-bold tracking-[0.25em] text-[var(--p-ink)]">{accessCode.code}</p>
              <p className="mt-3 text-xs text-[var(--p-muted)]">Acceso: /repartidor/{tenant}</p>
            </div>
            <div className="flex justify-end gap-2 print:hidden">
              <button type="button" onClick={() => setAccessCode(null)} className={buttonClass}>Cerrar</button>
              <button type="button" onClick={() => window.print()} className="p-press inline-flex h-9 items-center justify-center rounded-xl bg-[var(--p-brand)] px-4 text-sm font-semibold text-white">Imprimir código</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
