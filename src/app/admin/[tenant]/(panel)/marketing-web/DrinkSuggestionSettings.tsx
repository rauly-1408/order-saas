"use client";

import { useState } from "react";
import NoraSelect from "@/app/components/NoraSelect";
import type { DrinkChannel, DrinkRule } from "@/app/lib/drinkSuggestion";

type Store = { id: string; name: string; rule: DrinkRule | null };
type Category = { id: string; name: string; products: { id: string; name: string }[] };
const EMPTY: DrinkRule = { enabled: false, eligibleCategoryId: "", drinkCategoryId: "", productId: "", channels: ["TAKEAWAY", "DELIVERY"] };
const field = "rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-3 text-sm";

export default function DrinkSuggestionSettings({ tenant, stores, categories }: { tenant: string; stores: Store[]; categories: Category[] }) {
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "");
  const [drafts, setDrafts] = useState<Record<string, DrinkRule>>(() => Object.fromEntries(stores.map(s => [s.id, s.rule ?? EMPTY])));
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const rule = drafts[storeId] ?? EMPTY;
  const products = categories.find(c => c.id === rule.drinkCategoryId)?.products ?? [];
  function change(patch: Partial<DrinkRule>) {
    setResult(null);
    setDrafts(old => ({ ...old, [storeId]: { ...rule, ...patch } }));
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setResult(null);
    try {
      const complete = rule.eligibleCategoryId && rule.drinkCategoryId && rule.productId && rule.channels.length;
      const response = await fetch(`/api/admin/${tenant}/marketing-web/drink-suggestion`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId, rule: complete ? rule : null }),
      });
      const data = await response.json();
      setResult({ ok: response.ok, message: response.ok ? "Regla guardada" : data.error });
    } catch {
      setResult({ ok: false, message: "No se pudo guardar la regla" });
    } finally {
      setSaving(false);
    }
  }

  const ready = Boolean(rule.eligibleCategoryId && rule.drinkCategoryId && rule.productId && rule.channels.length && rule.eligibleCategoryId !== rule.drinkCategoryId);
  const localName = stores.find(store => store.id === storeId)?.name;

  return <section className="min-w-0 max-w-3xl rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)]">
    <header className="border-b border-[var(--p-line)] p-4 sm:px-5">
      <h2 className="text-lg font-semibold">Sugerir una bebida</h2>
      <p className="mt-1 text-sm text-[var(--p-muted)]">Recomienda una bebida en el resumen si el cliente ya eligió un producto de la categoría indicada y todavía no lleva bebida.</p>
    </header>
    {!stores.length ? <p className="p-5 text-sm">Añade un local para configurar la regla.</p> : (
      <form onSubmit={save}>
        <fieldset disabled={saving} className="min-w-0 space-y-5 p-4 sm:p-5">
          <div className="min-w-0 rounded-xl bg-[var(--p-bg)] p-3 sm:p-4">
            <h3 className="mb-3 text-sm font-semibold">Dónde aparece</h3>
            <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
              {stores.length > 1 ? <label className="min-w-0 text-sm font-medium">Local
                <NoraSelect aria-label="Local" className={`${field} mt-1`} disabled={saving} value={storeId} onChange={e => { setStoreId(e.target.value); setResult(null); }}>
                  {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </NoraSelect>
              </label> : <div className="min-w-0 text-sm"><p className="text-[var(--p-muted)]">Local</p><p className="mt-1 break-words font-semibold">{localName}</p></div>}
              <fieldset className="min-w-0">
                <legend className="text-sm font-medium">Canales</legend>
                <div className="mt-1 flex flex-wrap gap-2">
                  {([["TAKEAWAY", "Recogida"], ["DELIVERY", "Domicilio"]] as [DrinkChannel, string][]).map(([channel, label]) => (
                    <label key={channel} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-3 text-sm">
                      <input type="checkbox" checked={rule.channels.includes(channel)} onChange={e => change({
                        channels: e.target.checked ? [...rule.channels, channel] : rule.channels.filter(item => item !== channel),
                      })} /> {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </div>
          <div>
            <h3 className="mb-3 text-sm font-semibold">Cuándo y qué recomendar</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="min-w-0 text-sm font-medium">El carrito tiene un producto de
                <NoraSelect aria-label="El carrito tiene un producto de" className={`${field} mt-1`} disabled={saving} value={rule.eligibleCategoryId} onChange={e => change({ eligibleCategoryId: e.target.value })}>
                  <option value="">Elige una categoría, por ejemplo Molletes</option>
                  {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </NoraSelect>
              </label>
              <label className="min-w-0 text-sm font-medium">Categoría de bebidas
                <NoraSelect aria-label="Categoría de bebidas" className={`${field} mt-1`} disabled={saving} value={rule.drinkCategoryId} onChange={e => change({ drinkCategoryId: e.target.value, productId: "" })}>
                  <option value="">Elige otra categoría</option>
                  {categories.filter(c => c.id !== rule.eligibleCategoryId || c.id === rule.drinkCategoryId).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </NoraSelect>
              </label>
              <label className="min-w-0 text-sm font-medium sm:col-span-2">Bebida que se mostrará
                <NoraSelect aria-label="Bebida que se mostrará" className={`${field} mt-1`} disabled={saving || !products.length} value={rule.productId} onChange={e => change({ productId: e.target.value })}>
                  <option value="">{rule.drinkCategoryId ? "Elige un producto" : "Elige primero la categoría de bebidas"}</option>
                  {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </NoraSelect>
              </label>
            </div>
          </div>
          <label className="flex min-h-11 items-center gap-3 rounded-xl border border-[var(--p-line)] px-3 py-2 text-sm font-medium">
            <input type="checkbox" checked={rule.enabled} onChange={e => change({ enabled: e.target.checked })} /> Mostrar sugerencia en este local
          </label>
        </fieldset>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--p-line)] p-4 sm:px-5">
          <div className="grow text-sm text-[var(--p-muted)]">
            {result ? <p role={result.ok ? "status" : "alert"}>{result.message}</p>
              : rule.enabled && !ready ? "Elige las dos categorías, una bebida y al menos un canal." : rule.enabled ? "La sugerencia se activará al guardar." : "La sugerencia estará oculta al guardar."}
          </div>
          <button type="submit" disabled={saving || (rule.enabled && !ready)} className="min-h-11 w-full rounded-full bg-[var(--p-brand)] px-5 text-sm font-semibold text-[var(--p-on-brand)] disabled:opacity-50 sm:w-auto">
            {saving ? "Guardando…" : "Guardar regla"}
          </button>
        </footer>
      </form>
    )}
  </section>;
}
