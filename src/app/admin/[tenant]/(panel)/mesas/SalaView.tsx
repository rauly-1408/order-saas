"use client";

import NoraSelect from "@/app/components/NoraSelect";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Activity, ArrowDown, Maximize, Minus, Plus, ZoomIn } from "lucide-react";
import { loadLocal, saveLocal } from "../outbox";
import { FIXTURE_NAMES, fixtureCorner } from "@/app/lib/floorPlanDesign";
import { FIXTURE_MARKER_STYLE, FixtureIcon, Sheet, euros, hhmm, minutesSince, type Fixture, type Table } from "./shared";

// La sala en servicio: resumen arriba, filtros, el plano con las mesas dibujadas
// (sillas por plaza, comensales, tiempo con color y camarero) y, al lado, la
// lista de mesas abiertas con la ficha de la mesa elegida y sus acciones.
// En el móvil la ficha sale desde abajo. Ver docs/MESAS.md

export type QuickAction = "view" | "round" | "pay" | "bill";
type Filter = "all" | "free" | "busy" | "bill" | "reserved";

const compactFilterLabels: Partial<Record<Filter, string>> = { reserved: "Reservadas", bill: "Piden cuenta" };

const mins = (iso: string, now: number) => Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
// Tiempo de la mesa: verde hasta 45 min, ámbar hasta 90, rojo después.
function timeTone(m: number): string {
  if (m >= 90) return "bg-red-500 text-white";
  if (m >= 45) return "bg-amber-400 text-amber-950";
  return "bg-emerald-500 text-white";
}
const initials = (name: string | null) =>
  (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

// Sillas alrededor de una mesa cuadrada según las plazas (hasta 8).
type Slot = { side: "t" | "b" | "l" | "r"; at: number };
function chairSlots(seats: number): Slot[] {
  const n = Math.max(1, Math.min(seats, 8));
  if (n === 1) return [{ side: "b", at: 50 }];
  if (n === 2) return [{ side: "l", at: 50 }, { side: "r", at: 50 }];
  if (n === 3) return [{ side: "t", at: 50 }, { side: "l", at: 50 }, { side: "r", at: 50 }];
  if (n === 4) return [{ side: "t", at: 50 }, { side: "b", at: 50 }, { side: "l", at: 50 }, { side: "r", at: 50 }];
  if (n <= 6) {
    const s: Slot[] = [{ side: "t", at: 32 }, { side: "t", at: 68 }, { side: "b", at: 32 }, { side: "b", at: 68 }, { side: "l", at: 50 }];
    return n === 6 ? [...s, { side: "r", at: 50 }] : s;
  }
  const all: Slot[] = [{ side: "t", at: 32 }, { side: "t", at: 68 }, { side: "b", at: 32 }, { side: "b", at: 68 }, { side: "l", at: 35 }, { side: "l", at: 65 }, { side: "r", at: 35 }, { side: "r", at: 65 }];
  return all.slice(0, n);
}

function Chair({ side, at, busy }: { side: "t" | "b" | "l" | "r"; at: number; busy: boolean }) {
  const pos =
    side === "t" ? { left: `${at}%`, top: "2%", transform: "translateX(-50%)" } : side === "b" ? { left: `${at}%`, bottom: "2%", transform: "translateX(-50%)" } : side === "l" ? { top: `${at}%`, left: "2%", transform: "translateY(-50%)" } : { top: `${at}%`, right: "2%", transform: "translateY(-50%)" };
  const size = side === "t" || side === "b" ? "h-[11%] w-[26%]" : "h-[26%] w-[11%]";
  return <span aria-hidden style={pos} className={`absolute rounded-full ${size} ${busy ? "bg-[var(--p-brand)] opacity-35" : "bg-black/12"}`} />;
}

// Elementos fijos dibujados en el plano (barra con aspecto de madera, pared, texto).
export function FixtureView({ f, aspect = 4 / 3 }: { f: Fixture; aspect?: number }) {
  const style = { left: `${f.x}%`, top: `${f.y}%`, width: `${f.w}%`, height: `${f.h}%`, borderRadius: fixtureCorner(f), rotate: `${f.rotation ?? 0}deg` };
  const tall = f.h > f.w * aspect * 1.5;
  if (f.kind === "LABEL")
    return (
      <div aria-hidden style={style} className="pointer-events-none absolute flex items-center justify-center text-center text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--p-muted)] sm:text-xs">
        {f.label}
      </div>
    );
  if (f.kind === "DOOR" || f.kind === "BATHROOM") return (
    <div role="img" aria-label={f.label || FIXTURE_NAMES[f.kind]} title={f.label || FIXTURE_NAMES[f.kind]} style={style} className={`pointer-events-none absolute grid place-items-center overflow-hidden rounded-lg ${FIXTURE_MARKER_STYLE}`}>
      <FixtureIcon kind={f.kind} className="h-3/4 max-h-7 w-3/4 max-w-7" />
    </div>
  );
  if (f.kind === "WALL") return <div aria-hidden style={style} className="pointer-events-none absolute rounded-sm bg-neutral-700/80" />;
  return (
    <div aria-hidden style={style} className="pointer-events-none absolute flex items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br from-[#9a6b4b] to-[#6e4a33] text-center text-[10px] font-bold uppercase tracking-[0.2em] text-[#fbf3ea] shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_4px_10px_-4px_rgba(0,0,0,0.45)] ring-1 ring-black/20 sm:text-xs">
      <span className={tall ? "[writing-mode:vertical-rl]" : ""}>{f.label}</span>
    </div>
  );
}

// Una mesa del plano: tablero con sus sillas, o taburete redondo.
function TableTile({ t, now, selected, dimmed, compact = false, onTap }: { t: Table; compact?: boolean; now: number; selected: boolean; dimmed: boolean; onTap: () => void }) {
  const o = t.open;
  const m = o ? mins(o.openedAt, now) : 0;
  const round = t.shape === "ROUND";
  const externalName = compact && t.name.length > 5;
  const occupiedSize = compact && o && t.shape !== "RECTANGLE"
    ? round
      ? t.seats === 1 ? "@max-[34rem]/floor:min-w-8!" : "@max-[34rem]/floor:min-w-10!"
      : "@max-[34rem]/floor:min-w-12!"
    : "";
  const hideOnCompactFloor = compact ? "@max-[34rem]/floor:hidden" : "";
  const joined = Boolean(o?.joinedTo); // junta a otra mesa: los datos van en la principal
  const surface = !o ? (t.reservation ? "bg-blue-50 text-blue-900 ring-2 ring-blue-400" : "bg-white text-[var(--p-ink)] ring-1 ring-black/10") : o.billRequested ? "bg-amber-300 text-amber-950 ring-2 ring-amber-500" : "bg-[var(--p-brand)] text-white";
  return (
    <button
      type="button"
      onClick={onTap}
      aria-pressed={selected}
      title={t.name}
      aria-label={`Mesa ${t.name}${o?.label ? ` (${o.label})` : ""}${o?.joinedTo ? `, junta con la mesa ${o.joinedTo}` : ""}: ${o ? `${o.billRequested ? "pide la cuenta" : "ocupada"}, ${o.guests ?? "?"} comensales, ${m} minutos, ${euros(o.totalCents)}` : `libre, ${t.seats} plazas${t.reservation ? `, reservada a las ${hhmm(t.reservation.at)} para ${t.reservation.name}` : ""}`}`}
      style={{ left: `${t.posX}%`, top: `${t.posY}%` }}
      className={`p-press absolute ${t.shape === "RECTANGLE" ? "aspect-[3/2]" : "aspect-square"} -translate-x-1/2 -translate-y-1/2 transition-opacity ${round && t.seats === 1 ? "w-[4%] min-w-[25px] max-w-[52px]" : t.shape === "RECTANGLE" ? "w-[12%] min-w-[65px] max-w-[145px]" : compact ? (round ? "min-h-0 w-[min(7%,calc(var(--floor-height,600px)*0.12))] min-w-7 max-w-[80px]" : "min-h-0 w-[min(10%,calc(var(--floor-height,600px)*0.16))] min-w-8 max-w-[120px]") : round ? "w-[7%] min-w-[44px] max-w-[80px]" : "w-[10%] min-w-[56px] max-w-[120px]"} ${occupiedSize} ${dimmed ? "opacity-30" : ""}`}
    >
      {!round && <span className={`pointer-events-none absolute inset-0 ${o ? hideOnCompactFloor : ""}`} style={{ rotate: `${t.rotation ?? 0}deg` }}>
        {chairSlots(t.seats).map((c, i) => <Chair key={i} side={c.side} at={c.at} busy={Boolean(o)} />)}
      </span>}
      <span
        style={{ rotate: round ? undefined : `${t.rotation ?? 0}deg` }}
        className={`absolute flex flex-col items-center justify-center overflow-hidden text-center shadow-[0_3px_10px_-3px_rgba(0,0,0,0.3)] ${round ? "inset-0 rounded-full" : "inset-[15%] rounded-xl"} ${surface} ${compact && o && !round ? "@max-[34rem]/floor:inset-[7%]" : ""} ${selected ? "outline outline-[3px] outline-offset-2 outline-[var(--p-ink)]" : ""}`}
      >
        <span className="flex min-w-0 max-w-full flex-col items-center px-0.5" style={{ rotate: round ? undefined : `${-(t.rotation ?? 0)}deg` }}>
        <span className={`max-w-full truncate text-[13px] font-bold leading-none sm:text-base ${compact && o ? "@max-[34rem]/floor:text-sm" : ""} ${externalName ? "hidden @min-[34rem]/floor:block" : ""}`}>{t.name}</span>
        {o ? (
          !joined && <span className={`mt-0.5 flex items-center gap-0.5 text-[9px] font-semibold leading-none opacity-90 sm:text-[11px] ${compact ? "@max-[34rem]/floor:text-[11px]" : ""}`}>
            <PersonIcon />
            {o.guests ?? "?"}
          </span>
        ) : (
          !round && <span className={`mt-0.5 whitespace-nowrap text-[9px] leading-none text-[var(--p-faint)] sm:text-[11px] ${compact ? "hidden @min-[34rem]/floor:block" : ""}`}>{t.seats} pax</span>
        )}
        </span>
      </span>
      {externalName && (
        <span aria-hidden className={`pointer-events-none absolute left-1/2 z-10 w-max max-w-24 -translate-x-1/2 break-words rounded-md bg-white/95 px-1.5 py-0.5 text-center text-[10px] font-bold leading-tight text-[var(--p-ink)] shadow-sm @min-[34rem]/floor:hidden ${(t.posY ?? 0) > 85 ? "bottom-full mb-1" : "top-full mt-1"}`}>
          {t.name}
        </span>
      )}
      {!o && t.reservation && (
        <span className="absolute -top-1 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-blue-600 px-1.5 py-0.5 text-[9px] font-bold tabular-nums leading-none text-white shadow sm:text-[10px]">📅 {hhmm(t.reservation.at)}</span>
      )}
      {o?.joinedTo ? (
        <span className={`absolute -bottom-2 left-1/2 z-10 max-w-[140%] -translate-x-1/2 truncate whitespace-nowrap rounded-full bg-[var(--p-ink)] px-1.5 py-0.5 text-[9px] font-semibold leading-none text-white shadow sm:text-[10px] ${hideOnCompactFloor}`}>con {o.joinedTo}</span>
      ) : o?.label && (
        <span className={`absolute -bottom-2 left-1/2 z-10 max-w-[140%] -translate-x-1/2 truncate rounded-full bg-[var(--p-ink)] px-1.5 py-0.5 text-[9px] font-semibold leading-none text-white shadow sm:text-[10px] ${hideOnCompactFloor}`}>{o.label}</span>
      )}
      {o && !joined && (
        <span className={`absolute -top-1 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[9px] font-bold tabular-nums leading-none shadow sm:text-[10px] ${compact ? "@max-[34rem]/floor:bottom-full @max-[34rem]/floor:top-auto @max-[34rem]/floor:mb-0.5 @max-[34rem]/floor:text-[11px]" : ""} ${timeTone(m)}`}>{m < 60 ? `${m}′` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`}</span>
      )}
      {o?.waiter && !round && !joined && (
        <span title={o.waiter} className={`absolute -bottom-1 -right-1 z-10 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--p-ink)] px-1 text-[9px] font-bold text-white shadow ring-2 ring-white ${hideOnCompactFloor}`}>
          {initials(o.waiter)}
        </span>
      )}
      {o && !joined && preparation(t) && <span className={`absolute -left-1 -bottom-1 z-10 rounded-full bg-white px-1 text-[9px] font-bold text-emerald-800 shadow ${hideOnCompactFloor}`}>{o.readyUnits}/{o.lines}</span>}
      {o?.billRequested && <span aria-hidden className={`absolute -right-1 -top-1 z-10 flex h-5 w-5 animate-pulse items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-white shadow ring-2 ring-white ${hideOnCompactFloor}`}>€</span>}
    </button>
  );
}

function preparation(t: Table) {
  const o = t.open;
  if (!o || o.pending || o.readyUnits == null || !o.lines) return null;
  return o.readyUnits >= o.lines ? "Todo listo" : `${o.readyUnits}/${o.lines} listos`;
}

function PersonIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="h-[1em] w-[1em] fill-current">
      <circle cx="8" cy="5" r="3" />
      <path d="M2.5 14c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5z" />
    </svg>
  );
}

// En móvil el listado sigue el scroll del panel, sin una segunda área de scroll.
function MobileTableList({ count, children }: { count: number; children: ReactNode }) {
  const end = useRef<HTMLDivElement>(null);
  const [moreBelow, setMoreBelow] = useState(false);

  useEffect(() => {
    const marker = end.current;
    if (!marker || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      const top = entry.rootBounds?.top ?? 0;
      setMoreBelow(!entry.isIntersecting && entry.boundingClientRect.bottom > top);
    });
    observer.observe(marker);
    return () => observer.disconnect();
  }, []);

  return (
    <div>
      {count > 0 && (
        <div className="flex items-center justify-between gap-2 px-1 pb-1 text-xs text-[var(--p-muted)]">
          <span>{count} {count === 1 ? "mesa" : "mesas"}</span>
          {moreBelow && (
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--p-ink)]">
              <ArrowDown aria-hidden="true" size={14} /> Desliza para ver más mesas
            </span>
          )}
        </div>
      )}
      {children}
      <div ref={end} aria-hidden="true" className="h-px" />
    </div>
  );
}

export default function SalaView({
  compact = false,
  preserveAspect = false,
  preferenceKey,
  zone,
  tables,
  allTables,
  fixtures,
  sees,
  canCharge = true,
  now,
  onOpenFree,
  onAction,
}: {
  compact?: boolean;
  preserveAspect?: boolean;
  preferenceKey?: string;
  zone?: string;
  tables: Table[];
  allTables: Table[];
  fixtures: Fixture[];
  sees: boolean;
  canCharge?: boolean;
  now: number;
  onOpenFree: (t: Table) => void;
  onAction: (t: Table, a: QuickAction) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [mode, setMode] = useState<"plan" | "list">(() =>
    preferenceKey && loadLocal(preferenceKey) === "list" ? "list" : "plan");
  const [magnification, setMagnification] = useState<{ zone?: string; factor: number }>();
  const [fitted, setFitted] = useState<{ width: number; height: number }>();
  const viewport = useRef<HTMLDivElement>(null);
  const planFooter = useRef<HTMLDivElement>(null);
  const inlineActivity = useRef<HTMLElement>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const hasPlan = fixtures.length > 0 || tables.some(t => t.posX != null && t.posY != null);
  const zoom = magnification?.zone === zone ? magnification?.factor ?? 1 : 1;

  useEffect(() => {
    const element = viewport.current;
    if (!compact || !element) return;
    const footer = planFooter.current;
    const visibleViewport = window.visualViewport;
    const measure = () => {
      if (!element.clientWidth) return;
      const panel = element.closest("main");
      const top = element.getBoundingClientRect().top + (panel?.scrollTop ?? 0) + window.scrollY;
      const bottom = visibleViewport?.scale === 1 ? visibleViewport.height + visibleViewport.offsetTop : window.innerHeight;
      const availableHeight = Math.max(100, bottom - top - (footer?.offsetHeight ?? 0) - 16);
      const width = Math.floor(Math.min(element.clientWidth, availableHeight * (preserveAspect ? 4 / 3 : 2.35)));
      const height = preserveAspect ? width * 0.75 : Math.floor(Math.min(width * 0.75, availableHeight));
      setFitted(current => current?.width === width && current.height === height ? current : { width, height });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (footer) observer.observe(footer);
    if (element.parentElement) observer.observe(element.parentElement);
    window.addEventListener("resize", measure);
    visibleViewport?.addEventListener("resize", measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      visibleViewport?.removeEventListener("resize", measure);
    };
  }, [compact, hasPlan, mode, preserveAspect, zone]);

  function chooseLayout(next: "plan" | "list") {
    setMode(next);
    if (preferenceKey) saveLocal(preferenceKey, next);
  }

  function adjustZoom(factor: number) {
    setMagnification({ zone, factor });
    if (factor === 1) viewport.current?.scrollTo(0, 0);
  }
  const [fit, setFit] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sheetFor, setSheetFor] = useState<string | null>(null); // ficha en el móvil

  // Las mesas juntas a otra cuenta no cuentan dos veces: va la principal.
  const busy = allTables.filter((t) => t.open && !t.open.joinedTo);
  const guests = busy.reduce((a, t) => a + (t.open?.guests ?? 0), 0);
  const seats = allTables.reduce((a, t) => a + t.seats, 0);
  const billing = busy.filter((t) => t.open?.billRequested).length;
  const openTotal = busy.reduce((a, t) => a + (t.open?.totalCents ?? 0), 0);
  const oldest = busy.reduce<Table | null>((a, t) => (!a || new Date(t.open!.openedAt) < new Date(a.open!.openedAt) ? t : a), null);
  const list = [...busy].sort((a, b) => new Date(a.open!.openedAt).getTime() - new Date(b.open!.openedAt).getTime());
  const selected = allTables.find((t) => t.id === selectedId && t.open) ?? null;
  const sheetTable = allTables.find((t) => t.id === sheetFor && t.open) ?? null;

  const matches = (t: Table) => filter === "all" || (filter === "free" ? !t.open && !t.reservation : filter === "reserved" ? !t.open && Boolean(t.reservation) : filter === "busy" ? Boolean(t.open) : Boolean(t.open?.billRequested));
  const placed = tables.filter((t) => t.posX != null && t.posY != null);
  const loose = tables.filter((t) => t.posX == null || t.posY == null);

  function tap(t: Table) {
    setActivityOpen(false);
    if (!t.open) return onOpenFree(t);
    setSelectedId(t.id);
    // Comparte el umbral del contenedor con la ficha lateral.
    const hasInlineDetail = compact
      ? Boolean(inlineActivity.current?.getClientRects().length)
      : window.matchMedia("(min-width: 1280px)").matches;
    if (!hasInlineDetail || activityOpen) setSheetFor(t.id);
  }

  const kpis: { label: string; value: string; tone?: string }[] = [
    { label: "Ocupadas", value: `${allTables.filter((t) => t.open).length}/${allTables.length}` },
    { label: "Comensales", value: seats ? `${guests}/${seats}` : `${guests}` },
    { label: "Piden la cuenta", value: String(billing), tone: billing ? "text-amber-600" : undefined },
    { label: "Más tiempo", value: oldest ? `${oldest.name} · ${minutesSince(oldest.open!.openedAt, now)}` : "—", tone: oldest && mins(oldest.open!.openedAt, now) >= 90 ? "text-red-600" : undefined },
    ...(sees ? [{ label: "En mesas", value: euros(openTotal) }] : []),
  ];
  const FILTERS: [Filter, string, number][] = [
    ["all", "Todas", tables.length],
    ["free", "Libres", tables.filter((t) => !t.open && !t.reservation).length],
    ["reserved", "Con reserva", tables.filter((t) => !t.open && t.reservation).length],
    ["busy", "Ocupadas", tables.filter((t) => t.open).length],
    ["bill", "Piden la cuenta", tables.filter((t) => t.open?.billRequested).length],
  ];

  const matchingTables = tables.filter(matches);
  const tableList = (
    <div>
      <div className={compact ? "grid grid-cols-2 gap-2 p-1 @min-[66rem]/sala:max-h-[50dvh] @min-[66rem]/sala:overflow-auto" : "grid grid-cols-2 gap-2 sm:grid-cols-3"}>
        {matchingTables.map(t => (
          <button key={t.id} type="button" onClick={() => tap(t)} className={`min-h-24 rounded-2xl p-3 text-left ${t.open?.billRequested ? "bg-amber-100 text-amber-950" : t.open ? "bg-[var(--p-brand)] text-white" : t.reservation ? "bg-blue-50 text-blue-900 ring-1 ring-blue-300" : "bg-[var(--p-surface)]"}`}>
            <span className="block break-words text-base font-bold sm:text-lg">Mesa {t.name}</span>
            <span className="block text-sm">{t.open?.billRequested ? "Pide la cuenta" : t.open ? "Ocupada" : t.reservation ? "Con reserva" : "Libre"}</span>
            <span className="block text-xs opacity-80">{t.open ? `${t.open.guests ?? "?"} pax · ${minutesSince(t.open.openedAt, now)}` : `${t.seats} plazas`}</span>
            {!t.open && t.reservation && <span className="block text-xs">Reserva · {hhmm(t.reservation.at)}</span>}
            {preparation(t) && <span className="mt-1 block text-xs font-semibold">{preparation(t)}</span>}
            {t.open && <span className="mt-1 block truncate text-xs">{[t.open.waiter, sees ? euros(t.open.totalCents) : null].filter(Boolean).join(" · ")}</span>}
          </button>
        ))}
      </div>
      {matchingTables.length === 0 && <p className="rounded-2xl bg-[var(--p-surface)] p-5 text-center text-sm text-[var(--p-muted)]">No hay mesas con este estado.</p>}
    </div>
  );

  const legend = (
    <div role="group" aria-label="Leyenda del plano" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--p-muted)]">
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden className="size-3 rounded bg-white ring-1 ring-black/15" /> Libre</span>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden className="size-3 rounded bg-[var(--p-brand)]" /> Ocupada</span>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden className="size-3 rounded bg-blue-50 ring-1 ring-blue-400" /> Con reserva</span>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden className="size-3 rounded bg-amber-300 ring-1 ring-amber-500" /> Pide la cuenta</span>
      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">Tiempo en mesa</span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap"><span aria-hidden className="size-2.5 rounded-full bg-emerald-500" /> &lt;45 min</span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap"><span aria-hidden className="size-2.5 rounded-full bg-amber-400" /> 45–89 min</span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap"><span aria-hidden className="size-2.5 rounded-full bg-red-500" /> ≥90 min</span>
      </span>
    </div>
  );
  const openTables = (
    <div className="rounded-2xl bg-[var(--p-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <p className="flex items-center justify-between border-b border-[var(--p-line)] px-4 py-3 text-sm font-semibold">
        Mesas abiertas <span className="text-xs font-normal text-[var(--p-muted)]">por orden de llegada</span>
      </p>
      {list.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-[var(--p-muted)]">Ninguna mesa abierta. Toca una mesa libre para abrirla.</p>
      ) : (
        <ul className="max-h-[50vh] divide-y divide-[var(--p-line)] overflow-y-auto">
          {list.map((t) => {
            const o = t.open!;
            const m = mins(o.openedAt, now);
            const name = t.name.trim();
            const characters = Array.from(name);
            const badge = characters.length > 4 ? characters[0].toLocaleUpperCase("es") : name;
            return (
              <li key={t.id}>
                <button type="button" onClick={() => tap(t)} className={`flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-black/[0.025] ${selectedId === t.id ? "bg-[var(--p-brand-soft)]" : ""}`}>
                  <span aria-hidden="true" title={t.name} className={`flex size-10 shrink-0 items-center justify-center overflow-hidden px-1 font-bold ${badge.length === 4 ? "text-xs" : "text-sm"} ${t.shape === "ROUND" ? "rounded-full" : "rounded-xl"} ${o.billRequested ? "bg-amber-300 text-amber-950" : "bg-[var(--p-brand)] text-white"}`}>
                    <span className="min-w-0 truncate">{badge}</span>
                  </span>
                  <span className="sr-only">Mesa {t.name}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {!!o.joined?.length && <span className="font-semibold">+ {o.joined.join(" + ")} · </span>}
                      {o.label && <span className="font-semibold text-[var(--p-brand)]">{o.label} · </span>}
                      {o.guests ?? "?"} pax · {o.lines} {o.lines === 1 ? "producto" : "productos"}
                    </span>
                    <span className="block truncate text-xs text-[var(--p-muted)]">{[t.zone, o.waiter, o.billRequested && "pide la cuenta"].filter(Boolean).join(" · ")}
                      {preparation(t) && <span className="font-semibold"> · {preparation(t)}</span>}
                      {o.pending && <span className="font-semibold text-amber-700"> · sin enviar</span>}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm font-semibold tabular-nums">{euros(o.totalCents)}</span>
                    <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${timeTone(m)}`}>{minutesSince(o.openedAt, now)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
  const activityStats = (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-2xl bg-[var(--p-surface)] p-3 text-xs">
            {kpis.filter(k => k.label !== "Ocupadas").map(k => <div key={k.label}>
              <dt className="text-[var(--p-muted)]">{k.label}</dt>
              <dd className={`mt-0.5 text-sm font-semibold tabular-nums ${k.tone ?? ""}`}>{k.value}</dd>
            </div>)}
          </dl>
  );

  return (
    <div className={compact ? "@container/sala mt-2" : "mt-4"}>
      {/* Resumen de la sala */}
      <div className={`${compact ? "hidden" : "grid"} grid-cols-2 gap-2 sm:gap-3 ${sees ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
        {kpis.map((k) => (
          <div key={k.label} className={`min-w-0 rounded-2xl bg-[var(--p-surface)] p-3 sm:p-4 ${k.label === "En mesas" ? "col-span-2 lg:col-span-1" : ""}`}>
            <p className="text-xs font-medium text-[var(--p-muted)]">{k.label === "En mesas" ? "Importe en mesas abiertas" : k.label}</p>
            <p className={`mt-1 break-words text-xl font-semibold tabular-nums ${k.tone ?? (k.label === "En mesas" ? "text-[var(--p-brand)]" : "")}`}>{k.value}</p>
          </div>
        ))}
      </div>

      <div className={compact ? "flex min-w-0 flex-wrap items-center justify-between gap-2 @min-[23rem]/sala:flex-nowrap @min-[28rem]/sala:gap-3" : ""}>
        {compact && (
          <div className="min-w-0 basis-full @min-[23rem]/sala:flex-1 @min-[23rem]/sala:basis-0 @min-[28rem]/sala:max-w-56 @min-[58rem]/sala:hidden">
            <NoraSelect aria-label="Estado de las mesas" value={filter} onChange={(event) => setFilter(event.target.value as Filter)}
              className="rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-2.5 text-sm font-semibold text-[var(--p-ink)] focus-visible:outline-2 focus-visible:outline-[var(--p-brand)]">
              {FILTERS.map(([key, label, count]) => <option key={key} value={key}>{compactFilterLabels[key] ?? label} · {count}</option>)}
            </NoraSelect>
          </div>
        )}
        <div className={compact ? "hidden min-w-0 gap-1 @min-[58rem]/sala:flex" : "mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap"} role="radiogroup" aria-label="Mostrar">
          {FILTERS.map(([k, label, n]) => (
            <button key={k} type="button" role="radio" aria-checked={filter === k} onClick={() => setFilter(k)} className={`p-press min-h-11 rounded-full px-3 text-sm font-semibold ${compact ? "shrink-0 whitespace-nowrap" : ""} ${filter === k ? "bg-[var(--p-brand)] text-white" : "bg-black/[0.05] text-[var(--p-ink)]"}`}>
              {label} <span className="tabular-nums opacity-70">{n}</span>
            </button>
          ))}
        </div>

        <div className={compact ? "flex min-w-0 flex-1 items-center gap-2 @min-[23rem]/sala:shrink-0 @min-[23rem]/sala:flex-none @min-[28rem]/sala:gap-3" : "mt-4 flex flex-wrap items-center justify-between gap-2"}>
          {!compact && <h2 className="font-semibold">Mesas de la zona</h2>}
          <div role="group" aria-label="Vista de mesas" className={compact ? "inline-flex flex-1 items-center rounded-xl bg-[var(--p-surface)] p-0.5 @min-[23rem]/sala:flex-none ring-1 ring-[var(--p-line)]" : "inline-flex shrink-0 items-center gap-1 rounded-full bg-black/[0.05] p-1"}>
            {(["plan", "list"] as const).map(option => (
              <button key={option} type="button" onClick={() => chooseLayout(option)} aria-pressed={mode === option} className={`p-press inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-semibold leading-none ${compact ? "min-h-11 flex-1 rounded-[10px] px-3 text-sm @min-[23rem]/sala:flex-none @min-[23rem]/sala:px-2 @min-[23rem]/sala:text-xs @min-[28rem]/sala:px-3 @min-[28rem]/sala:text-sm" : "h-10 min-w-[92px] rounded-full px-3 text-sm"} ${mode === option ? compact ? "bg-[var(--p-brand)] text-white" : "bg-[var(--p-surface)] text-[var(--p-ink)] shadow-sm" : "text-[var(--p-muted)]"}`}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={compact ? "hidden size-4 shrink-0 @min-[28rem]/sala:block" : "h-4 w-4 shrink-0"}>
                  {option === "plan" ? <path d="M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2V5zM9 3v16M15 5v16" /> : <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />}
                </svg>
                <span>{option === "plan" ? "Plano" : "Listado"}</span>
              </button>
            ))}
          </div>
          {compact && <div role="group" aria-label="Zoom del plano" className={mode === "list" ? "hidden @min-[66rem]/sala:block" : ""}>
            <button type="button" title={zoom > 1 ? "Ajustar plano" : "Ampliar plano"} aria-label={zoom > 1 ? "Ajustar plano" : "Ampliar plano"}
              onClick={() => adjustZoom(zoom > 1 ? 1 : 2)}
              className="grid size-11 place-items-center rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] text-[var(--p-brand)] @min-[28rem]/sala:hidden">
              {zoom > 1 ? <Maximize size={18} /> : <ZoomIn size={18} />}
            </button>
            <div className="hidden items-center rounded-xl bg-[var(--p-surface)] ring-1 ring-[var(--p-line)] @min-[28rem]/sala:flex">
            <button type="button" aria-label="Alejar plano" disabled={zoom === 1} onClick={() => adjustZoom(Math.max(1, zoom - 0.5))} className="grid size-11 place-items-center rounded-xl disabled:opacity-30"><Minus size={17} /></button>
            <button type="button" aria-label="Ajustar plano" onClick={() => adjustZoom(1)} className="grid size-11 place-items-center rounded-xl"><Maximize size={17} /></button>
            <button type="button" aria-label="Ampliar plano" disabled={zoom === 3} onClick={() => adjustZoom(Math.min(3, zoom + 0.5))} className="grid size-11 place-items-center rounded-xl disabled:opacity-30"><Plus size={17} /></button>
            </div>
          </div>}
        </div>
      </div>
      <div className={compact ? "mt-2 flex flex-col gap-3 @min-[66rem]/sala:flex-row @min-[66rem]/sala:items-start" : "mt-3 flex flex-col gap-4 xl:flex-row xl:items-start"}>
        {/* Plano */}
        <div className={compact && mode === "list" ? "hidden min-w-0 flex-1 @min-[66rem]/sala:block" : "min-w-0 flex-1"}>
          {!compact && mode === "list" && tableList}
          <div className={mode === "list" ? compact ? "hidden @min-[66rem]/sala:block" : "hidden" : ""}>
          <div className={compact ? "hidden" : "mb-2 flex flex-wrap items-center justify-between gap-2 sm:hidden"}><p className="text-xs text-[var(--p-muted)]">{fit ? "Vista general del plano" : "Desliza para recorrer el plano"}</p><button type="button" aria-pressed={fit} onClick={() => setFit(v => !v)} className="min-h-11 rounded-full border border-[var(--p-line)] px-3 text-xs font-semibold">{fit ? "Ver detalle" : "Ajustar plano"}</button></div>
          {hasPlan ? (
            <div ref={viewport} className={compact ? "overflow-auto rounded-3xl" : "-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0"}
              style={compact && fitted ? { maxHeight: fitted.height } : undefined}>
              <div style={compact && fitted ? {
                width: fitted.width * zoom,
                height: fitted.height * zoom,
                "--floor-height": `${fitted.height * zoom}px`,
              } as CSSProperties : undefined} className={`relative mx-auto aspect-[4/3] w-full ${compact ? "@container/floor" : fit ? "min-w-0 sm:min-w-[600px]" : "min-w-[600px]"} overflow-hidden rounded-3xl bg-[linear-gradient(180deg,#fbfaf7,#f1eee6)] shadow-[0_1px_2px_rgba(0,0,0,0.04),inset_0_0_0_1px_rgba(0,0,0,0.05)] [background-size:100%_100%] ${compact ? "" : "lg:max-w-[calc((100vh-19rem)*4/3)]"}`}>
                <div aria-hidden className="absolute inset-0 [background-image:radial-gradient(rgba(0,0,0,0.06)_1px,transparent_1px)] [background-size:22px_22px]" />
                {fixtures.map((f) => (
                  <FixtureView key={f.id} f={f} aspect={compact && fitted ? fitted.width / fitted.height : undefined} />
                ))}
                {placed.map((t) => (
                  <TableTile key={t.id} compact={compact} t={t} now={now} selected={selectedId === t.id} dimmed={!matches(t)} onTap={() => tap(t)} />
                ))}
              </div>
            </div>
          ) : null}
          {loose.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {loose.map((t) => (
                <div key={t.id} className="relative aspect-square">
                  <TableTile t={{ ...t, posX: 50, posY: 50 }} now={now} selected={selectedId === t.id} dimmed={!matches(t)} onTap={() => tap(t)} />
                </div>
              ))}
            </div>
          )}
          {compact ? <div ref={planFooter} className="grid gap-2 pt-2 @min-[40rem]/sala:flex @min-[40rem]/sala:items-center">
            <button type="button" onClick={() => setActivityOpen(true)}
              className="flex min-h-11 w-full shrink-0 items-center gap-2 rounded-xl border @min-[40rem]/sala:w-fit border-[var(--p-line)] bg-[var(--p-surface)] px-3 text-sm font-semibold text-[var(--p-brand)] @min-[66rem]/sala:hidden">
              <Activity size={16} aria-hidden /> Mesas abiertas <span className="tabular-nums">{list.length}</span>
            </button>
            <div className="min-w-0 flex-1 rounded-xl bg-[var(--p-surface)] px-3 py-2">{legend}</div>
          </div> : <div className="mt-3">{legend}</div>}
          </div>
        </div>

        {/* Panel de sala: mesas abiertas y ficha de la elegida */}
        {compact && mode === "list" && <div className="min-w-0 @min-[66rem]/sala:hidden"><MobileTableList count={matchingTables.length}>{tableList}</MobileTableList></div>}
        <aside ref={inlineActivity} className={compact ? "hidden w-[290px] shrink-0 space-y-3 @min-[66rem]/sala:sticky @min-[66rem]/sala:top-4 @min-[66rem]/sala:block" : "w-full shrink-0 space-y-3 xl:sticky xl:top-6 xl:w-[340px]"} aria-label="Actividad de sala">
          {selected && (
            <div className={compact ? "" : "hidden xl:block"}>
              <TableCard t={selected} now={now} canCharge={canCharge} onAction={(a) => onAction(selected, a)} onClose={() => setSelectedId(null)} />
            </div>
          )}
          {compact && mode === "list" && tableList}
          {(!compact || mode === "plan") && openTables}
          {compact && activityStats}
        </aside>
      </div>

      {activityOpen && <Sheet title="Actividad de sala" onClose={() => setActivityOpen(false)}>
        <div className="space-y-3">{openTables}{activityStats}</div>
      </Sheet>}

      {sheetTable && (
        <Sheet title={`Mesa ${sheetTable.name}`} onClose={() => setSheetFor(null)}>
          <TableCard
            canCharge={canCharge}
            t={sheetTable}
            now={now}
            bare
            onAction={(a) => {
              setSheetFor(null);
              onAction(sheetTable, a);
            }}
          />
        </Sheet>
      )}
    </div>
  );
}

// Ficha de una mesa abierta con las acciones rápidas.
function TableCard({ t, now, bare, canCharge = true, onAction, onClose }: { t: Table; now: number; bare?: boolean; canCharge?: boolean; onAction: (a: QuickAction) => void; onClose?: () => void }) {
  const o = t.open!;
  const m = mins(o.openedAt, now);
  return (
    <div className={bare ? "" : "rounded-2xl bg-[var(--p-surface)] p-4 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.25)] ring-1 ring-black/5"}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {!bare && (
            <p className="text-lg font-semibold">
              Mesa {t.name}
              {o.label && <span className="text-[var(--p-brand)]"> · {o.label}</span>}
            </p>
          )}
          {bare && o.label && <p className="text-base font-semibold text-[var(--p-brand)]">{o.label}</p>}
          {o.joinedTo && <p className="text-sm font-semibold">Va junta con la mesa {o.joinedTo}: es la misma cuenta</p>}
          {!!o.joined?.length && <p className="text-sm font-semibold">Con {o.joined.length === 1 ? "la mesa" : "las mesas"} {o.joined.join(" + ")} en la misma cuenta</p>}
          <p className="text-sm text-[var(--p-muted)]">
            {t.zone} · {o.guests ?? "?"} {o.guests === 1 ? "comensal" : "comensales"} · {o.orderNumber != null ? `cuenta nº ${o.orderNumber}` : "cuenta sin número aún"}
          </p>
          {o.pending && <p className="mt-0.5 text-xs font-semibold text-amber-700">Con cambios sin enviar: se envían al volver internet</p>}
        </div>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Cerrar la ficha" className="shrink-0 rounded-full px-2 py-1 text-sm text-[var(--p-muted)] hover:bg-black/[0.05]">
            ✕
          </button>
        )}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-black/[0.035] px-2 py-2">
          <p className="text-[10px] uppercase tracking-wide text-[var(--p-muted)]">Total</p>
          <p className="text-xl font-bold tabular-nums">{euros(o.totalCents)}</p>
        </div>
        <div className="rounded-xl bg-black/[0.035] px-2 py-2">
          <p className="text-[10px] uppercase tracking-wide text-[var(--p-muted)]">Abierta</p>
          <p className={`text-base font-semibold tabular-nums ${m >= 90 ? "text-red-600" : m >= 45 ? "text-amber-600" : ""}`}>{minutesSince(o.openedAt, now)}</p>
        </div>
        <div className="rounded-xl bg-black/[0.035] px-2 py-2">
          <p className="text-[10px] uppercase tracking-wide text-[var(--p-muted)]">Rondas</p>
          <p className="text-base font-semibold tabular-nums">{o.rounds}</p>
        </div>
      </div>
      <p className="mt-2 text-xs text-[var(--p-muted)]">
        {[o.waiter && `Atiende ${o.waiter}`, o.lastRoundAt && `última ronda hace ${minutesSince(o.lastRoundAt, now)}`, `${o.lines} ${o.lines === 1 ? "producto" : "productos"}`].filter(Boolean).join(" · ")}
      </p>
      {preparation(t) && <p className="mt-2 text-sm font-medium">{preparation(t)} · Cocina y barra</p>}
      {o.billRequested && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">Ha pedido la cuenta</p>}
      {/* Lo que más se hace con una mesa, en grande: nueva ronda y cobrar */}
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <button type="button" onClick={() => onAction("round")} className={`p-press min-h-[72px] rounded-2xl bg-[var(--p-brand)] px-3 text-lg font-bold text-white shadow-[0_10px_24px_-14px_rgba(0,0,0,0.5)] ${canCharge ? "" : "col-span-2"}`}>
          + Nueva ronda
        </button>
        {canCharge && (
          <button type="button" onClick={() => onAction("pay")} className="p-press min-h-[72px] rounded-2xl bg-[var(--p-ink)] px-3 text-lg font-bold text-white shadow-[0_10px_24px_-14px_rgba(0,0,0,0.5)]">
            Cobrar
          </button>
        )}
        <button type="button" onClick={() => onAction("bill")} className="p-press min-h-14 rounded-2xl bg-black/[0.06] px-3 text-base font-semibold">
          Pedir cuenta
        </button>
        <button type="button" onClick={() => onAction("view")} className="p-press min-h-14 rounded-2xl bg-black/[0.06] px-3 text-base font-semibold">
          Ver cuenta
        </button>
      </div>
    </div>
  );
}
