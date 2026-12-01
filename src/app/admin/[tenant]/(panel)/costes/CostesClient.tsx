"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTabFromUrl } from "../useTabFromUrl";
import type { Overview } from "./types";
import { readPanelCache, writePanelCache } from "../panelCache";
import Rentabilidad from "./Rentabilidad";
import Elaboraciones from "./Elaboraciones";
import Consumibles from "./Consumibles";
import Escandallos from "./Escandallos";
import Ingredientes from "./Ingredientes";
import Proveedores from "./Proveedores";
import Inventario from "./Inventario";
import Compras from "./Compras";
import Informes from "./Informes";
import Prevision, { type DraftOrder } from "./Prevision";
import { SaveBarHost } from "../configuracion/ui";

const TABS = [
  { key: "rentabilidad", label: "Rentabilidad" },
  { key: "prevision", label: "Previsión" },
  { key: "inventario", label: "Inventario" },
  { key: "compras", label: "Compras" },
  { key: "informes", label: "Informes" },
  { key: "escandallos", label: "Escandallos" },
  { key: "elaboraciones", label: "Elaboraciones" },
  { key: "ingredientes", label: "Ingredientes" },
  { key: "consumibles", label: "Consumibles" },
  { key: "proveedores", label: "Proveedores" },
] as const;
type TabKey = (typeof TABS)[number]["key"];
const TAB_KEYS = TABS.map((t) => t.key);

const COST_GROUPS = [
  { label: "Análisis", keys: ["rentabilidad", "prevision", "informes"] },
  { label: "Stock y compras", keys: ["inventario", "compras", "proveedores"] },
  { label: "Producción y costes", keys: ["escandallos", "elaboraciones", "ingredientes", "consumibles"] },
] as const;

const SECTION_ICONS: Record<TabKey, string> = {
  rentabilidad: "M3 19V5m0 14h18M7 15l4-4 4 2 6-7",
  prevision: "M3 17l6-6 4 4 8-10m-6 0h6v6",
  informes: "M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h8",
  inventario: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  compras: "M3 4h2l3 12h11l3-9H6M9 21h.01M18 21h.01",
  proveedores: "M3 7h12v10H3zM15 10h4l3 4v3h-7M7 20h.01M18 20h.01",
  escandallos: "M6 3h12v18H6zM9 7h6m-6 5h6m-6 5h3",
  elaboraciones: "M4 13h16l-2 7H6zM8 9c-2-2 2-3 0-5m4 5c-2-2 2-3 0-5m4 5c-2-2 2-3 0-5",
  ingredientes: "M12 21V10M12 14C3 14 3 6 3 6c9 0 9 8 9 8M12 10c0-7 9-7 9-7s0 7-9 7",
  consumibles: "M5 8h14l-1 13H6zM3 8h18M9 8V5h6v3",
};

function SectionIcon({ tab }: { tab: TabKey }) {
  return <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={SECTION_ICONS[tab]} /></svg>;
}

function MobileCostNavigation({ tab, onChange }: { tab: TabKey; onChange: (tab: TabKey) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  const group = COST_GROUPS.find(g => (g.keys as readonly string[]).includes(tab));
  return (
    <div ref={root} className="relative z-20 my-5 md:hidden">
      <button ref={trigger} type="button" aria-expanded={open} aria-controls="costes-mobile-nav" onClick={() => setOpen(v => !v)} className="flex min-h-[64px] w-full items-center gap-3 rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-3 text-left shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--p-brand)]">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--p-brand-soft)] text-[var(--p-brand)]"><SectionIcon tab={tab}/></span>
        <span className="min-w-0 flex-1"><span className="block text-xs text-[var(--p-muted)]">{group?.label}</span><span className="block text-base font-semibold">{TABS.find(t => t.key === tab)?.label}</span></span>
        <svg aria-hidden="true" className={`mr-1 transition-transform ${open ? "rotate-180" : ""}`} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>
      {open && <nav id="costes-mobile-nav" aria-label="Secciones de costes" className="absolute inset-x-0 top-full mt-2 max-h-[min(65dvh,520px)] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-2 shadow-xl">
        {COST_GROUPS.map(g => <section key={g.label} className="border-b border-[var(--p-line)] px-1 pb-2 pt-2 last:border-0 last:pb-0">
          <h2 className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--p-muted)]">{g.label}</h2>
          {g.keys.map(key => <button key={key} type="button" aria-current={tab === key ? "page" : undefined} onClick={() => { onChange(key); setOpen(false); trigger.current?.focus(); }} className={`flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--p-brand)] ${tab === key ? "bg-[var(--p-brand-soft)] font-semibold text-[var(--p-brand)]" : "text-[var(--p-ink)] hover:bg-black/[0.04]"}`}>
            <SectionIcon tab={key}/><span className="flex-1">{TABS.find(t => t.key === key)?.label}</span>{tab === key && <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m5 12 4 4L19 6" strokeLinecap="round" strokeLinejoin="round"/></svg>}
          </button>)}
        </section>)}
      </nav>}
    </div>
  );
}

