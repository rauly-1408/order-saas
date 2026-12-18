"use client";
import NoraCheckmark from "@/app/components/NoraCheckmark";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, ShoppingBag, Sparkles, X } from "lucide-react";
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
  const triggers = rule.eligibleCategoryIds ?? (rule.eligibleCategoryId ? [rule.eligibleCategoryId] : []);
  const triggerNames = triggers.map(id => categories.find(c => c.id === id)?.name);
  const [candidate, setCandidate] = useState("");
  const productIds = rule.productIds ?? (rule.productId ? [rule.productId] : []);
  const availableProducts = categories.flatMap(category => category.products);
  const selectedProducts = productIds.map(id => availableProducts.find(product => product.id === id));
  function setProducts(ids: string[]) {
    setCandidate("");
    change({ productIds: ids });
  }
  function moveProduct(index: number, offset: number) {
    const next = [...productIds];
    const target = index + offset;
    [next[index], next[target]] = [next[target], next[index]];
    setProducts(next);
  }
  function change(patch: Partial<DrinkRule>) {
    setResult(null);
    setDrafts(old => ({ ...old, [storeId]: { ...rule, ...patch } }));
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setResult(null);
    try {
      const complete = ready;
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

  const ready = Boolean(triggers.length && triggerNames.every(Boolean) && productIds.length && selectedProducts.every(Boolean) && rule.channels.length);
  const localName = stores.find(store => store.id === storeId)?.name;

  return <section className="min-w-0 overflow-hidden rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)]">
    <header className="flex items-start gap-3 border-b border-[var(--p-line)] p-4 sm:p-5">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--p-brand-soft)] text-[var(--p-brand)]"><ShoppingBag size={21} aria-hidden /></span>
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Sugerencia en el carrito</h2>
        <p className="mt-1 text-sm text-[var(--p-muted)]">Recomienda productos de tu carta antes del pago.</p>
      </div>
    </header>
    {!stores.length ? <p className="p-5 text-sm">Añade un local para configurar la regla.</p> : (
      <form onSubmit={save}>
        <fieldset disabled={saving} className="grid min-w-0 gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="min-w-0 space-y-5">
            <section aria-labelledby="suggestion-trigger" className="space-y-2">
              <h3 id="suggestion-trigger" className="font-semibold">Cuándo sugerir</h3>
              <fieldset className="min-w-0">
                <legend className="mb-2 text-sm font-medium">Si el carrito incluye un producto de alguna de estas categorías</legend>
                <div className="flex flex-wrap gap-2">
                  {categories.map(category => <label key={category.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--p-line)] px-3 text-sm">
                    <input type="checkbox" checked={triggers.includes(category.id)} className="accent-[var(--p-brand)]" onChange={event => {
                      const next = event.target.checked ? [...triggers, category.id] : triggers.filter(id => id !== category.id);
                      change({ eligibleCategoryId: next[0] ?? "", eligibleCategoryIds: next, productIds });
                    }} />
                    {category.name}
                  </label>)}
                </div>
              </fieldset>
            </section>
            <section aria-labelledby="suggestion-product" className="space-y-2 border-t border-[var(--p-line)] pt-4">
              <h3 id="suggestion-product" className="font-semibold">Qué sugerir</h3>
              <div className="space-y-2">
                {productIds.length > 0 && <ol className="space-y-2">
                  {productIds.map((id, index) => {
                    const name = selectedProducts[index]?.name ?? "Producto fuera de carta";
                    return <li key={id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--p-line)] pl-3 text-sm">
                      <span className="min-w-0 break-words font-medium">{name}</span>
                      <div className="flex shrink-0">
                        <button type="button" disabled={index === 0} onClick={() => moveProduct(index, -1)} className="grid size-10 place-items-center disabled:opacity-30" aria-label={`Subir ${name}`}><ArrowUp size={16} aria-hidden /></button>
                        <button type="button" disabled={index === productIds.length - 1} onClick={() => moveProduct(index, 1)} className="grid size-10 place-items-center disabled:opacity-30" aria-label={`Bajar ${name}`}><ArrowDown size={16} aria-hidden /></button>
                        <button type="button" onClick={() => setProducts(productIds.filter(value => value !== id))} className="grid size-10 place-items-center" aria-label={`Quitar ${name}`}><X size={16} aria-hidden /></button>
                      </div>
                    </li>;
                  })}
                </ol>}
                {productIds.length < 8 && <div className="flex flex-wrap items-end gap-2">
                  <label className="block min-w-0 grow text-sm font-medium">Producto de la carta
                    <NoraSelect aria-label="Producto de la carta" className={`${field} mt-1`} disabled={saving} value={candidate} onChange={event => setCandidate(event.target.value)}>
                      <option value="">Elige un producto</option>
                      {categories.map(category => <optgroup key={category.id} label={category.name}>
                        {category.products.filter(item => !productIds.includes(item.id)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                      </optgroup>)}
                    </NoraSelect>
                  </label>
                  <button type="button" disabled={!candidate} onClick={() => setProducts([...productIds, candidate])} className="flex min-h-11 items-center gap-1 rounded-xl border border-[var(--p-line)] px-3 text-sm font-medium disabled:opacity-50"><Plus size={16} aria-hidden />Añadir producto</button>
                </div>}
              </div>
            </section>
            <section aria-labelledby="suggestion-channels" className="space-y-3 border-t border-[var(--p-line)] pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 id="suggestion-channels" className="font-semibold">Dónde aparece</h3>
                {stores.length === 1 && <span className="break-words text-sm text-[var(--p-muted)]">{localName}</span>}
              </div>
              {stores.length > 1 && <label className="block min-w-0 text-sm font-medium">Local
                <NoraSelect aria-label="Local" className={`${field} mt-1`} disabled={saving} value={storeId} onChange={e => { setStoreId(e.target.value); setCandidate(""); setResult(null); }}>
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
                      {selected && <NoraCheckmark size={16} className="shrink-0" />}{label}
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
                <p>Con un producto de <strong>{triggerNames.join(", ")}</strong> en el carrito, se mostrarán estas sugerencias si están disponibles y el cliente aún no las lleva.</p>
                <ul className="flex flex-wrap gap-2">{selectedProducts.map(item => <li key={item?.id} className="rounded-lg bg-[var(--p-bg)] px-2 py-1 font-medium">{item?.name}</li>)}</ul>
                <p className="text-[var(--p-muted)]">{channels.filter(([channel]) => rule.channels.includes(channel)).map(([, label]) => label).join(" y ")}</p>
              </> : <p className="text-[var(--p-muted)]">Elige categorías del carrito, al menos un producto y un canal para ver la regla completa.</p>}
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
