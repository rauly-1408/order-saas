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

  return <section className="mx-auto mt-6 max-w-3xl rounded-2xl bg-[var(--p-surface)] p-5 sm:p-6">
    <h2 className="text-xl font-semibold">Sugerir una bebida</h2>
    <p className="mt-1 text-sm text-[var(--p-muted)]">En el resumen de recogida y domicilio, cuando el carrito tenga un producto elegible y todavía no incluya bebida.</p>
    {!stores.length ? <p className="mt-4 text-sm">Añade un local para configurar la regla.</p> : (
      <form className="mt-5 space-y-4" onSubmit={save}>
        <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
          <label className="min-w-0 text-sm">Local
            <NoraSelect aria-label="Local" className={field} disabled={saving} value={storeId} onChange={e => { setStoreId(e.target.value); setResult(null); }}>
              {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </NoraSelect>
          </label>
          <label className="flex min-h-11 items-center gap-2 self-end text-sm">
            <input type="checkbox" checked={rule.enabled} onChange={e => change({ enabled: e.target.checked })} /> Activar en este local
          </label>
          <label className="min-w-0 text-sm">Categoría elegible
            <NoraSelect aria-label="Categoría elegible" className={field} disabled={saving} value={rule.eligibleCategoryId} onChange={e => change({ eligibleCategoryId: e.target.value })}>
              <option value="">Elige una categoría</option>
              {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </NoraSelect>
          </label>
          <label className="min-w-0 text-sm">Categoría de bebidas
            <NoraSelect aria-label="Categoría de bebidas" className={field} disabled={saving} value={rule.drinkCategoryId} onChange={e => change({ drinkCategoryId: e.target.value, productId: "" })}>
              <option value="">Elige una categoría</option>
              {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </NoraSelect>
          </label>
          <label className="min-w-0 text-sm">Bebida recomendada
            <NoraSelect aria-label="Bebida recomendada" className={field} disabled={saving || !products.length} value={rule.productId} onChange={e => change({ productId: e.target.value })}>
              <option value="">Elige una bebida</option>
              {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </NoraSelect>
          </label>
          <fieldset className="space-y-1">
            <legend className="text-sm">Canales</legend>
            {([["TAKEAWAY", "Recogida"], ["DELIVERY", "Domicilio"]] as [DrinkChannel, string][]).map(([channel, label]) => (
              <label key={channel} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={rule.channels.includes(channel)} onChange={e => change({
                  channels: e.target.checked ? [...rule.channels, channel] : rule.channels.filter(item => item !== channel),
                })} /> {label}
              </label>
            ))}
          </fieldset>
        </fieldset>
        <button type="submit" disabled={saving || (rule.enabled && (!rule.channels.length || !rule.eligibleCategoryId || !rule.productId || rule.eligibleCategoryId === rule.drinkCategoryId))} className="min-h-11 rounded-full bg-[var(--p-brand)] px-5 text-sm font-semibold text-white disabled:opacity-50">
          {saving ? "Guardando…" : "Guardar regla"}
        </button>
        {result && <p role={result.ok ? "status" : "alert"} className="text-sm">{result.message}</p>}
      </form>
    )}
  </section>;
}