// Primeros pasos: el orden en que conviene rellenar Costes. Desaparece cuando
// están los cuatro hechos.
function FirstSteps({ data, onGo }: { data: Overview; onGo: (t: TabKey) => void }) {
  const products = data.categories.flatMap((c) => c.products);
  const steps: { tab: TabKey; title: string; hint: string; done: boolean }[] = [
    { tab: "proveedores", title: "Añade tus proveedores", hint: "A quién compras y cómo le pides (WhatsApp, email…).", done: data.suppliers.length > 0 },
    { tab: "ingredientes", title: "Da de alta los ingredientes con su precio", hint: "El precio de compra es la base del coste de cada plato.", done: data.ingredients.length > 0 },
    {
      tab: "escandallos",
      title: "Haz el escandallo de tus platos",
      hint: "Qué lleva cada plato y en qué cantidad: así sale lo que ganas.",
      done: products.some((p) => p.recipeLines.length > 0 || p.modifierGroups.some((g) => g.group.options.some((o) => o.recipeLines.length > 0))),
    },
    { tab: "inventario", title: "Controla el stock", hint: "Marca qué ingredientes cuentas para que se descuenten con cada venta.", done: data.ingredients.some((i) => i.trackStock) },
  ];
  const done = steps.filter((x) => x.done).length;
  if (done === steps.length) return null;
  const next = steps.findIndex((x) => !x.done);
  return (
    <section aria-label="Primeros pasos" className="mb-6 rounded-2xl bg-[var(--p-surface)] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold">Primeros pasos</h2>
        <span className="shrink-0 text-xs text-[var(--p-muted)]">
          {done} de {steps.length}
        </span>
      </div>
      <ol className="mt-3 space-y-1">
        {steps.map((x, i) => (
          <li key={x.tab}>
            <button type="button" onClick={() => onGo(x.tab)} className={`p-press flex w-full items-start gap-3 rounded-xl px-2 py-2 text-left hover:bg-black/[0.03] ${i === next ? "bg-[var(--p-brand-soft)]" : ""}`}>
              <span aria-hidden className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${x.done ? "bg-emerald-100 text-emerald-700" : i === next ? "bg-[var(--p-brand)] text-white" : "bg-black/[0.06] text-[var(--p-muted)]"}`}>
                {x.done ? "✓" : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-medium ${x.done ? "text-[var(--p-muted)] line-through" : ""}`}>{x.title}</span>
                {!x.done && <span className="block text-xs text-[var(--p-muted)]">{x.hint}</span>}
              </span>
              {!x.done && <span aria-hidden className="mt-0.5 text-[var(--p-faint)]">›</span>}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function CostesClient({ tenant }: { tenant: string }) {
  const [tab, setTab] = useState<TabKey>("rentabilidad");
  const [draft, setDraft] = useState<DraftOrder | null>(null);
  const [data, setData] = useState<Overview | null>(() => readPanelCache<Overview>(`costes:${tenant}`) ?? null);
  const [error, setError] = useState("");
  const api = `/api/admin/${tenant}/costs`;

  const reload = useCallback(async () => {
    try {
      const res = await fetch(`${api}/overview`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "No se pudieron cargar los datos");
      setData(json as Overview);
      writePanelCache(`costes:${tenant}`, json as Overview);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar los datos");
    }
  }, [api, tenant]);

  useEffect(() => {
    reload();
  }, [reload]);

  // Enlace directo a una pestaña (p. ej. el aviso de stock → ?tab=compras, o un enlace de NORA).
  useTabFromUrl(TAB_KEYS, setTab);

  return (
    <div className="text-[var(--p-ink)]">
      <SaveBarHost />
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Costes y margen</h1>
      <p className="mt-1 hidden text-sm sm:block text-[var(--p-muted)]">Escandallos, ingredientes y lo que ganas en cada plato</p>

      <MobileCostNavigation tab={tab} onChange={(key) => { setTab(key); setDraft(null); }} />
      <nav aria-label="Secciones de costes" className="mt-6 mb-6 hidden md:flex w-fit max-w-full flex-wrap gap-1 rounded-[22px] bg-black/[0.05] p-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => {
              setTab(t.key);
              setDraft(null);
            }}
            aria-current={tab === t.key ? "page" : undefined}
            className={`p-press shrink-0 rounded-full px-4 py-1.5 text-sm font-medium transition-colors duration-300 ${
              tab === t.key ? "bg-[var(--p-surface)] text-[var(--p-ink)] shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-[var(--p-muted)] hover:text-[var(--p-ink)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {data && <FirstSteps data={data} onGo={setTab} />}
      {error && <div className="mb-4 rounded-2xl bg-[var(--p-accent-soft)] px-4 py-3 text-sm text-[var(--p-accent)]">{error}</div>}
      {!data ? (
        !error && <div className="py-16 text-center text-[var(--p-muted)]">Cargando…</div>
      ) : tab === "rentabilidad" ? (
        <Rentabilidad data={data} api={api} onSaved={reload} onGoToRecipes={() => setTab("escandallos")} />
      ) : tab === "compras" ? (
        <Compras data={data} api={api} onSaved={reload} onGoToReports={() => setTab("informes")} draft={draft} />
      ) : tab === "prevision" ? (
        <Prevision
          data={data}
          api={api}
          onOrder={(d) => {
            setDraft(d);
            setTab("compras");
          }}
        />
      ) : tab === "informes" ? (
        <Informes data={data} onGoToRecipes={() => setTab("escandallos")} />
      ) : tab === "inventario" ? (
        <Inventario data={data} api={api} onSaved={reload} onGoToIngredients={() => setTab("ingredientes")} />
      ) : tab === "escandallos" ? (
        <Escandallos data={data} api={api} onSaved={reload} onGoToIngredients={() => setTab("ingredientes")} />
      ) : tab === "elaboraciones" ? (
        <Elaboraciones data={data} api={api} onSaved={reload} onGoToIngredients={() => setTab("ingredientes")} />
      ) : tab === "consumibles" ? (
        <Consumibles data={data} api={api} onSaved={reload} />
      ) : tab === "ingredientes" ? (
        <Ingredientes data={data} api={api} onSaved={reload} />
      ) : (
        <Proveedores data={data} api={api} onSaved={reload} />
      )}
    </div>
  );
}
