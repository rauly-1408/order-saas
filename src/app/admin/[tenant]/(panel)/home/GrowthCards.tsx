"use client";
import NoraCheckmark from "@/app/components/NoraCheckmark";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import type { CardArt, GrowthCard, Insight } from "./cards";
import { BizumLogo, GoogleG } from "./BrandLogos";

// Tarjetas del Inicio: ideas para personalizar la tienda (estilo Shopify).
// Cada una se puede cerrar con ✕ (se recuerda en este navegador).
// Ver docs/INICIO.md

const FIRST = 6;
const storageKey = (tenant: string) => `inicio-ocultas:${tenant}`;

// Tarjetas cerradas, leídas de localStorage sin desajustes al hidratar.
const listeners = new Set<() => void>();
function readHidden(tenant: string): string {
  try {
    return localStorage.getItem(storageKey(tenant)) ?? "";
  } catch {
    return "";
  }
}
function useHidden(tenant: string) {
  const raw = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => readHidden(tenant),
    () => ""
  );
  const hidden = new Set(raw ? raw.split(",") : []);
  const write = (next: Set<string>) => {
    try {
      localStorage.setItem(storageKey(tenant), [...next].join(","));
    } catch {}
    listeners.forEach((l) => l());
  };
  return {
    hidden,
    hide: (id: string) => write(new Set([...hidden, id])),
    reset: () => write(new Set()),
  };
}

export default function GrowthCards({ tenant, cards, total, insight }: { tenant: string; cards: GrowthCard[]; total: number; insight: Insight | null }) {
  const { hidden, hide, reset } = useHidden(tenant);
  const [all, setAll] = useState(false);
  const visible = cards.filter((c) => !hidden.has(c.id));
  // En el móvil van todas en un carrusel (una fila); en pantallas grandes, rejilla con «Ver más».
  const shown = visible;
  const done = total - cards.length;

  return (
    <section className="mt-8 sm:mt-10">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2 px-1">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Haz tuya tu tienda</h2>
          <p className="text-sm text-[var(--p-muted)]">
            {cards.length === 0 ? "Has activado todo. ¡Tu tienda está completa!" : `${done} de ${total} cosas hechas. Ideas para vender más:`}
          </p>
        </div>
        {hidden.size > 0 && cards.some((c) => hidden.has(c.id)) && (
          <button type="button" onClick={reset} className="p-press inline-flex min-h-11 shrink-0 items-center rounded-full bg-black/[0.05] px-4 text-sm font-semibold text-[var(--p-ink)] hover:bg-black/[0.08]">
            Mostrar las ocultas
          </button>
        )}
      </div>
      <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-black/[0.06]" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Tienda personalizada">
        <div className="h-full rounded-full bg-[var(--p-brand)] transition-[width] duration-700" style={{ width: `${Math.round((done / total) * 100)}%` }} />
      </div>

      <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3">
        {insight && <InsightCard tenant={tenant} insight={insight} />}
        {shown.map((c, i) => (
          // p-rise va en el envoltorio: su animación fija el transform y anularía el hover.
          <div key={c.id} className={`p-rise w-[78%] shrink-0 snap-start sm:w-auto ${!all && i >= FIRST ? "sm:hidden" : ""}`} style={{ "--i": i } as React.CSSProperties}>
            <article className="group p-lift relative flex h-full flex-col overflow-hidden rounded-[22px] bg-[var(--p-surface)] ring-1 ring-[var(--p-line)]">
            {/* Ocultar: siempre a mano en el móvil; en el ordenador aparece al pasar el ratón */}
            <button
              type="button"
              onClick={() => hide(c.id)}
              aria-label={`Ocultar «${c.title}»`}
              title="Ocultar"
              className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-white/70 text-[var(--p-muted)] backdrop-blur transition-opacity hover:bg-white hover:text-[var(--p-ink)] focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
            >
              <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden>
                <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
            <div className="m-2 mb-0 flex h-28 items-center justify-center overflow-hidden sm:h-32 rounded-2xl bg-[var(--p-warm)] bg-[linear-gradient(160deg,transparent,rgba(255,255,255,0.45))]" aria-hidden>
              <div className="transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-1 group-hover:scale-[1.06] motion-reduce:transition-none motion-reduce:group-hover:transform-none">
                <Art kind={c.art} />
              </div>
            </div>
            <div className="flex flex-1 flex-col px-5 pt-4 pb-5">
              <h3 className="text-[15px] font-semibold leading-snug tracking-[-0.01em]">{c.title}</h3>
              <p className="mt-1 flex-1 text-sm leading-relaxed text-[var(--p-muted)]">{c.text}</p>
              <Link href={c.href} className="p-press group/cta mt-4 inline-flex items-center gap-1.5 self-start rounded-full bg-[var(--p-brand)] px-4 py-2 text-sm font-semibold text-white">
                {c.cta}
                <span aria-hidden className="transition-transform group-hover/cta:translate-x-0.5">→</span>
              </Link>
            </div>
            </article>
          </div>
        ))}
      </div>

      {visible.length > FIRST && (
        <div className="mt-4 hidden text-center sm:block">
          <button type="button" onClick={() => setAll(!all)} className="p-press rounded-full border border-[var(--p-line)] bg-[var(--p-surface)] px-5 py-2 text-sm font-medium">
            {all ? "Ver menos" : `Ver ${visible.length - FIRST} ideas más`}
          </button>
        </div>
      )}
    </section>
  );
}

