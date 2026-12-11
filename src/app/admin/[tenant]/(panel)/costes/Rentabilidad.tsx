"use client";

import { ArrowUpRight, ChevronDown, ListChecks, Pencil, Search, Target } from "lucide-react";
import { ask } from "@/app/lib/dialog";
import { useMemo, useState } from "react";
import { unitCostCents } from "@/app/lib/costs";
import { dishVerdict, withPrepMarkup, type CostSettings, type DishVerdict, type PriceMode } from "@/app/lib/pricing";
import { toast, useSaveBar } from "../configuracion/ui";
import GastosFijos from "./GastosFijos";
import MenuMatrix from "./MenuMatrix";
import { UNIT_LABEL, euros, linesCost, type Ingredient, type Overview, type Product, type RecipeLine } from "./types";

// Rentabilidad: lo más importante del negocio, explicado para cualquiera.
// 1) Tu objetivo (cada restaurante a su manera: recargo, food cost o margen).
// 2) Cada plato: lo que cuesta, a cuánto lo vendes, lo que te queda y si llega.
// 3) Al tocar un plato, de dónde sale el coste y cómo se calcula lo que te queda.
// Ver docs/MODULO-COSTES.md

type Props = { data: Overview; api: string; onSaved: () => Promise<void>; onGoToRecipes: () => void };
type Filter = "all" | "below" | "ok" | "missing";
// Para no hacer scroll sin fin: se enseñan unos pocos y el resto con «Ver todos».
const DISHES_FIRST = 5;
const ORDERS_FIRST = 5;

const MODES: { key: PriceMode; label: string; hint: string }[] = [
  { key: "MARKUP", label: "Recargo sobre el coste", hint: "Al coste le sumas un %: me cuesta 3 €, le pongo un 60 % y lo vendo a 4,80 €." },
  { key: "FOOD_COST", label: "Food cost", hint: "El coste es como mucho un % del precio sin IVA: lo habitual en hostelería es 25-35 %." },
  { key: "MARGIN", label: "Margen", hint: "Lo que te queda (precio sin IVA menos el coste) es al menos un % del precio." },
];

