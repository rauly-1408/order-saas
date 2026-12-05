"use client";

import { useState } from "react";
import { Check, ShoppingBag, Sparkles } from "lucide-react";
import NoraSelect from "@/app/components/NoraSelect";
import type { DrinkChannel, DrinkRule } from "@/app/lib/drinkSuggestion";

type Store = { id: string; name: string; rule: DrinkRule | null };
type Category = { id: string; name: string; products: { id: string; name: string }[] };
const EMPTY: DrinkRule = { enabled: false, eligibleCategoryId: "", drinkCategoryId: "", productId: "", channels: ["TAKEAWAY", "DELIVERY"] };
const channels = [["TAKEAWAY", "Recogida"], ["DELIVERY", "Domicilio"]] as const satisfies readonly [DrinkChannel, string][];
const field = "rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-3 text-sm";

export default function DrinkSuggestionSettings({ tenant, stores, categories }: { tenant: string; stores: Store[]; categories: Category[] }) {
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "");
  const [drafts, setDrafts] = useState<Record<string, DrinkRule>>(() => Object.fromEntries(stores.map(s => [s.id, s.rule ?? EMPTY])));
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const rule = drafts[storeId] ?? EMPTY;
  const trigger = categories.find(c => c.id === rule.eligibleCategoryId);
  const suggestedCategory = categories.find(c => c.id === rule.drinkCategoryId);
  const products = suggestedCategory?.products ?? [];
  const product = products.find(p => p.id === rule.productId);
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

  const ready = Boolean(trigger && suggestedCategory && product && rule.channels.length && trigger.id !== suggestedCategory.id);
  const localName = stores.find(store => store.id === storeId)?.name;

  return <section className="min-w-0 overflow-hidden rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)]">
    <header className="flex items-start gap-3 border-b border-[var(--p-line)] p-4 sm:p-5">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--p-brand-soft)] text-[var(--p-brand)]"><ShoppingBag size={21} aria-hidden /></span>
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Sugerencia en el carrito</h2>
        <p className="mt-1 text-sm text-[var(--p-muted)]">Recomienda un producto antes de que el cliente pase al pago.</p>
      </div>
    </header>
    {!stores.length ? <p className="p-5 text-sm">Añade un local para configurar la regla.</p> : (
      <form onSubmit={save}>
        <fieldset disabled={saving} className="grid min-w-0 gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="min-w-0 space-y-5">
            <section aria-labelledby="suggestion-trigger" className="space-y-2">
              <h3 id="suggestion-trigger" className="font-semibold">Cuándo sugerir</h3>
              <label className="block min-w-0 text-sm font-medium">Si el carrito incluye un producto de
                <NoraSelect aria-label="Si el carrito incluye un producto de" className={`${field} mt-1`} disabled={saving} value={rule.eligibleCategoryId} onChange={e => {
                  const value = e.target.value;
                  change({ eligibleCategoryId: value, ...(value === rule.drinkCategoryId ? { drinkCategoryId: "", productId: "" } : {}) });
                }}>
                  <option value="">Elige una categoría del carrito</option>
                  {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </NoraSelect>
              </label>
            </section>
            <section aria-labelledby="suggestion-product" className="space-y-2 border-t border-[var(--p-line)] pt-4">
              <h3 id="suggestion-product" className="font-semibold">Qué sugerir</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="min-w-0 text-sm font-medium">Categoría sugerida
                  <NoraSelect aria-label="Categoría sugerida" className={`${field} mt-1`} disabled={saving} value={rule.drinkCategoryId} onChange={e => change({ drinkCategoryId: e.target.value, productId: "" })}>
                    <option value="">Elige una categoría</option>
                    {categories.filter(c => c.id !== rule.eligibleCategoryId).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </NoraSelect>
                </label>
                <label className="min-w-0 text-sm font-medium">Producto recomendado
                  <NoraSelect aria-label="Producto recomendado" className={`${field} mt-1`} disabled={saving || !products.length} value={rule.productId} onChange={e => change({ productId: e.target.value })}>
                    <option value="">{!suggestedCategory ? "Elige primero la categoría" : products.length ? "Elige un producto" : "No hay productos disponibles"}</option>
                    {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </NoraSelect>
                </label>
              </div>
            </section>
            <section aria-labelledby="suggestion-channels" className="space-y-3 border-t border-[var(--p-line)] pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 id="suggestion-channels" className="font-semibold">Dónde aparece</h3>
                {stores.length === 1 && <span className="break-words text-sm text-[var(--p-muted)]">{localName}</span>}
              </div>
              {stores.length > 1 && <label className="block min-w-0 text-sm font-medium">Local
                <NoraSelect aria-label="Local" className={`${field} mt-1`} disabled={saving} value={storeId} onChange={e => { setStoreId(e.target.value); setResult(null); }}>
                  {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </NoraSelect>
              </label>}
              <fieldset className="min-w-0">
                <legend className="sr-only">Canales</legend>
                <div className="grid grid-cols-2 gap-2">
                  {channels.map(([channel, label]) => {
                    const selected = rule.channels.includes(channel);
                    return <label key={channel} className={`relative flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border px-2 text-sm font-medium focus-within:ring-2 focus-within:ring-[var(--p-brand)] ${selected ? "border-[var(--p-brand)] bg-[var(--p-brand-soft)] text-[var(--p-brand)]" : "border-[var(--p-line)]"}`}>
                      <input className="sr-only" type="checkbox" checked={selected} onChange={e => change({
                        channels: e.target.checked ? [...rule.channels, channel] : rule.channels.filter(item => item !== channel),
                      })} />
                      {selected && <Check size={16} aria-hidden className="shrink-0" />}{label}
                    </label>;
                  })}
                </div>
              </fieldset>
            </section>
          </div>
          <aside className="min-w-0 self-start rounded-2xl border border-[var(--p-line)] bg-[var(--p-bg)] p-4 sm:p-5" aria-labelledby="suggestion-summary">
            <div className="flex items-center gap-2">
              <Sparkles aria-hidden size={18} className="shrink-0 text-[var(--p-brand)]" />
              <h3 id="suggestion-summary" className="font-semibold">Así funciona tu regla</h3>
            </div>
            <div className="mt-3 space-y-3 break-words rounded-xl bg-[var(--p-surface)] p-3 text-sm">
              {ready ? <>
                <p>Si hay un producto de <strong>{trigger?.name}</strong> y ninguno de <strong>{suggestedCategory?.name}</strong>, se sugerirá <strong>{product?.name}</strong>.</p>
                <p className="text-[var(--p-muted)]">{channels.filter(([channel]) => rule.channels.includes(channel)).map(([, label]) => label).join(" y ")}</p>
              </> : <p className="text-[var(--p-muted)]">Elige las categorías, el producto y al menos un canal para ver la regla completa.</p>}
            </div>
            <label className="mt-4 flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-medium">
              Activar al guardar
              <input type="checkbox" role="switch" checked={rule.enabled} onChange={e => change({ enabled: e.target.checked })} className="peer sr-only" />
              <span aria-hidden className="relative h-6 w-11 shrink-0 rounded-full bg-[var(--p-muted)] transition-colors after:absolute after:left-1 after:top-1 after:size-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-[var(--p-brand)] peer-checked:after:translate-x-5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--p-brand)]" />
            </label>
          </aside>
        </fieldset>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--p-line)] p-4 sm:px-5">
          <div className="min-w-0 grow text-sm text-[var(--p-muted)]">
            {result ? <p role={result.ok ? "status" : "alert"} className={result.ok ? "text-[var(--p-brand)]" : "text-[var(--p-accent)]"}>{result.message}</p>
              : rule.enabled && !ready ? "Completa la regla para activarla." : null}
          </div>
          <button type="submit" disabled={saving || (rule.enabled && !ready)} className="min-h-11 w-full rounded-full bg-[var(--p-brand)] px-5 text-sm font-semibold text-[var(--p-on-brand)] disabled:opacity-50 sm:w-auto">
            {saving ? "Guardando…" : "Guardar regla"}
          </button>
        </footer>
      </form>
    )}
  </section>;
}