// «Las ventas de X aumentaron»: el producto estrella de la semana con su línea diaria.
function InsightCard({ tenant, insight }: { tenant: string; insight: Insight }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 280;
  const H = 96;
  const pad = 8;
  const max = Math.max(...insight.daily.map((d) => d.units), 1);
  const x = (i: number) => pad + (i * (W - pad * 2)) / (insight.daily.length - 1);
  const y = (u: number) => H - pad - (u / max) * (H - pad * 2);
  const path = insight.daily.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.units).toFixed(1)}`).join(" ");
  const last = insight.daily.length - 1;
  const at = hover ?? last;
  const up = insight.growthPct !== null && insight.growthPct > 0;

  return (
    <div className="p-rise w-[86%] shrink-0 snap-start sm:col-span-2 sm:w-auto lg:col-span-1">
    <article className="p-lift flex h-full flex-col overflow-hidden rounded-[22px] bg-[var(--p-brand)] text-white">
      <div className="p-5 pb-0">
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-white/60">★ Tu producto estrella · 7 días</p>
        <h3 className="mt-1.5 text-lg font-semibold leading-snug tracking-[-0.01em]">
          {insight.name}: {insight.units} {insight.units === 1 ? "vendido" : "vendidos"}
        </h3>
        <p className="mt-1 text-sm text-white/75">
          {insight.growthPct === null
            ? "La semana anterior no se vendió. ¿Lo destacas en la carta?"
            : up
              ? `▲ ${insight.growthPct} % más que la semana anterior. Destácalo para vender aún más.`
              : insight.growthPct === 0
                ? "Igual que la semana anterior."
                : `▼ ${Math.abs(insight.growthPct)} % menos que la semana anterior. Una promoción puede ayudar.`}
        </p>
      </div>
      <div className="relative px-3 pt-3">
        {/* Se estira a todo el ancho (preserveAspectRatio="none") para que cada punto caiga
            encima de su día; el punto va aparte para que no se deforme. */}
        <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-24 w-full" role="img" aria-label={`Unidades por día: ${insight.daily.map((d) => `${d.label} ${d.units}`).join(", ")}`} onMouseLeave={() => setHover(null)}>
          <line x1={pad} x2={W - pad} y1={H - pad} y2={H - pad} stroke="currentColor" strokeOpacity={0.2} vectorEffect="non-scaling-stroke" />
          <path d={`${path} L${x(last).toFixed(1)},${H - pad} L${x(0).toFixed(1)},${H - pad} Z`} fill="currentColor" fillOpacity={0.1} />
          <path d={path} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <line x1={x(at)} x2={x(at)} y1={pad} y2={H - pad} stroke="currentColor" strokeOpacity={hover === null ? 0 : 0.35} vectorEffect="non-scaling-stroke" />
          {insight.daily.map((d, i) => (
            <rect key={i} x={x(i) - (W - pad * 2) / 12} y={0} width={(W - pad * 2) / 6} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} />
          ))}
        </svg>
          <span aria-hidden className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--p-brand)] bg-white" style={{ left: `${(x(at) / W) * 100}%`, top: `${(y(insight.daily[at].units) / H) * 100}%` }} />
        </div>
        <div className="relative h-4 text-[11px] text-white/50">
          {insight.daily.map((d, i) => (
            <span key={i} className={`absolute -translate-x-1/2 ${i === at ? "font-semibold text-white" : ""}`} style={{ left: `${(x(i) / W) * 100}%` }}>
              {d.label}
            </span>
          ))}
        </div>
        <p className="mt-1 px-1 text-xs text-white/70" aria-live="polite">
          {insight.daily[at].label}: <b className="tabular-nums">{insight.daily[at].units}</b> {insight.daily[at].units === 1 ? "unidad" : "unidades"}
        </p>
      </div>
      <div className="flex flex-wrap gap-2 p-5 pt-3">
        <Link href={`/admin/${tenant}/carta`} className="p-press inline-flex min-h-10 items-center rounded-full border border-white bg-white px-4 text-sm font-semibold leading-none text-[var(--p-brand)]">
          Destacar en la carta
        </Link>
        <Link href={`/admin/${tenant}/informes`} className="p-press inline-flex min-h-10 items-center rounded-full border border-white/25 px-4 text-sm font-semibold leading-none text-white">
          Ver informes
        </Link>
      </div>
    </article>
    </div>
  );
}

// Mini-ilustraciones hechas con CSS, con los colores del panel.
const box = "rounded-xl bg-white shadow-[0_2px_8px_rgba(0,0,0,0.08)]";
const bar = (w: string, c = "bg-black/10") => <span className={`block h-1.5 rounded-full ${c} ${w}`} />;

function Art({ kind }: { kind: CardArt }) {
  switch (kind) {
    case "payments":
      return (
        <div className="flex items-center gap-3">
          <div className="h-14 w-24 rotate-[-6deg] rounded-xl bg-[var(--p-brand)] p-2 shadow-lg">
            <span className="block h-2.5 w-4 rounded-sm bg-amber-300" />
            <span className="mt-4 block h-1 w-14 rounded-full bg-white/60" />
          </div>
          <div className={`${box} px-3 py-2.5`}>
            <BizumLogo className="h-4 w-auto" />
          </div>
        </div>
      );
    case "brand":
      return (
        <div className={`${box} w-40 overflow-hidden`}>
          <div className="h-8 bg-[var(--p-brand)]" />
          <div className="-mt-4 ml-3 h-8 w-8 rounded-full border-2 border-white bg-[var(--p-accent)]" />
          <div className="space-y-1.5 p-3 pt-2">
            {bar("w-20")}
            <div className="flex gap-1.5">
              {["bg-[var(--p-brand)]", "bg-[var(--p-accent)]", "bg-amber-300", "bg-emerald-400"].map((c) => (
                <span key={c} className={`h-3 w-3 rounded-full ${c}`} />
              ))}
            </div>
          </div>
        </div>
      );
    case "photos":
      return (
        <div className="flex gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className={`${box} h-16 w-14 p-1.5 ${i === 1 ? "-translate-y-2" : ""}`}>
              <div className={`flex h-9 items-center justify-center rounded-md ${i === 2 ? "border-2 border-dashed border-black/15 bg-transparent" : "bg-[var(--p-brand-soft)] text-[var(--p-brand)]"}`}>
                {i === 0 && <Burger />}
                {i === 1 && <Drink />}
                {i === 2 && <span className="text-sm text-black/30">+</span>}
              </div>
              <span className="mt-1.5 block">{bar("w-8")}</span>
            </div>
          ))}
        </div>
      );
    case "english":
      return (
        <div className="flex items-center gap-2">
          <div className={`${box} px-3 py-2 text-sm font-semibold`}>Mollete</div>
          <span className="text-[var(--p-muted)]">→</span>
          <div className={`${box} px-3 py-2 text-sm font-semibold text-[var(--p-brand)]`}>Mollete 🇬🇧</div>
        </div>
      );
    case "delivery":
      return (
        <div className="relative h-20 w-44">
          <svg viewBox="0 0 176 80" className="absolute inset-0" aria-hidden>
            <path d="M16 64 C 60 64, 70 16, 160 16" fill="none" stroke="var(--p-brand)" strokeWidth="2" strokeDasharray="5 5" />
          </svg>
          <span className="absolute bottom-2 left-0 text-2xl">🏪</span>
          <span className="absolute left-[72px] top-5 text-2xl">🛵</span>
          <span className="absolute right-0 top-0 text-2xl">🏠</span>
        </div>
      );
    case "combos":
      return (
        <div className={`${box} flex items-center gap-2 px-4 py-3 text-2xl`}>
          🥪<span className="text-sm text-[var(--p-muted)]">+</span>🥤<span className="text-sm text-[var(--p-muted)]">+</span>🍟
          <span className="ml-1 rounded-full bg-[var(--p-brand)] px-2 py-0.5 text-xs font-semibold text-white">9,90 €</span>
        </div>
      );
    case "loyalty":
      return (
        <div className={`${box} w-40 p-3`}>
          {bar("w-16")}
          <div className="mt-2.5 grid grid-cols-5 gap-1.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={`flex aspect-square items-center justify-center rounded-full text-[10px] ${i < 3 ? "bg-[var(--p-brand)] text-white" : i === 4 ? "bg-amber-300" : "border border-dashed border-black/20"}`}>
                {i < 3 ? <NoraCheckmark /> : i === 4 ? "🎁" : ""}
              </span>
            ))}
          </div>
        </div>
      );
    case "promo":
      return (
        <div className="rotate-[-4deg] rounded-xl border-2 border-dashed border-[var(--p-accent)] bg-white px-5 py-3 text-center shadow-[0_2px_8px_rgba(0,0,0,0.08)]">
          <p className="text-2xl font-bold text-[var(--p-accent)]">-10 %</p>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--p-muted)]">los martes</p>
        </div>
      );
    case "giftcard":
      return (
        <div className="flex h-20 w-36 rotate-[4deg] items-start justify-between gap-2 rounded-xl bg-[var(--p-accent)] p-2.5 text-white shadow-lg">
          <span className="text-[10px] font-semibold uppercase leading-[1.15] tracking-wide opacity-80">
            Tarjeta
            <br />
            regalo
          </span>
          {/* El importe, debajo del regalo */}
          <span className="flex flex-col items-end gap-1.5">
            <span className="text-lg leading-none">🎁</span>
            <span className="text-lg font-bold leading-none">25 €</span>
          </span>
        </div>
      );
    case "domain":
      return (
        <div className={`${box} w-48 overflow-hidden`}>
          <div className="flex items-center gap-1 bg-black/[0.04] px-2 py-1.5">
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-1.5 w-1.5 rounded-full bg-black/20" />
            ))}
            <span className="ml-1 flex-1 truncate rounded bg-white px-2 py-0.5 text-[10px] text-[var(--p-muted)]">🔒 pedidos.tulocal.com</span>
          </div>
          <div className="space-y-1.5 p-3">
            {bar("w-24", "bg-[var(--p-brand)] opacity-40")}
            {bar("w-32")}
          </div>
        </div>
      );
    case "team":
      return (
        <div className="flex -space-x-3">
          {["bg-[var(--p-brand)]", "bg-[var(--p-accent)]", "bg-amber-400", "bg-emerald-500"].map((c, i) => (
            <span key={c} className={`flex h-12 w-12 items-center justify-center rounded-full border-[3px] border-[var(--p-warm)] text-sm font-semibold text-white ${c}`}>
              {i === 3 ? "+" : ["T", "C", "S"][i]}
            </span>
          ))}
        </div>
      );
    case "tips":
      return (
        <div className={`${box} p-3`}>
          {bar("w-14")}
          <div className="mt-2 flex gap-1.5 text-xs font-semibold">
            {["5 %", "10 %", "15 %"].map((t, i) => (
              <span key={t} className={`rounded-full px-2.5 py-1 ${i === 1 ? "bg-[var(--p-brand)] text-white" : "border border-black/10"}`}>
                {t}
              </span>
            ))}
          </div>
        </div>
      );
    case "reviews":
      return (
        <div className={`${box} flex items-center gap-3 px-4 py-3`}>
          <GoogleG className="h-8 w-8 shrink-0" />
          <div>
            <p className="text-lg leading-none tracking-widest text-amber-400">★★★★★</p>
            <span className="mt-1.5 block">{bar("w-20")}</span>
          </div>
        </div>
      );
    case "business":
      return (
        <div className={`${box} w-40 space-y-2 p-3`}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-2">
              <span className={`flex h-4 w-4 items-center justify-center rounded-full text-[9px] ${i < 2 ? "bg-emerald-500 text-white" : "border border-dashed border-black/25"}`}>{i < 2 ? <NoraCheckmark /> : ""}</span>
              {bar(i === 1 ? "w-16" : "w-20")}
            </div>
          ))}
        </div>
      );
  }
}

// Siluetas de producto para la tarjeta «productos sin foto» (dibujadas aquí).
function Burger() {
  return (
    <svg viewBox="0 0 32 24" className="h-6 w-8 opacity-70" aria-hidden>
      <path d="M4 11c0-5 5.5-8 12-8s12 3 12 8z" fill="currentColor" />
      <rect x="3" y="12.5" width="26" height="3" rx="1.5" fill="currentColor" opacity="0.55" />
      <path d="M4 17h24v1.5c0 1.9-1.6 3.5-3.5 3.5h-17C5.6 22 4 20.4 4 18.5z" fill="currentColor" />
    </svg>
  );
}
function Drink() {
  return (
    <svg viewBox="0 0 24 28" className="h-7 w-6 opacity-70" aria-hidden>
      <path d="M13 1l3 0-2 7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M4 8h16l-1.8 17.2c-.1 1-.9 1.8-2 1.8H7.8c-1 0-1.9-.8-2-1.8z" fill="currentColor" />
      <rect x="3" y="7" width="18" height="2.5" rx="1.2" fill="currentColor" />
    </svg>
  );
}