const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v)} %`);
const qtyText = (q: number, unit: Ingredient["baseUnit"]) => {
  const n = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: 2 });
  if (unit === "G" && q >= 1000) return `${n(q / 1000)} kg`;
  if (unit === "ML" && q >= 1000) return `${n(q / 1000)} l`;
  return `${n(q)} ${UNIT_LABEL[unit]}`;
};

// El número que se enseña de cada plato, en el idioma del objetivo.
function metric(v: DishVerdict, s: CostSettings): { label: string; value: string } {
  if (s.priceMode === "MARKUP") return { label: "Recargo", value: pct(v.markupPct) };
  if (s.priceMode === "MARGIN") return { label: "Margen", value: pct(v.marginPct) };
  return { label: "Food cost", value: pct(v.foodCostPct) };
}
function goalText(s: CostSettings): string {
  if (s.priceMode === "MARKUP") return `recargo del ${s.markupPct} %`;
  if (s.priceMode === "MARGIN") return `margen del ${s.targetMarginPct} %`;
  return `food cost del ${s.targetFoodCostPct} %`;
}

// El plato tal como sale de cocina: receta + la opción por defecto de cada grupo obligatorio.
type Part = { title: string; lines: RecipeLine[]; priceDeltaCents: number; missing: boolean };
function plateParts(p: Product): Part[] {
  const parts: Part[] = [{ title: "Receta", lines: p.recipeLines, priceDeltaCents: 0, missing: p.recipeLines.length === 0 }];
  for (const g of p.modifierGroups) {
    if (!g.group.isRequired) continue;
    const o = g.group.options.find((x) => x.id === g.defaultOptionId) ?? g.group.options[0];
    if (o) parts.push({ title: `${g.group.name}: ${o.name}`, lines: o.recipeLines, priceDeltaCents: o.priceDeltaCents, missing: o.recipeLines.length === 0 });
  }
  return parts;
}

export default function Rentabilidad({ data, api, onSaved, onGoToRecipes }: Props) {
  // Objetivo y gastos fijos: se prueban en vivo y se guardan con la barra «Cambios sin guardar».
  const [form, setForm] = useState<CostSettings>(data.costSettings);
  const saved = JSON.stringify(data.costSettings);
  useSaveBar("costes-precios", {
    dirty: JSON.stringify(form) !== saved,
    discard: () => setForm(JSON.parse(saved) as CostSettings),
    save: async () => {
      const res = await fetch(`${api}/settings`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      if (!res.ok) {
        toast("No se pudo guardar", false);
        return false;
      }
      setForm(((await res.json()) as { costs: CostSettings }).costs);
      await onSaved();
      return true;
    },
  });
  const set = (patch: Partial<CostSettings>) => setForm((f) => ({ ...f, ...patch }));
  const hasPreps = data.ingredients.some((i) => i.isPrep);

  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [allDishes, setAllDishes] = useState(false);
  const [allOrders, setAllOrders] = useState(false);
  // El objetivo se fija una vez: plegado se lee en una línea y se abre para cambiarlo.
  const [goalOpen, setGoalOpen] = useState(false);
  // Lo que se mira de vez en cuando va plegado, con su resumen a la vista (máx. 2 pantallas en el móvil).
  const [ordersOpen, setOrdersOpen] = useState(false);
  const pickFilter = (f: Filter) => {
    setFilter(f);
    setAllDishes(false);
  };

  // Las elaboraciones le cuestan al local lo del obrador más su recargo.
  const ingredients = useMemo(() => new Map<string, Ingredient>(withPrepMarkup(data.ingredients, form.prepMarkupPct).map((i) => [i.id, i])), [data.ingredients, form.prepMarkupPct]);

  const dishes = useMemo(
    () =>
      data.categories.flatMap((c) =>
        c.products.map((p) => {
          const parts = plateParts(p);
          const cost = parts.reduce((a, x) => a + linesCost(x.lines, ingredients), 0);
          const price = p.basePriceCents + parts.reduce((a, x) => a + x.priceDeltaCents, 0);
          const noRecipe = parts[0].missing;
          return { p, category: c.name, parts, cost, price, noRecipe, partial: !noRecipe && parts.some((x) => x.missing), v: dishVerdict(cost, price, form) };
        })
      ),
    [data.categories, ingredients, form]
  );

  const costed = dishes.filter((d) => !d.noRecipe);
  const reaching = costed.filter((d) => d.v.meets);
  const below = costed.filter((d) => d.v.meets === false);
  const avgProfit = costed.length ? costed.reduce((a, d) => a + d.v.profitCents, 0) / costed.length : null;
  const q = query.trim().toLowerCase();
  // Primero los que no llegan (los que menos dejan arriba); al final, los que no tienen escandallo.
  const shown = dishes
    .filter((d) => (filter === "below" ? !d.noRecipe && d.v.meets === false : filter === "ok" ? !d.noRecipe && d.v.meets === true : filter === "missing" ? d.noRecipe : true))
    .filter((d) => !q || d.p.name.toLowerCase().includes(q) || d.category.toLowerCase().includes(q))
    .sort((a, b) => Number(a.noRecipe) - Number(b.noRecipe) || Number(a.v.meets ?? 2) - Number(b.v.meets ?? 2) || a.v.profitCents / (a.price || 1) - b.v.profitCents / (b.price || 1));

  const listed = allDishes || q ? shown : shown.slice(0, DISHES_FIRST);
  const orders = allOrders ? data.orders : data.orders.slice(0, ORDERS_FIRST);

  async function applyPrice(d: (typeof dishes)[number]) {
    const newBase = d.v.targetPriceCents - (d.price - d.p.basePriceCents);
    if (!(await ask(`¿Cambiar el precio de ${d.p.name} en la carta de ${euros(d.price)} a ${euros(d.v.targetPriceCents)}?`, { confirm: "Cambiar precio" }))) return;
    const res = await fetch(`${api.replace(/\/costs$/, "/products")}/${d.p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ basePriceCents: newBase }) });
    if (!res.ok) return toast("No se pudo cambiar el precio", false);
    toast("Precio cambiado en la carta");
    await onSaved();
  }

  const mode = MODES.find((m) => m.key === form.priceMode)!;
  const example = dishVerdict(300, 0, form).targetPriceCents;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* 1. Tu objetivo */}
      <section className="rounded-2xl bg-[var(--p-surface)] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-5">
        <button type="button" onClick={() => setGoalOpen((o) => !o)} aria-expanded={goalOpen} className="flex w-full items-center gap-3 text-left">
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-semibold">Tu objetivo</span>
            {goalOpen ? (
              <span className="block text-xs text-[var(--p-muted)]">Cómo calculas tus precios. Cada negocio lo hace a su manera: elige la tuya y te diremos qué platos llegan.</span>
            ) : (
              <span className="block text-sm text-[var(--p-muted)]">
                Un <span className="font-semibold text-[var(--p-ink)]">{goalText(form)}</span> · lo que cuesta 3,00 € va a {euros(example)}
              </span>
            )}
          </span>
          <span className="shrink-0 rounded-full bg-[var(--p-bg)] px-3 py-1.5 text-xs font-semibold">{goalOpen ? "Cerrar" : "Cambiar"}</span>
        </button>
        {goalOpen && (
        <>
        <div className="mt-3 grid grid-cols-3 gap-1 rounded-2xl bg-black/[0.05] p-1 sm:w-fit sm:rounded-full">
          {MODES.map((m) => (
            <button key={m.key} type="button" aria-pressed={form.priceMode === m.key} onClick={() => set({ priceMode: m.key })} className={`p-press rounded-xl focus-visible:outline-[var(--p-brand)] px-2 py-1.5 text-[13px] font-medium sm:rounded-full sm:px-3 sm:text-sm ${form.priceMode === m.key ? "bg-[var(--p-surface)] text-[var(--p-ink)] shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-[var(--p-muted)]"}`}>
              {m.label}
            </button>
          ))}
        </div>
        <div className="mt-2 grid text-sm text-[var(--p-muted)]">
          {MODES.map(item => <p key={item.key} aria-hidden={item.key !== mode.key}
            className={`col-start-1 row-start-1 ${item.key === mode.key ? "" : "invisible"}`}>{item.hint}</p>)}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            {form.priceMode === "MARKUP" ? (
              <PctField label="Recargo sobre el coste" value={form.markupPct} max={1000} onChange={(v) => set({ markupPct: v })} />
            ) : form.priceMode === "MARGIN" ? (
              <PctField label="Margen mínimo" value={form.targetMarginPct} min={5} max={95} onChange={(v) => set({ targetMarginPct: v })} />
            ) : (
              <PctField label="Food cost máximo" value={form.targetFoodCostPct} min={5} max={80} onChange={(v) => set({ targetFoodCostPct: v })} />
            )}
            <div className="mt-2 grid">
              <label className={`col-start-1 row-start-1 flex items-center gap-2 text-sm ${form.priceMode === "MARKUP" ? "" : "invisible"}`}>
                <input type="checkbox" checked={form.markupIncludesVat} onChange={(e) => set({ markupIncludesVat: e.target.checked })} className="h-4 w-4 accent-[var(--p-brand)]" />
                El precio que sale ya lleva el IVA
              </label>
              <p className={`col-start-1 row-start-1 text-sm text-[var(--p-muted)] ${form.priceMode === "MARKUP" ? "invisible" : ""}`}>El objetivo se calcula sin IVA.</p>
            </div>
            <p className="mt-2 rounded-lg bg-[var(--p-bg)] px-3 py-2 text-xs text-[var(--p-muted)]">
              Ejemplo: un plato que te cuesta <span className="font-semibold text-[var(--p-ink)]">3,00 €</span> lo venderías a <span className="font-semibold text-[var(--p-ink)]">{euros(example)}</span> en carta (con IVA).
            </p>
          </div>
          {hasPreps && (
            <div>
              <PctField label="Recargo del obrador en las elaboraciones" value={form.prepMarkupPct} max={300} onChange={(v) => set({ prepMarkupPct: v })} />
              <p className="mt-1 text-xs text-[var(--p-muted)]">{form.prepMarkupPct > 0 ? `Lo que haces por lotes le cuesta al local su coste + ${form.prepMarkupPct} %.` : "Déjalo en 0 si lo haces en el propio local."}</p>
            </div>
          )}
        </div>
        </>
        )}
      </section>

      {/* 2. Resumen: tres cifras en una sola tira */}
      <div className="grid grid-cols-2 gap-3 md:hidden">
        <section className="col-span-2 rounded-2xl bg-[#103C30] p-4 text-white">
          <div className="text-sm font-medium">Platos que alcanzan el objetivo</div>
          <div className="mt-2 flex items-baseline justify-between gap-2"><strong className="text-3xl tabular-nums">{costed.length ? Math.round(reaching.length / costed.length * 100) : 0}%</strong><span className="text-sm">{reaching.length} de {costed.length}</span></div>
          <progress aria-label="Platos que alcanzan el objetivo" max={Math.max(1, costed.length)} value={reaching.length} className="mt-3 h-2 w-full accent-white" />
          <p className="mt-2 text-xs">Objetivo: {goalText(form)}</p>
        </section>
        <div className="rounded-2xl bg-[var(--p-surface)] py-4"><Figure label="Te quedan por plato" value={avgProfit == null ? "—" : euros(avgProfit)} sub="de media, sin IVA" /></div>
        <button type="button" onClick={() => { pickFilter("missing"); document.getElementById("tus-platos")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className="rounded-2xl bg-[var(--p-surface)] py-4 text-left"><Figure label="Sin escandallo" value={String(dishes.length - costed.length)} tone={dishes.length - costed.length ? "warn" : "ok"} sub="Ver platos ›" /></button>
      </div>
      <div className="hidden md:grid grid-cols-3 divide-x divide-[var(--p-line)] rounded-2xl bg-[var(--p-surface)] py-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <Figure label={`Llegan a tu ${goalText(form)}`} value={costed.length ? `${reaching.length} de ${costed.length}` : "—"} tone={costed.length && reaching.length === costed.length ? "ok" : undefined} />
        <Figure label="Te quedan por plato" value={avgProfit == null ? "—" : euros(avgProfit)} sub="de media, sin IVA" />
        <button
          type="button"
          onClick={() => {
            pickFilter("missing");
            document.getElementById("tus-platos")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
          className="p-press text-left"
        >
          <Figure label="Sin escandallo" value={String(dishes.length - costed.length)} tone={dishes.length - costed.length ? "warn" : "ok"} sub={dishes.length - costed.length ? "Ver cuáles ›" : "Todo hecho"} />
        </button>
      </div>

      {/* ¿Qué platos te convienen? (ventas × lo que dejan) */}
      <MenuMatrix
        dishes={costed.map((d) => ({ id: d.p.id, name: d.p.name, category: d.category, profitCents: d.v.profitCents }))}
        missing={dishes.length - costed.length}
        sales={data.sales}
        onPick={(id) => {
          setFilter("all");
          setQuery("");
          setAllDishes(true);
          setOpen(id);
          requestAnimationFrame(() => document.getElementById(`plato-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
        }}
      />

      {/* 3. Platos */}
      <section id="tus-platos" className="scroll-mt-24 rounded-2xl bg-[var(--p-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="px-4 pt-4 sm:px-5">
          <h2 className="text-[17px] font-semibold">Tus platos</h2>
          <p className="text-xs text-[var(--p-muted)]">Consulta el coste y la rentabilidad de cada plato.</p>
          <div className="relative mt-3 max-w-sm">
            <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--p-muted)]" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar plato…" aria-label="Buscar plato" className="min-h-11 w-full rounded-xl border border-[var(--p-line)] pl-9 pr-3 text-base sm:text-sm" />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 md:flex md:flex-wrap md:gap-1.5">
            {(
              [
                ["all", `Todos (${dishes.length})`],
                ["below", `Bajo objetivo (${below.length})`],
                ["ok", `En objetivo (${reaching.length})`],
                ["missing", `Sin escandallo (${dishes.length - costed.length})`],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" onClick={() => pickFilter(k)} aria-pressed={filter === k} className={`min-h-[44px] rounded-xl px-2 py-2 text-xs font-semibold md:min-h-0 md:rounded-full md:px-3 md:py-1 ${filter === k ? "bg-[var(--p-ink)] text-white" : "bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-[var(--p-ink)]"}`}>
                {l}
              </button>
            ))}
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="px-5 py-6 text-sm text-[var(--p-muted)]">Ningún plato aquí.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--p-line)] border-t border-[var(--p-line)]">
            {listed.map((d) => {
              const m = metric(d.v, form);
              const isOpen = open === d.p.id;
              return (
                <li key={d.p.id} id={`plato-${d.p.id}`} className="scroll-mt-24">
                  <button type="button" onClick={() => setOpen(isOpen ? null : d.p.id)} aria-expanded={isOpen} aria-controls={isOpen ? `detalle-plato-${d.p.id}` : undefined} className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 px-4 py-4 text-left hover:bg-black/[0.02] md:flex md:gap-3 md:py-3 sm:px-5">
                    <div className="min-w-0 flex-1">
                      <div className="break-words font-semibold md:truncate">{d.p.name}</div>
                      <div className="hidden text-xs text-[var(--p-muted)] md:block">
                        {d.noRecipe ? (
                          <>{d.category} · carta {euros(d.price)}</>
                        ) : (
                          <>
                            Cuesta {euros(d.cost)} · carta {euros(d.price)} · te quedan <span className="font-semibold text-[var(--p-ink)]">{euros(d.v.profitCents)}</span>
                          </>
                        )}
                      </div>
                    </div>
                    {d.noRecipe ? (
                      <span className="shrink-0 rounded-full bg-[var(--p-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--p-muted)]">Sin escandallo</span>
                    ) : (
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${d.v.meets ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                        {m.label} {m.value}
                      </span>
                    )}
                    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold ${isOpen ? "border-[var(--p-brand)] bg-[var(--p-brand-soft)] text-[var(--p-brand)]" : "border-[var(--p-line)] text-[var(--p-muted)]"}`}>
                      <span className="hidden sm:inline">{isOpen ? "Cerrar" : "Ver detalle"}</span>
                      <ChevronDown size={16} aria-hidden className={isOpen ? "rotate-180" : ""} />
                    </span>
                    <div className="col-span-3 grid grid-cols-3 gap-2 rounded-xl bg-[var(--p-bg)] p-3 md:hidden">
                      <div><span className="block text-xs text-[var(--p-muted)]">Coste</span><strong className="text-sm tabular-nums">{d.noRecipe ? "—" : euros(d.cost)}</strong></div>
                      <div><span className="block text-xs text-[var(--p-muted)]">Carta</span><strong className="text-sm tabular-nums">{euros(d.price)}</strong></div>
                      <div><span className="block text-xs text-[var(--p-muted)]">Te queda</span><strong className="text-sm tabular-nums">{d.noRecipe ? "—" : euros(d.v.profitCents)}</strong></div>
                    </div>
                  </button>
                  {isOpen && <DishDetail d={d} form={form} ingredients={ingredients} onGoToRecipes={onGoToRecipes} onApply={() => applyPrice(d)} />}
                </li>
              );
            })}
          </ul>
        )}
        {listed.length < shown.length && (
          <button type="button" onClick={() => setAllDishes(true)} className="p-press w-full border-t border-[var(--p-line)] px-4 py-3 text-sm font-semibold text-[var(--p-brand)] hover:bg-black/[0.02]">
            Ver los {shown.length - listed.length} platos restantes
          </button>
        )}
        {allDishes && !q && shown.length > DISHES_FIRST && (
          <button
            type="button"
            onClick={() => {
              setAllDishes(false);
              document.getElementById("tus-platos")?.scrollIntoView({ block: "start" });
            }}
            className="p-press w-full border-t border-[var(--p-line)] px-4 py-3 text-sm font-semibold text-[var(--p-muted)] hover:bg-black/[0.02]"
          >
            Ver menos
          </button>
        )}
      </section>

      {/* Margen real de pedidos */}
      <section className="rounded-2xl bg-[var(--p-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <button type="button" onClick={() => setOrdersOpen((o) => !o)} aria-expanded={ordersOpen} className="flex w-full items-center gap-3 p-4 text-left sm:px-5">
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-semibold">Lo que te dejan los pedidos</span>
            <span className="block text-sm text-[var(--p-muted)]">
              {data.orders.length === 0 ? (
                "Todavía no hay pedidos"
              ) : (
                <>
                  Los últimos {data.orders.length}: te quedan <span className="font-semibold text-[var(--p-ink)]">{euros(data.orders.reduce((a, o) => a + o.marginCents, 0) / data.orders.length)}</span> de media por pedido
                </>
              )}
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-[var(--p-bg)] px-3 py-1.5 text-xs font-semibold">{ordersOpen ? "Cerrar" : "Ver"}</span>
        </button>
        {!ordersOpen ? null : data.orders.length === 0 ? (
          <p className="px-5 py-6 text-sm text-[var(--p-muted)]">Todavía no hay pedidos.</p>
        ) : (
          <>
          <p className="px-4 text-xs text-[var(--p-muted)] sm:px-5">Con lo que pidió cada cliente. Sin IVA ni gastos de envío; quitados ingredientes, packaging y la comisión de la plataforma.</p>
          <div className="overflow-x-auto">
            <table className="mt-2 w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-left text-xs text-[var(--p-muted)]">
                  {["Pedido", "Ventas sin IVA", "Ingredientes y packaging", "Comisión", "Te queda"].map((h) => (
                    <th key={h} className="px-4 py-2 font-semibold sm:px-5">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--p-line)]">
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-2.5 sm:px-5">
                      <span className="font-semibold">#{o.orderNumber}</span> <span className="text-[var(--p-muted)]">{o.customerName}</span>
                      {!o.complete && <div className="text-[11px] text-amber-700">Algún producto sin escandallo: el coste está incompleto</div>}
                    </td>
                    <td className="px-4 py-2.5 sm:px-5">{euros(o.revenueNetCents)}</td>
                    <td className="px-4 py-2.5 sm:px-5">{euros(o.foodCostCents + o.consumablesCents)}</td>
                    <td className="px-4 py-2.5 sm:px-5">{euros(o.platformFeeCents)}</td>
                    <td className="px-4 py-2.5 font-semibold sm:px-5">{euros(o.marginCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        {ordersOpen && data.orders.length > ORDERS_FIRST && (
          <button type="button" onClick={() => setAllOrders((a) => !a)} className="p-press w-full border-t border-[var(--p-line)] px-4 py-3 text-sm font-semibold text-[var(--p-brand)] hover:bg-black/[0.02]">
            {allOrders ? "Ver menos" : `Ver los ${data.orders.length} pedidos`}
          </button>
        )}
      </section>

      <GastosFijos form={form} set={set} period={data.period} />
    </div>
  );
}

type Dish = { p: Product; parts: Part[]; cost: number; price: number; noRecipe: boolean; partial: boolean; v: DishVerdict };

// Ficha de un plato: de dónde sale el coste y cómo se calcula lo que te queda.
function DishDetail({ d, form, ingredients, onGoToRecipes, onApply }: { d: Dish; form: CostSettings; ingredients: Map<string, Ingredient>; onGoToRecipes: () => void; onApply: () => void }) {
  const current = metric(d.v, form);
  const target = form.priceMode === "MARKUP" ? form.markupPct : form.priceMode === "MARGIN" ? form.targetMarginPct : form.targetFoodCostPct;
  const canApply = !d.noRecipe && !d.v.meets && d.v.targetPriceCents > 0;
  const amounts = [
    { label: "Precio en carta", value: euros(d.price) },
    { label: "IVA (10 %)", value: euros(d.v.vatCents) },
    { label: d.partial ? "Coste calculado" : "Coste del plato", value: d.noRecipe ? "—" : euros(d.cost) },
  ];

  return <div id={`detalle-plato-${d.p.id}`} className="grid items-start gap-4 border-t border-[var(--p-line)] bg-[var(--p-bg)] p-3 sm:p-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
    <div className="min-w-0 overflow-hidden rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)]">
      <div className="bg-[#133c32] p-4 text-white sm:p-5">
        <p className="text-sm font-medium text-emerald-50/85">{d.noRecipe ? "Rentabilidad por plato" : "Te queda por plato"}</p>
        <p className="mt-1 text-4xl font-semibold tracking-tight tabular-nums">{d.noRecipe ? "—" : euros(d.v.profitCents)}</p>
        <p className="mt-1.5 text-xs text-emerald-50/85">{d.noRecipe ? "Añade el escandallo para calcularla." : "Precio en carta, descontando IVA y coste."}</p>
      </div>
      <dl className="grid grid-cols-3 gap-2 border-b border-[var(--p-line)] p-3 sm:p-4">
        {amounts.map(({ label, value }) => <div key={label} className="min-w-0">
          <dt className="text-xs leading-tight text-[var(--p-muted)]">{label}</dt>
          <dd className="mt-1 text-sm font-bold tabular-nums">{value}</dd>
        </div>)}
      </dl>
      <div className="space-y-3 p-3 sm:p-4">
        {!d.noRecipe && <div className={`rounded-xl border p-3 ${d.v.meets ? "border-emerald-200/60 bg-emerald-500/10" : "border-amber-400/40 bg-amber-500/10"}`}>
          <p className="flex items-center gap-2 text-sm font-semibold"><Target size={17} aria-hidden />{d.v.meets ? "Alcanza el objetivo" : "Por debajo del objetivo"}</p>
          <p className="mt-1 text-sm text-[var(--p-muted)]">{current.label} {current.value} · Objetivo {pct(target)}{form.priceMode === "MARKUP" ? (form.markupIncludesVat ? " · Con IVA" : " · Sin IVA") : " · Sin IVA"}</p>
          {canApply && <p className="mt-2 text-sm font-semibold">Precio para alcanzar el objetivo <span className="tabular-nums">{euros(d.v.targetPriceCents)}</span></p>}
        </div>}
        {d.partial && <p className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs">Falta el escandallo de alguna opción por defecto. Los importes son estimados.</p>}
        <div className="flex flex-wrap gap-2">
          {canApply && <button type="button" onClick={onApply} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--p-brand)] px-3 py-2 text-sm font-semibold text-[var(--p-on-brand)]">
            Aplicar {euros(d.v.targetPriceCents)} en carta <ArrowUpRight size={16} aria-hidden />
          </button>}
          <button type="button" onClick={onGoToRecipes} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--p-line)] px-3 py-2 text-sm font-semibold hover:bg-[var(--p-bg)]">
            <Pencil size={15} aria-hidden />{d.noRecipe ? "Hacer el escandallo" : "Editar escandallo"}
          </button>
        </div>
      </div>
    </div>

    <section className="min-w-0 overflow-hidden rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)]">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--p-line)] p-3 sm:p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><ListChecks size={18} className="text-[var(--p-brand)]" aria-hidden /> Desglose del coste</h3>
        <span className="text-sm font-bold tabular-nums">{d.noRecipe ? "—" : euros(d.cost)}</span>
      </header>
      <div className="space-y-2 p-3 sm:p-4">
        {d.parts.map((part, index) => (
          <details key={part.title} open={index === 0 || undefined} className="group rounded-xl border border-[var(--p-line)]">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl bg-[var(--p-bg)] px-3 py-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 break-words">{part.title}</span><ChevronDown size={16} className="shrink-0 text-[var(--p-muted)] group-open:rotate-180" aria-hidden />
            </summary>
            {part.missing ? <p className="px-3 py-2 text-xs text-[var(--p-muted)]">Sin escandallo</p> : (
              <ul className="divide-y divide-[var(--p-line)] px-3">
                {part.lines.map((line) => {
                  const ingredient = ingredients.get(line.ingredientId);
                  return <li key={line.ingredientId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="break-words font-medium">{ingredient?.name ?? "Ingrediente borrado"}</p>
                      {ingredient && <p className="mt-0.5 text-xs text-[var(--p-muted)]">{qtyText(line.quantity, ingredient.baseUnit)}{ingredient.isPrep && form.prepMarkupPct > 0 && ` · Obrador +${form.prepMarkupPct} %`}</p>}
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums">{ingredient ? euros(line.quantity * unitCostCents(ingredient)) : "—"}</span>
                  </li>;
                })}
              </ul>
            )}
          </details>
        ))}
      </div>
    </section>
  </div>;
}

function PctField({ label, value, onChange, min = 0, max }: { label: string; value: number; onChange: (v: number) => void; min?: number; max: number }) {
  return (
    <label className="block">
      <span className="text-sm text-[var(--p-muted)]">{label}</span>
      <span className="mt-1 flex items-center gap-2">
        <input type="number" inputMode="decimal" min={min} max={max} value={value} onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || 0)))} className="w-24 rounded-lg border border-[var(--p-line)] px-2 py-1 text-xl font-bold" />
        <span className="text-xl font-bold">%</span>
      </span>
    </label>
  );
}

function Figure({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "ok" | "warn" }) {
  return (
    <div className="min-w-0 px-3 sm:px-4">
      <div className="text-xs leading-tight text-[var(--p-muted)]">{label}</div>
      <div className={`mt-1 text-lg font-bold tabular-nums sm:text-2xl ${tone === "ok" ? "text-emerald-700" : tone === "warn" ? "text-amber-700" : ""}`}>{value}</div>
      {sub && <div className="text-[11px] leading-tight text-[var(--p-muted)]">{sub}</div>}
    </div>
  );
}
