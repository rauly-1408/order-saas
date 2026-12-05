"use client";

import { useState } from "react";
import { promotionConditions, promotionLabel, WEEKDAY_SHORT, PROMOTION_CHANNELS, type PromotionChannel, type PromotionRule } from "@/app/lib/promotions";
import { card, euros, ghostBtn, input, label, primaryBtn, type Overview, type PromotionRow } from "./types";

// Promociones automáticas: se aplican solas en el checkout, sin código, y se
// anuncian en la carta. No se acumulan entre sí ni con un cupón: gana la que más ahorra.

type Form = {
  id: string | null;
  flashMinutes?: 30 | 60 | 120;
  name: string;
  kind: PromotionRow["kind"];
  value: string;
  minOrder: string;
  weekdays: number[];
  allDay: boolean;
  startTime: string;
  endTime: string;
  channel: "" | "DELIVERY" | "TAKEAWAY";
  salesChannels?: PromotionChannel[];
  firstOrderOnly: boolean;
  startsAt: string;
  endsAt: string;
  productIds: string[];
};

const EMPTY: Form = { id: null, name: "", kind: "ORDER_PERCENT", value: "10", minOrder: "", weekdays: [], allDay: true, startTime: "20:00", endTime: "23:00", channel: "", firstOrderOnly: false, startsAt: "", endsAt: "", productIds: [] };

// Ideas de partida en un clic.
const IDEAS: { title: string; form: Partial<Form> }[] = [
  { title: "Bienvenida: 10 % en el primer pedido", form: { name: "Bienvenida", kind: "ORDER_PERCENT", value: "10", firstOrderOnly: true } },
  { title: "Envío gratis desde 25 €", form: { name: "Envío gratis", kind: "FREE_DELIVERY", minOrder: "25", channel: "DELIVERY" } },
  { title: "Martes −15 % para recoger", form: { name: "Martes de recogida", kind: "ORDER_PERCENT", value: "15", weekdays: [2], channel: "TAKEAWAY" } },
];

const KINDS: { key: PromotionRow["kind"]; label: string }[] = [
  { key: "ORDER_PERCENT", label: "% de descuento" },
  { key: "ORDER_FIXED", label: "€ de descuento" },
  { key: "FREE_DELIVERY", label: "Envío gratis" },
  { key: "SECOND_UNIT_PERCENT", label: "Descuento en segunda unidad" },
];

const toCents = (v: string) => Math.round(Number(v.replace(",", ".")) * 100);
const dateInput = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

function toForm(p: PromotionRow): Form {
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    value: p.kind === "ORDER_FIXED" ? String(p.value / 100).replace(".", ",") : String(p.value),
    minOrder: p.minOrderCents ? String(p.minOrderCents / 100).replace(".", ",") : "",
    weekdays: p.weekdays,
    allDay: !p.startTime,
    startTime: p.startTime ?? "20:00",
    endTime: p.endTime ?? "23:00",
    channel: p.channel ?? "",
    salesChannels: (p as PromotionRule).salesChannels?.length ? (p as PromotionRule).salesChannels : undefined,
    firstOrderOnly: p.firstOrderOnly,
    startsAt: dateInput(p.startsAt),
    endsAt: dateInput(p.endsAt),
    productIds: p.productIds ?? [],
  };
}

function status(p: PromotionRow): { text: string; cls: string } {
  if (!p.active) return { text: "Pausada", cls: "bg-black/[0.04] text-[var(--p-faint)]" };
  if (p.endsAt && new Date(p.endsAt) < new Date()) return { text: "Terminada", cls: "bg-black/[0.04] text-[var(--p-faint)]" };
  if (p.startsAt && new Date(p.startsAt) > new Date()) return { text: "Programada", cls: "bg-sky-50 text-sky-700" };
  return { text: "Activa", cls: "bg-emerald-50 text-emerald-700" };
}

export default function Promociones({ data, api, onSaved }: { data: Overview; api: string; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState("benefit");
  const [filter, setFilter] = useState("Todas");
  const [search, setSearch] = useState("");
  const steps = form?.kind === "SECOND_UNIT_PERCENT" ? ["benefit","products","conditions","review"] : ["benefit","conditions","review"];
  const names: Record<string,string> = {benefit:"Beneficio",products:"Productos",conditions:"Condiciones",review:"Revisión"};
  const index = steps.indexOf(step);
  function openForm(next: Form) { setError(""); setStep("benefit"); setForm(next); window.scrollTo({top:0}); }
  function closeForm() { if (saving) return; if (form && JSON.stringify(form) !== JSON.stringify(form.id ? (data.promotions.find(p=>p.id===form.id) ? toForm(data.promotions.find(p=>p.id===form.id)!) : EMPTY) : EMPTY) && !window.confirm("¿Salir sin guardar los cambios?")) return; setForm(null); setError(""); }
  function advance() {
    if (step === "benefit" && (!form?.name.trim() || (form.kind !== "FREE_DELIVERY" && (!(Number(form.value.replace(",", ".")) > 0) || (form.kind !== "ORDER_FIXED" && Number(form.value) > 100))))) { setError("Introduce un nombre y un descuento válido."); return; }
    if (step === "conditions" && form?.salesChannels?.length === 0) { setError("Selecciona al menos un canal."); return; }
    setError(""); setStep(steps[index+1]); window.scrollTo({top:0});
  }

  async function save() {
    if (!form) return;
    const original = data.promotions.find(p => p.id === form.id);
    setSaving(true);
    setError("");
    try {
      const res = await fetch(form.id ? `${api}/promotions/${form.id}` : `${api}/promotions`, {
        method: form.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          kind: form.kind,
          value: form.kind === "ORDER_PERCENT" || form.kind === "SECOND_UNIT_PERCENT" ? Number(form.value) : form.kind === "ORDER_FIXED" ? toCents(form.value) : 0,
          productIds: form.productIds,
          minOrderCents: form.minOrder ? toCents(form.minOrder) : 0,
          weekdays: form.weekdays,
          startTime: form.allDay ? null : form.startTime,
          endTime: form.allDay ? null : form.endTime,
          channel: form.channel || null,
          ...(form.salesChannels !== undefined ? { salesChannels: form.salesChannels } : {}),
          firstOrderOnly: form.firstOrderOnly,
          ...(form.flashMinutes ? { flashMinutes: form.flashMinutes } : {
            startsAt: original && dateInput(original.startsAt) === form.startsAt ? original.startsAt : form.startsAt || null,
            endsAt: original && dateInput(original.endsAt) === form.endsAt ? original.endsAt : form.endsAt || null,
          }),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "No se pudo guardar la promoción");
      await onSaved();
      setForm(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la promoción");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(p: PromotionRow) {
    const res = await fetch(`${api}/promotions/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active: !p.active }) });
    if (res.ok) await onSaved();
  }

  return (
    <div className="space-y-4">
      {!form && <p className="text-sm text-[var(--p-muted)]">
        Se aplican solas al pedir, sin código, y se anuncian en tu carta. No se acumulan: si hay varias o el cliente mete un cupón, se aplica la que más ahorra.
      </p>}

      {!form && (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <button onClick={() => { openForm(EMPTY); }} className={`${primaryBtn} min-h-11 w-full justify-center sm:w-auto`}>
            + Nueva promoción
          </button>
          <button type="button" onClick={() => openForm({ ...EMPTY, flashMinutes: 60, salesChannels: ["WEB_PICKUP", "WEB_DELIVERY"] })} className={`${ghostBtn} min-h-11 w-full justify-center sm:w-auto`}>
            + Oferta flash
          </button>
          {data.promotions.length === 0 &&
            IDEAS.map((idea) => (
              <button key={idea.title} onClick={() => { openForm({ ...EMPTY, ...idea.form }); }} className="p-press rounded-full border border-[var(--p-line)] px-3 py-1.5 text-xs font-medium hover:bg-black/[0.04]">
                {idea.title}
              </button>
            ))}
        </div>
      )}

      {form && (
        <div className={`${card} p-4 sm:p-6`}>
          <button onClick={closeForm} disabled={saving} className="mb-4 text-sm font-semibold text-[var(--p-brand)]">← Volver a promociones</button>
          <h3 className="mb-4 text-2xl font-semibold">{form.id ? "Editar promoción" : form.flashMinutes ? "Nueva oferta flash" : "Nueva promoción"}</h3>
          <nav aria-label="Pasos de la promoción" className="mb-5 grid gap-2" style={{gridTemplateColumns:"repeat("+steps.length+", minmax(0,1fr))"}}>{steps.map((s,i)=><button key={s} disabled={saving || i>index} onClick={()=>{setStep(s);setError("");}} aria-current={s===step?"step":undefined} className={"border-t-4 pt-2 text-xs font-semibold sm:text-sm "+(i<=index?"border-[var(--p-brand)] text-[var(--p-brand)]":"border-[var(--p-line)] text-[var(--p-muted)]")}>{i+1}. {names[s]}</button>)}</nav>
          <PromotionFields step={step} form={form} products={data.products} categories={data.categories} onChange={setForm} />
          {error && <p className="mt-3 text-sm text-[var(--p-accent)]">{error}</p>}
          <div className="sticky bottom-0 z-10 mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--p-line)] bg-[var(--p-surface)] py-4">
            <button onClick={closeForm} disabled={saving} className={ghostBtn}>Cancelar</button>{index>0 && <button disabled={saving} onClick={()=>{setStep(steps[index-1]);setError("");}} className={ghostBtn}>Anterior</button>}
            <button onClick={step==="review"?save:advance} disabled={saving} className={`${primaryBtn} min-h-12 justify-center`}>
              {saving ? "Guardando…" : step!=="review" ? "Siguiente →" : form.id ? "Guardar cambios" : "Crear promoción"}
            </button>

          </div>
        </div>
      )}

      {!form && data.promotions.length>0 && <><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[{n:"Activas",v:data.promotions.filter(p=>status(p).text==="Activa").length},{n:"Terminadas",v:data.promotions.filter(p=>status(p).text==="Terminada").length},{n:"Usos totales",v:data.promotions.reduce((a,p)=>a+p.uses,0)},{n:"Descuentos aplicados",v:euros(data.promotions.reduce((a,p)=>a+p.discountCents,0))}].map(k=><div key={k.n} className={card+" p-4"}><p className="text-xs text-[var(--p-muted)]">{k.n}</p><p className="mt-1 text-xl font-semibold">{k.v}</p></div>)}</div><input aria-label="Buscar promoción" placeholder="Buscar promoción…" value={search} onChange={e=>setSearch(e.target.value)} className={input}/><div className="flex flex-wrap gap-2">{["Todas","Activa","Programada","Pausada","Terminada"].map(s=><button key={s} aria-pressed={filter===s} onClick={()=>setFilter(s)} className={"rounded-full px-4 py-2 text-sm "+(filter===s?"bg-[var(--p-brand)] text-white":"bg-black/[0.05]")}>{s}</button>)}</div></>}
      {!form && (data.promotions.length === 0
        ? !form && <p className={`${card} p-10 text-center text-sm text-[var(--p-muted)]`}>Aún no tienes promociones. Empieza con una de las ideas de arriba.</p>
        : (
          <ul className={`${card} divide-y divide-[var(--p-line)] overflow-hidden`}>
            {data.promotions.filter(p=>(filter==="Todas"||status(p).text===filter)&&p.name.toLowerCase().includes(search.toLowerCase())).map((p) => {
              const st = status(p);
              const cond = promotionConditions(p as PromotionRule);
              return (
                <li key={p.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {p.name}
                      {p.name.toLowerCase() !== promotionLabel(p).toLowerCase() && <span className="font-normal text-[var(--p-muted)]"> · {promotionLabel(p)}</span>}
                    </p>
                    <p className="text-xs text-[var(--p-muted)]">{cond || "Siempre"}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:ml-auto">
                    <span className="text-xs text-[var(--p-muted)] tabular-nums">
                      {p.uses} {p.uses === 1 ? "uso" : "usos"}
                      {p.discountCents > 0 && ` · ${euros(p.discountCents)}`}
                    </span>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${st.cls}`}>{st.text}</span>
                  </div>
                  <div className="grid w-full grid-cols-2 gap-2 sm:w-auto sm:flex sm:shrink-0 sm:items-center">
                    <button onClick={() => { openForm(toForm(p)); }} className="p-press min-h-10 rounded-lg border border-[var(--p-line)] bg-[var(--p-surface)] px-4 py-2 text-sm font-medium text-[var(--p-text)] transition-colors hover:border-[var(--p-brand)] hover:text-[var(--p-brand)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--p-brand)]">
                      Editar
                    </button>
                    <button onClick={() => toggle(p)} className="p-press min-h-10 rounded-lg border border-[var(--p-line)] bg-[var(--p-brand-soft)] px-4 py-2 text-sm font-semibold text-[var(--p-brand)] transition-colors hover:border-[var(--p-brand)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--p-brand)]">
                      {p.active ? "Pausar" : "Activar"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ))}
    </div>
  );
}

function PromotionFields({ step, form, products, categories, onChange }: { step: string; form: Form; products: Overview["products"]; categories: Overview["categories"]; onChange: (f: Form) => void }) {
  const toggleDay = (d: number) => onChange({ ...form, weekdays: form.weekdays.includes(d) ? form.weekdays.filter((x) => x !== d) : [...form.weekdays, d] });
  const [pickerView, setPickerView] = useState<"category" | "list" | null>(null);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const availableCategories = categories.filter((category) => products.some((product) => product.categoryId === category.id && product.active));
  const selectedCategory = availableCategories.find((category) => category.id === activeCategoryId) ?? availableCategories[0] ?? null;
  const categoryProducts = selectedCategory ? products.filter((product) => product.categoryId === selectedCategory.id && product.active) : [];
  const selectedInCategory = categoryProducts.filter((product) => form.productIds.includes(product.id)).length;
  const toggleCategory = (categoryId: string, checked: boolean) => {
    const ids = products.filter((product) => product.categoryId === categoryId && product.active).map((product) => product.id);
    const nextIds = checked ? [...new Set([...form.productIds, ...ids])] : form.productIds.filter((id) => !ids.includes(id));
    onChange({ ...form, productIds: nextIds });
  };
  const toggleProduct = (productId: string, checked: boolean) => {
    onChange({ ...form, productIds: checked ? [...new Set([...form.productIds, productId])] : form.productIds.filter((id) => id !== productId) });
  };
  return (
    <div className="space-y-5">
      <section hidden={step!=="benefit"} className="gap-4 rounded-2xl border border-[var(--p-line)] p-4 sm:p-5" style={{display:step==="benefit"?"grid":"none"}}>
      <div className="sm:col-span-2"><h4 className="font-semibold">1. Define el beneficio</h4><p className="text-sm text-[var(--p-muted)]">Elige qué recibirá el cliente y cómo se anunciará.</p></div>
      <div>
        <label className={label}>Nombre (lo verán tus clientes)</label>
        <input value={form.name} onChange={(e) => onChange({ ...form, name: e.target.value })} placeholder="Martes de recogida" maxLength={60} className={input} />
      </div>
      <div>
        <label className={label}>Tipo de promoción</label>
        <div role="group" aria-label="Tipo de beneficio" className="grid grid-cols-2 gap-2 sm:max-w-2xl">
          {KINDS.map((k) => {
            const selected = form.kind === k.key;
            return (
              <button
                key={k.key}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange({ ...form, kind: k.key, value: k.key === "SECOND_UNIT_PERCENT" && form.kind !== "SECOND_UNIT_PERCENT" ? "50" : form.value })}
                className={`p-press flex min-h-12 w-full items-center justify-center rounded-xl border px-3 py-2 text-center text-sm font-medium leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--p-brand)] focus-visible:ring-offset-2 ${selected ? "border-[var(--p-brand)] bg-[var(--p-brand)] text-white shadow-sm" : "border-[var(--p-line)] bg-[var(--p-surface)] text-[var(--p-muted)] hover:border-[var(--p-brand)] hover:text-[var(--p-brand)]"}`}
              >
                <span>{k.label}<span className="mt-1 block text-xs font-normal opacity-80">{k.key === "ORDER_PERCENT" ? "Porcentaje sobre el pedido" : k.key === "ORDER_FIXED" ? "Importe fijo sobre el pedido" : k.key === "FREE_DELIVERY" ? "Sin coste de envío" : "Descuento por cada pareja de productos"}</span></span>
              </button>
            );
          })}
        </div>
      </div>
      {form.kind !== "FREE_DELIVERY" && (
        <div>
          <label className={label}>{form.kind === "ORDER_PERCENT" || form.kind === "SECOND_UNIT_PERCENT" ? "Descuento (%)" : "Descuento (€)"}</label>
          <input value={form.value} onChange={(e) => onChange({ ...form, value: e.target.value })} inputMode="decimal" className={input} />
        </div>
      )}
      </section>
      {step==="products" && form.kind === "SECOND_UNIT_PERCENT" && (
        <section className="rounded-2xl border border-[var(--p-line)] p-4 sm:p-5">
          <h4 className="font-semibold">2. Productos incluidos</h4>
          <p className="mb-2 text-xs text-[var(--p-muted)]">Se descuenta el porcentaje indicado en la segunda unidad y en cada pareja adicional (4.ª, 6.ª…).</p>
          <div className="overflow-hidden rounded-xl border border-[var(--p-line)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--p-line)] p-3 sm:p-4">
              <div>
                <h4 className="text-sm font-semibold">Selecciona los productos de la promoción</h4>
                <p className="mt-1 text-xs text-[var(--p-muted)]">Puedes cambiar de vista sin perder tu selección.</p>
              </div>
              <span className="rounded-full bg-black/[0.04] px-2.5 py-1 text-xs font-medium text-[var(--p-muted)]">{form.productIds.length} seleccionados</span>
            </div>
            <div className="grid grid-cols-2 gap-1 border-b border-[var(--p-line)] bg-black/[0.025] p-1.5" role="tablist" aria-label="Forma de seleccionar productos">
              <button type="button" aria-pressed={pickerView === "category"} onClick={() => setPickerView(pickerView === "category" ? null : "category")} className={`p-press rounded-lg border px-3 py-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--p-brand)] ${pickerView === "category" ? "border-[var(--p-brand)] bg-[var(--p-brand)] text-white shadow-sm" : "border-[var(--p-line)] bg-[var(--p-surface)] text-[var(--p-muted)] hover:border-[var(--p-brand)] hover:text-[var(--p-brand)]"}`}>
                Por categoría
              </button>
              <button type="button" aria-pressed={pickerView === "list"} onClick={() => setPickerView(pickerView === "list" ? null : "list")} className={`p-press rounded-lg border px-3 py-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--p-brand)] ${pickerView === "list" ? "border-[var(--p-brand)] bg-[var(--p-brand)] text-white shadow-sm" : "border-[var(--p-line)] bg-[var(--p-surface)] text-[var(--p-muted)] hover:border-[var(--p-brand)] hover:text-[var(--p-brand)]"}`}>
                Por lista
              </button>
            </div>

            {pickerView === "category" ? (
              <div role="tabpanel" className="grid min-h-[300px] sm:grid-cols-[minmax(180px,0.8fr)_minmax(0,1.5fr)]">
                <nav aria-label="Categorías" className="flex gap-2 overflow-x-auto border-b border-[var(--p-line)] p-3 sm:block sm:space-y-1 sm:overflow-y-auto sm:border-b-0 sm:border-r">
                  {availableCategories.map((category) => {
                    const items = products.filter((product) => product.categoryId === category.id && product.active);
                    if (items.length === 0) return null;
                    const count = items.filter((product) => form.productIds.includes(product.id)).length;
                    const active = selectedCategory?.id === category.id;
                    return (
                      <button key={category.id} type="button" onClick={() => setActiveCategoryId(category.id)} aria-pressed={active} className={`p-press flex shrink-0 items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm sm:w-full ${active ? "bg-[var(--p-brand)] text-white" : "border border-[var(--p-line)] text-[var(--p-text)] hover:border-[var(--p-brand)]"}`}>
                        <span className="max-w-40 truncate">{category.name}</span>
                        <span className={`shrink-0 text-xs tabular-nums ${active ? "text-white/80" : "text-[var(--p-muted)]"}`}>{count}/{items.length}</span>
                      </button>
                    );
                  })}
                  {availableCategories.length === 0 && <p className="px-2 py-3 text-sm text-[var(--p-muted)]">No hay categorías con productos activos.</p>}
                </nav>
                <div className="min-w-0 p-3 sm:p-4">
                  {selectedCategory ? (
                    <>
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h5 className="font-semibold">{selectedCategory.name}</h5>
                          <p className="text-xs text-[var(--p-muted)]">{categoryProducts.length} productos · {selectedInCategory} seleccionados</p>
                        </div>
                        <button type="button" onClick={() => toggleCategory(selectedCategory.id, selectedInCategory !== categoryProducts.length)} disabled={categoryProducts.length === 0} className="p-press rounded-lg border border-[var(--p-line)] px-3 py-2 text-xs font-semibold text-[var(--p-brand)] hover:border-[var(--p-brand)] disabled:opacity-50">
                          {selectedInCategory === categoryProducts.length ? "Quitar todos" : "Seleccionar todos"}
                        </button>
                      </div>
                      <div className="space-y-2">
                        {categoryProducts.map((product) => (
                          <label key={product.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-[var(--p-line)] px-3 py-3 text-sm hover:bg-black/[0.025]">
                            <input type="checkbox" checked={form.productIds.includes(product.id)} onChange={(e) => toggleProduct(product.id, e.target.checked)} className="h-4 w-4 shrink-0 accent-[var(--p-brand)]" />
                            <span className="min-w-0 flex-1">{product.name}</span>
                            <span className="text-xs text-[var(--p-muted)]">{form.productIds.includes(product.id) ? "Incluido" : "Añadir"}</span>
                          </label>
                        ))}
                        {categoryProducts.length === 0 && <p className="text-sm text-[var(--p-muted)]">Esta categoría no tiene productos activos.</p>}
                      </div>
                    </>
                  ) : <p className="text-sm text-[var(--p-muted)]">No hay categorías con productos activos.</p>}
                </div>
              </div>
            ) : pickerView === "list" ? (
              <div role="region" aria-label="Lista de productos" className="p-3 sm:p-4">
                <p className="mb-3 text-xs text-[var(--p-muted)]">Marcá uno o varios productos. Los cambios también se reflejan en la vista por categoría.</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {products.map((product) => (
                    <label key={product.id} className={`flex items-center gap-3 rounded-xl border border-[var(--p-line)] px-3 py-3 text-sm ${product.active ? "cursor-pointer hover:bg-black/[0.025]" : "opacity-50"}`}>
                      <input type="checkbox" checked={form.productIds.includes(product.id)} disabled={!product.active} onChange={(e) => toggleProduct(product.id, e.target.checked)} className="h-4 w-4 shrink-0 accent-[var(--p-brand)]" />
                      <span className="min-w-0 flex-1">{product.name}<span className="ml-1 text-xs text-[var(--p-muted)]">· {product.categoryName}{product.active ? "" : " · no disponible"}</span></span>
                    </label>
                  ))}
                </div>
                {products.length === 0 && <p className="text-sm text-[var(--p-muted)]">No hay productos disponibles para seleccionar.</p>}
              </div>
            ) : null}
          </div>
        </section>
      )}
      <section className="gap-4 rounded-2xl border border-[var(--p-line)] p-4 sm:grid-cols-2 sm:p-5" style={{display:step==="conditions"?"grid":"none"}}>
      <div className="sm:col-span-2"><h4 className="font-semibold">{form.kind === "SECOND_UNIT_PERCENT" ? "3" : "2"}. Condiciones y disponibilidad</h4><p className="text-sm text-[var(--p-muted)]">Define quién puede aprovechar la oferta y cuándo.</p></div>
      <div>
        <label className={label}>Pedido mínimo (€, opcional)</label>
        <input value={form.minOrder} onChange={(e) => onChange({ ...form, minOrder: e.target.value })} inputMode="decimal" placeholder="0" className={input} />
      </div>
      {!form.flashMinutes && <>
      <div className="sm:col-span-2">
        <label className={label}>Días de la semana</label>
        <p className="mb-2 text-xs text-[var(--p-muted)]">{form.weekdays.length === 0 ? "Disponible todos los días" : "Disponible los días seleccionados"}</p>
        <div className="flex flex-wrap gap-1.5">
          {WEEKDAY_SHORT.map((d, i) => (
            <button
              key={d}
              type="button"
              onClick={() => toggleDay(i + 1)}
              aria-pressed={form.weekdays.includes(i + 1)}
              className={`p-press h-9 w-9 rounded-full text-sm font-semibold ${form.weekdays.includes(i + 1) ? "bg-[var(--p-brand)] text-white" : "bg-black/[0.05] text-[var(--p-muted)]"}`}
            >
              {d}
            </button>
          ))}
        </div>
      </div>
      <div className="sm:col-span-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.allDay} onChange={(e) => onChange({ ...form, allDay: e.target.checked })} className="h-4 w-4 accent-[var(--p-brand)]" />
          Todo el día
        </label>
        {!form.allDay && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            de <input type="time" value={form.startTime} onChange={(e) => onChange({ ...form, startTime: e.target.value })} className={`${input} w-auto`} />
            a <input type="time" value={form.endTime} onChange={(e) => onChange({ ...form, endTime: e.target.value })} className={`${input} w-auto`} />
          </div>
        )}
      </div>
      </>}
      <fieldset className="sm:col-span-2 space-y-3">
        <legend className="font-semibold">Canales de venta</legend>
        <p className="text-sm text-[var(--p-muted)]">La promoción se aplica automáticamente cuando se cumplen sus condiciones.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" aria-pressed={!form.channel && (form.salesChannels === undefined || form.salesChannels.length === PROMOTION_CHANNELS.length)} onClick={() => onChange({...form, channel:"", salesChannels:[...PROMOTION_CHANNELS]})} className={(!form.channel && (form.salesChannels === undefined || form.salesChannels.length === PROMOTION_CHANNELS.length) ? primaryBtn : ghostBtn)+" min-h-11"}>Todos los canales</button>
          <button type="button" aria-pressed={!!form.channel || (form.salesChannels !== undefined && form.salesChannels.length !== PROMOTION_CHANNELS.length)} onClick={() => onChange({...form, channel:"", salesChannels:form.salesChannels ?? (form.channel === "DELIVERY" ? ["WEB_DELIVERY"] : form.channel === "TAKEAWAY" ? ["WEB_PICKUP","POS","TABLE"] : [...PROMOTION_CHANNELS])})} className={(form.channel || (form.salesChannels !== undefined && form.salesChannels.length !== PROMOTION_CHANNELS.length) ? primaryBtn : ghostBtn)+" min-h-11"}>Personalizar canales</button>
        </div>
        {form.channel && form.salesChannels === undefined && <p className="text-sm">Restricción anterior: {form.channel === "DELIVERY" ? "Domicilio" : "Recogida"}. Se conserva hasta que cambies la selección.</p>}
        {form.salesChannels !== undefined && PROMOTION_CHANNELS.map((channel,i) => <label key={channel} className="flex min-h-11 items-center gap-3 rounded-xl border border-[var(--p-line)] px-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--p-brand)]" checked={form.salesChannels?.includes(channel)} onChange={e=>onChange({...form,salesChannels:e.target.checked ? [...(form.salesChannels ?? []),channel] : (form.salesChannels ?? []).filter(v=>v!==channel)})}/>{["Web · A domicilio","Web · Recogida","Web · Comer en el local","Caja · Mostrador","Mesas · Servicio en sala"][i]}</label>)}
      </fieldset>
      <label className="flex items-center gap-2 self-end rounded-xl bg-black/[0.035] p-3 text-sm">
        <input type="checkbox" checked={form.firstOrderOnly} onChange={(e) => onChange({ ...form, firstOrderOnly: e.target.checked })} className="h-4 w-4 accent-[var(--p-brand)]" />
        Solo en el primer pedido del cliente
      </label>
      {form.flashMinutes ? (
        <fieldset className="space-y-2 sm:col-span-2">
          <legend className={label}>Duración desde que se guarda</legend>
          <div className="flex flex-wrap gap-2">
            {([30, 60, 120] as const).map(minutes => <button key={minutes} type="button" aria-pressed={form.flashMinutes === minutes} className={form.flashMinutes === minutes ? primaryBtn : ghostBtn} onClick={() => onChange({ ...form, flashMinutes: minutes })}>{minutes} min</button>)}
          </div>
        </fieldset>
      ) : <>
      <div>
        <label className={label}>Fecha de inicio (opcional)</label>
        <input type="date" value={form.startsAt} onChange={(e) => onChange({ ...form, startsAt: e.target.value })} className={input} />
      </div>
      <div>
        <label className={label}>Fecha de finalización (opcional)</label>
        <input type="date" value={form.endsAt} onChange={(e) => onChange({ ...form, endsAt: e.target.value })} className={input} />
      </div>
      </>}
      </section>
      <section hidden={step!=="review"} className="rounded-2xl border border-[var(--p-line)] bg-black/[0.025] p-4 sm:p-5" aria-live="polite">
        <h4 className="font-semibold">Resumen de la promoción</h4>
        <p className="mt-2 text-lg font-semibold">{form.name || "Tu nueva promoción"}</p>
        <p className="mt-1 text-sm">{form.kind === "FREE_DELIVERY" ? "Envío gratis" : form.kind === "SECOND_UNIT_PERCENT" ? form.value + " % de descuento en la segunda unidad de cada pareja de productos incluidos" : form.kind === "ORDER_FIXED" ? form.value + " € de descuento sobre el pedido" : form.value + " % de descuento sobre el pedido"}</p>
        <div className="mt-3 space-y-1 text-sm text-[var(--p-muted)]">
          {form.kind === "SECOND_UNIT_PERCENT" && <p>{form.productIds.length} productos seleccionados</p>}
          <p>{form.firstOrderOnly ? "Solo para el primer pedido del cliente" : "Para todos los clientes"}</p>
          <p>{form.salesChannels ? `Canales seleccionados: ${form.salesChannels.length} de ${PROMOTION_CHANNELS.length}` : form.channel === "DELIVERY" ? "Solo a domicilio" : form.channel === "TAKEAWAY" ? "Restricción de recogida" : "Todos los canales"}</p>
          <p>{Number(form.minOrder.replace(",", ".")) > 0 ? "Pedido mínimo: " + form.minOrder + " €" : "Sin pedido mínimo"}</p>
          <p>{form.weekdays.length ? WEEKDAY_SHORT.filter((_, i) => form.weekdays.includes(i + 1)).join(", ") : "Todos los días"} · {form.allDay ? "Todo el día" : form.startTime + " – " + form.endTime}</p>
          <p>{form.flashMinutes ? `Empieza al crearla y termina automáticamente a los ${form.flashMinutes} minutos.` : `${form.startsAt || "Sin fecha de inicio"} → ${form.endsAt || "Sin fecha de finalización"}`}</p>
        </div>
      </section>
    </div>
  );
}
