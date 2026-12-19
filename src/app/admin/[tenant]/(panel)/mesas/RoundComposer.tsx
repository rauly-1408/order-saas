"use client";
import NoraCheckmark from "@/app/components/NoraCheckmark";
import NoraChevron from "@/app/components/NoraChevron";

import { uniqueProducts } from "@/app/lib/productCategoryOrder";
import { activePosGroup, type PosGroup } from "@/app/lib/posCategoryGroups";
import PosGroupTabs from "../PosGroupTabs";
import { BTN } from "@/app/admin/[tenant]/(panel)/buttons";
import { ask } from "@/app/lib/dialog";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import ProductOptionsSheet, { NOTE_CHIPS, type SheetProduct } from "@/app/pedir/[tenant]/ProductOptionsSheet";
import ComboSheet, { type ComboProduct } from "@/app/pedir/[tenant]/ComboSheet";
import { modifierLabels, type MenuModifierGroup, type OrderLineModifier } from "@/app/lib/menuOptions";
import { comboChoicesKey, type ChoiceProduct, type ComboChoice, type ComboSlotDef } from "@/app/lib/combos";
import { STORE_VARS } from "../storeVars";
import { NameSheet, Sheet, Stepper, euros, parseEuros, usePortal } from "./shared";
import { loadLocal, saveLocal, sendOrQueue } from "../outbox";

// Tomar una ronda, pensado para pantalla táctil: la carta a la izquierda (o
// arriba en el móvil) y el ticket de la ronda siempre a la vista a la derecha
// (o abajo), con cantidades grandes y una nota por línea. «+ Producto libre»
// añade algo que no está en la carta solo para esta cuenta (8 chupitos,
// invitación de la casa a 0,00 €). «Registrar ronda» guarda los productos en la cuenta.
// Ver docs/MESAS.md

type Product = { id: string; name: string; description: string; basePriceCents: number; imageUrl?: string | null; modifierGroups: MenuModifierGroup[]; isCombo?: boolean; comboSlots?: ComboSlotDef[] };
type Category = { id: string; slug: string; name: string; products: Product[]; posGroup?: PosGroup };
type Line = {
  key: string;
  productId: string | null; // null = producto libre
  name: string;
  unitPriceCents: number;
  quantity: number;
  optionIds: string[];
  comboChoices?: ComboChoice[];
  modifiers: OrderLineModifier[];
  note: string;
  free?: boolean; // invita la casa
  takeaway?: boolean; // para llevar desde la mesa: «PARA LLEVAR» en la comanda y gasta su packaging
  priceCents?: number; // precio por unidad cambiado a mano (gerente o encargado): solo a la baja
};

// Precio que se cobra por unidad: el cambiado a mano o el de la carta.
const unitOf = (l: Line) => (l.priceCents != null && l.priceCents < l.unitPriceCents ? l.priceCents : l.unitPriceCents);
const lineTotal = (l: Line) => (l.free ? 0 : unitOf(l) * l.quantity);

// Cada sección de la carta lleva siempre su color (franja en la tarjeta y punto
// en la pestaña): con el uso, el camarero encuentra los productos por el color
// sin leer. El color va con la sección, por su orden en la carta.
const SECTION_COLORS = ["#e8590c", "#1c7ed6", "#2f9e44", "#ae3ec9", "#f59f00", "#0c8599", "#d6336c", "#5c7cfa"]; // sin rojo: parecería un error
const sectionColor = (i: number) => SECTION_COLORS[i % SECTION_COLORS.length];

// La carta se carga una vez por visita a Mesas (no cambia en mitad del servicio).
let menuCache: { tenant: string; cats: Category[] } | null = null;

// orderId null + opening: mesa abierta sin conexión (se abre y se manda la ronda a la vez).
// onSent(null): sin conexión, la ronda queda guardada y se enviará sola.
// label/onLabel: «A nombre de…» de la mesa, para ponerlo sin salir de la ronda.
export default function RoundComposer({ tenant, orderId, opening, tableName, label: tableLabel = null, onLabel, onClose, onSent, canDiscount = false }: { tenant: string; orderId: string | null; opening?: { tableId: string; guests: number; label?: string }; tableName: string; label?: string | null; onLabel?: (label: string) => Promise<unknown>; onClose: () => void; onSent: (round: number | null) => void; canDiscount?: boolean }) {
  const [naming, setNaming] = useState(false);
  const [namingBusy, setNamingBusy] = useState(false);
  const portal = usePortal();
  const [categories, setCategories] = useState<Category[] | null>(menuCache?.tenant === tenant ? menuCache.cats : null);
  const [cat, setCat] = useState("");
  const [posGroupId, setPosGroupId] = useState("");
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [optionsFor, setOptionsFor] = useState<Product | null>(null);
  const [comboFor, setComboFor] = useState<Product | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false); // móvil: ticket desplegado
  const [noteFor, setNoteFor] = useState<string | null>(null); // línea con la nota abierta
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState<string | null>(null); // última añadida (resaltado)
  const [pad, setPad] = useState<{ i: number; mode: "qty" | "price" } | null>(null); // teclado de cantidad o precio

  useEffect(() => {
    let alive = true;
    fetch(`/api/menu/${tenant}?pos=1`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("No se pudo cargar la carta"))))
      .then((d) => {
        if (!alive) return;
        saveLocal(`menu:${tenant}`, d.categories ?? []); // para tomar nota sin conexión
        const cats = ((d.categories ?? []) as Category[]).filter((c) => c.products.length > 0); // sin categorías vacías
        menuCache = { tenant, cats };
        setCategories(cats);
      })
      .catch((e) => {
        if (!alive) return;
        const saved = loadLocal<Category[]>(`menu:${tenant}`)?.filter((c) => c.products.length > 0);
        if (saved) {
          setCategories(saved);
        } else setError(e instanceof Error ? e.message : "No se pudo cargar la carta");
      });
    return () => {
      alive = false;
    };
  }, [tenant]);

  const catalog = useMemo(() => new Map<string, ChoiceProduct>((categories ?? []).flatMap((c) => c.products.filter((p) => !p.isCombo).map((p) => [p.id, { id: p.id, name: p.name, modifierGroups: p.modifierGroups }]))), [categories]);
  const q = query.trim().toLowerCase();
  const grouped = categories?.some((c) => c.posGroup) ?? false;
  const grouping = useMemo(() => grouped
    ? activePosGroup(categories ?? [], posGroupId)
    : { groups: [], activeId: "", visible: categories ?? [] }, [categories, grouped, posGroupId]);
  const activeCategory = grouping.visible.find((c) => c.slug === cat) ?? (!grouped ? grouping.visible[0] : undefined);
  const shown = useMemo(() => {
    if (!categories) return [];
    if (q) return uniqueProducts(categories.flatMap((c) => c.products.filter((p) => p.name.toLowerCase().includes(q))));
    return activeCategory?.products ?? uniqueProducts(grouping.visible.flatMap((c) => c.products));
  }, [categories, activeCategory, grouping.visible, q]);

  const count = lines.reduce((a, l) => a + l.quantity, 0);
  const total = lines.reduce((a, l) => a + lineTotal(l), 0);

  function pushLine(l: Line) {
    setLines((ls) => {
      // Lo mismo sin nota se suma a la línea que ya hay.
      const i = l.note ? -1 : ls.findIndex((x) => x.key === l.key && !x.note);
      if (i >= 0) return ls.map((x, j) => (j === i ? { ...x, quantity: x.quantity + l.quantity } : x));
      return [...ls, l];
    });
    setFlash(l.key);
    setTimeout(() => setFlash((f) => (f === l.key ? null : f)), 700);
  }
  function add(product: Product, extra: { optionIds: string[]; comboChoices?: ComboChoice[]; modifiers: OrderLineModifier[]; unitPriceCents: number; note?: string }) {
    const key = `${product.id}::${[...extra.optionIds].sort().join(",")}${extra.comboChoices?.length ? `::${comboChoicesKey(extra.comboChoices)}` : ""}`;
    pushLine({ key, productId: product.id, name: product.name, unitPriceCents: extra.unitPriceCents, quantity: 1, optionIds: extra.optionIds, comboChoices: extra.comboChoices, modifiers: extra.modifiers, note: extra.note ?? "" });
  }
  function tap(p: Product) {
    if (p.isCombo) return setComboFor(p);
    if (p.modifierGroups.length) return setOptionsFor(p);
    add(p, { optionIds: [], modifiers: [], unitPriceCents: p.basePriceCents });
  }
  // «−» en la tarjeta: quita uno de la última línea de ese producto.
  function removeOne(productId: string) {
    setLines((ls) => {
      const i = ls.map((l) => l.productId).lastIndexOf(productId);
      if (i < 0) return ls;
      return ls[i].quantity <= 1 ? ls.filter((_, j) => j !== i) : ls.map((l, j) => (j === i ? { ...l, quantity: l.quantity - 1 } : l));
    });
  }
  const colorOf = useMemo(() => new Map((categories ?? []).flatMap((c, i) => c.products.map((p) => [p.id, sectionColor(i)] as const))), [categories]);
  const setQty = (i: number, qty: number) => setLines((ls) => (qty <= 0 ? ls.filter((_, j) => j !== i) : ls.map((l, j) => (j === i ? { ...l, quantity: qty } : l))));
  const setNote = (i: number, note: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, note: note.slice(0, 120) } : l)));

  async function send() {
    if (!lines.length || sending) return;
    setSending(true);
    setError("");
    try {
      const menu = lines.filter((l) => l.productId);
      const custom = lines.filter((l) => !l.productId);
      const round = {
        items: menu.map((l) => ({ productId: l.productId, quantity: l.quantity, optionIds: l.optionIds, ...(l.comboChoices && { comboChoices: l.comboChoices }), ...(l.note.trim() && { note: l.note.trim() }), ...(l.takeaway && { takeaway: true }), ...(unitOf(l) < l.unitPriceCents && { discountCents: (l.unitPriceCents - unitOf(l)) * l.quantity }) })),
        custom: custom.map((l) => ({ name: l.name, quantity: l.quantity, priceCents: unitOf(l), free: Boolean(l.free), note: l.note.trim() })),
      };
      const label = `Mesa ${tableName} · ronda de ${count} ${count === 1 ? "producto" : "productos"}`;
      // Para enseñar la ronda en la cuenta mientras no hay conexión (el servidor recalcula los precios).
      const preview = { lines: lines.map((l) => ({ name: l.name, quantity: l.quantity, totalCents: lineTotal(l), modifiers: modifierLabels(l.modifiers), note: l.note.trim() || null })) };
      const r = orderId
        ? await sendOrQueue<{ round: number }>(`/api/admin/${tenant}/mesas/${orderId}`, { action: "round", ...round, preview }, label)
        : await sendOrQueue<{ round: number }>(`/api/admin/${tenant}/mesas`, { action: "open", tableId: opening?.tableId, guests: opening?.guests ?? 1, label: opening?.label, round, preview }, label);
      onSent(r.queued ? null : r.data.round);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar la ronda");
      setSending(false);
    }
  }

  async function close() {
    if (lines.length && !(await ask("¿Salir sin enviar la ronda? Se perderá lo que has marcado."))) return;
    onClose();
  }

  // El ticket de la ronda (columna en el ordenador, desplegable en el móvil).
  const ticket = (
    <>
      {lines.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
          <p className="text-base font-semibold">La ronda está vacía</p>
          <p className="mt-1 text-sm text-[var(--p-muted)]">Toca los productos para añadirlos. Cada toque suma uno.</p>
        </div>
      ) : (
        <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto">
          {lines.map((l, i) => {
            const mods = modifierLabels(l.modifiers);
            const noteOpen = noteFor === `${l.key}-${i}`;
            return (
              <li key={`${l.key}-${i}`} className={`rounded-2xl p-3 transition-colors ${flash === l.key ? "bg-[var(--p-brand-soft)]" : "bg-black/[0.035]"}`}>
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold leading-snug">
                      {l.name}
                      {!l.productId && <span className="ml-1.5 rounded-md bg-black/[0.07] px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase text-[var(--p-muted)]">libre</span>}
                    </p>
                    {mods.length > 0 && <p className="text-xs text-[var(--p-muted)]">{mods.join(" · ")}</p>}
                    <p className="mt-0.5 text-sm font-semibold tabular-nums">
                      {l.free ? "Invita la casa · 0,00 €" : euros(lineTotal(l))}
                      {!l.free && unitOf(l) < l.unitPriceCents && <span className="ml-1.5 text-xs font-normal text-[var(--p-muted)] line-through">{euros(l.unitPriceCents * l.quantity)}</span>}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button type="button" onClick={() => setQty(i, l.quantity - 1)} aria-label={l.quantity === 1 ? `Quitar ${l.name}` : `Uno menos de ${l.name}`} className="p-press flex h-11 w-11 items-center justify-center rounded-full bg-[var(--p-surface)] text-xl font-semibold shadow-sm">
                      {l.quantity === 1 ? <TrashIcon /> : "−"}
                    </button>
                    <button type="button" onClick={() => setPad({ i, mode: "qty" })} aria-label={`Escribir la cantidad de ${l.name}`} className="p-press min-w-11 rounded-xl text-center text-lg font-bold tabular-nums underline decoration-dotted underline-offset-4">
                      {l.quantity}
                    </button>
                    <button type="button" onClick={() => setQty(i, l.quantity + 1)} aria-label={`Uno más de ${l.name}`} className="p-press flex h-11 w-11 items-center justify-center rounded-full bg-[var(--p-surface)] text-xl font-semibold shadow-sm">
                      +
                    </button>
                  </div>
                </div>
                {l.note && !noteOpen && (
                  <button type="button" onClick={() => setNoteFor(`${l.key}-${i}`)} className="mt-2 w-full rounded-xl bg-amber-50 px-3 py-2 text-left text-sm font-semibold text-amber-900 wrap-anywhere">
                    ✎ {l.note}
                  </button>
                )}
                {!noteOpen && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {!l.note && (
                      <button type="button" onClick={() => setNoteFor(`${l.key}-${i}`)} className="rounded-full px-3 py-2 text-sm font-semibold text-[var(--p-brand)] hover:bg-[var(--p-brand-soft)]">
                        + Nota para cocina
                      </button>
                    )}
                    {(canDiscount || !l.productId) && !l.free && (
                      <button type="button" onClick={() => setPad({ i, mode: "price" })} className="p-press rounded-full border border-[var(--p-line)] bg-[var(--p-surface)] px-3 py-2 text-sm font-semibold">
                        Precio
                      </button>
                    )}
                    {l.productId && (
                      <button
                        type="button"
                        aria-pressed={!!l.takeaway}
                        onClick={() => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, takeaway: !x.takeaway } : x)))}
                        className={`p-press rounded-full px-3 py-2 text-sm font-semibold ${l.takeaway ? "bg-[var(--p-ink)] text-white" : "border border-[var(--p-line)] bg-[var(--p-surface)] text-[var(--p-ink)]"}`}
                      >
                        {l.takeaway ? <><NoraCheckmark />{" Para llevar"}</> : "Para llevar"}
                      </button>
                    )}
                  </div>
                )}
                {noteOpen && (
                  <div className="mt-2">
                    <div className="flex flex-wrap gap-1.5 pb-1">
                      {NOTE_CHIPS.map((c) => (
                        <button key={c} type="button" onClick={() => setNote(i, l.note.trim() ? `${l.note.trim()}, ${c}` : c)} className="p-press shrink-0 rounded-full border border-[var(--p-line)] bg-[var(--p-surface)] px-3 py-2 text-[13px] font-medium">
                          {c}
                        </button>
                      ))}
                    </div>
                    <div className="mt-1.5 flex gap-2">
                      <input autoFocus value={l.note} onChange={(e) => setNote(i, e.target.value)} onKeyDown={(e) => e.key === "Enter" && setNoteFor(null)} placeholder="Sin tomate, extra de queso…" aria-label={`Nota de ${l.name}`} className="min-w-0 flex-1 rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-3 py-2.5 text-[15px] outline-none focus:border-[var(--p-brand)]" />
                      <button type="button" onClick={() => setNoteFor(null)} className="p-press shrink-0 rounded-xl bg-[var(--p-ink)] px-4 text-sm font-semibold text-white">
                        Listo
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && categories && <p className="mt-2 text-sm text-[var(--p-accent)]">{error}</p>}
      <button type="button" onClick={send} disabled={!lines.length || sending} className="p-press mt-3 flex min-h-[72px] w-full items-center justify-between gap-3 rounded-2xl bg-[var(--p-brand)] px-5 text-left text-white shadow-[0_10px_24px_-14px_rgba(0,0,0,0.5)] disabled:opacity-40 2xl:min-h-20">
        <span className="text-xl font-bold">{sending ? "Enviando…" : "Registrar ronda"}</span>
        <span className="text-sm font-semibold tabular-nums opacity-90">
          {count} · {euros(total)}
        </span>
      </button>
    </>
  );

  if (!portal) return null;
  return createPortal(
    <div className="fixed inset-0 z-40 flex flex-col bg-[var(--p-bg)] text-[var(--p-ink)]" style={STORE_VARS} role="dialog" aria-modal="true" aria-label={`Nueva ronda · Mesa ${tableName}`}>
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--p-line)] bg-[var(--p-surface)] px-3 py-2 sm:px-5">
        <button type="button" onClick={close} className={`${BTN.back} min-h-12 shrink-0 px-5 text-base`}>
          ‹ Volver a la mesa {tableName}
        </button>
        {onLabel && (
          <button type="button" onClick={() => setNaming(true)} className="p-press min-h-12 max-w-[40%] shrink-0 truncate rounded-full bg-[var(--p-brand-soft)] px-4 text-sm font-semibold text-[var(--p-brand-strong)]">
            {tableLabel ? `✎ ${tableLabel}` : "+ A nombre de…"}
          </button>
        )}
        <h2 className="hidden min-w-0 flex-1 truncate text-base font-semibold text-[var(--p-muted)] sm:block">Nueva ronda</h2>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar producto…" aria-label="Buscar producto" className="ml-auto w-full min-w-0 rounded-full sm:max-w-sm border border-[var(--p-line)] bg-[var(--p-bg)] px-4 py-3 text-base outline-none focus:border-[var(--p-brand)]" />
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Carta */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {categories && !q && (
            <div className="shrink-0 bg-[var(--p-bg)] px-3 pt-3 pb-2 sm:px-5">
              <PosGroupTabs groups={grouping.groups} activeId={grouping.activeId} onPick={(id) => { setPosGroupId(id); setCat(""); }} />
              <nav className="flex flex-wrap gap-1.5 sm:gap-2" aria-label="Categorías">
                {grouping.visible.map((c, i) => (
                  <button key={c.id} type="button" onClick={() => setCat((current) => grouped && current === c.slug ? "" : c.slug)} aria-pressed={c.slug === activeCategory?.slug} className={`p-press flex shrink-0 items-center gap-2 min-h-11 rounded-full px-3 text-sm font-semibold sm:px-5 sm:text-[15px] ${c.slug === activeCategory?.slug ? "bg-[var(--p-ink)] text-white" : "bg-[var(--p-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.05)]"}`}>
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: colorOf.get(c.products[0]?.id) ?? sectionColor(i) }} />
                    {c.name}
                  </button>
                ))}
              </nav>
            </div>
          )}
          {/* Solo las tarjetas se desplazan; el recorte empieza debajo de los filtros. */}
          <div
            key={JSON.stringify([grouping.activeId, activeCategory?.id, q])}
            role="region"
            aria-label="Productos de la ronda"
            tabIndex={0}
            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-none px-3 pt-3 pb-36 [scrollbar-width:none] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--p-brand)] sm:px-5 lg:pb-6 [&::-webkit-scrollbar]:hidden"
          >
            {!categories ? (
              <p className="py-10 text-center text-sm text-[var(--p-muted)]">{error || "Cargando la carta…"}</p>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 2xl:grid-cols-[repeat(auto-fill,minmax(210px,1fr))] 2xl:gap-4">
                <button type="button" onClick={() => setCustomOpen(true)} className="p-press flex min-h-[112px] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--p-brand-soft)] p-3 text-center text-[var(--p-brand)]">
                  <span className="text-2xl font-bold leading-none">+</span>
                  <span className="mt-1 text-[15px] font-semibold">Producto libre</span>
                  <span className="text-xs opacity-80">Fuera de carta o invitación</span>
                </button>
                {shown.map((p) => {
                  const inRound = lines.filter((l) => l.productId === p.id).reduce((a, l) => a + l.quantity, 0);
                  const color = colorOf.get(p.id);
                  return (
                    <div key={p.id} className="relative">
                      <button type="button" onClick={() => tap(p)} className={`p-press relative flex h-full min-h-[120px] w-full flex-col justify-between overflow-hidden rounded-2xl bg-[var(--p-surface)] py-3.5 pr-3.5 pl-5 text-left shadow-[0_1px_2px_rgba(0,0,0,0.05)] ring-2 transition-shadow 2xl:min-h-[150px] 2xl:py-5 ${inRound ? "ring-[var(--p-brand)]" : "ring-transparent"}`}>
                        <span aria-hidden className="absolute inset-y-0 left-0 w-1.5" style={{ backgroundColor: color }} />
                        <span className="flex items-start gap-2.5">
                          {p.imageUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.imageUrl} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                          )}
                          <span className="line-clamp-3 min-w-0 pr-8 text-base font-semibold leading-snug 2xl:text-lg">{p.name}</span>
                        </span>
                        <span className="mt-2 flex items-baseline gap-1.5 pr-12 text-base font-bold tabular-nums 2xl:text-lg">
                          {euros(p.basePriceCents)}
                          {(p.isCombo || p.modifierGroups.length > 0) && <span className="text-xs font-normal text-[var(--p-muted)]">{p.isCombo ? "menú" : "opciones"}</span>}
                        </span>
                        {inRound > 0 && <span className="absolute right-2.5 top-2.5 flex h-8 min-w-8 items-center justify-center rounded-full bg-[var(--p-brand)] px-2 text-sm font-bold text-white">{inRound}</span>}
                      </button>
                      {inRound > 0 && (
                        <button type="button" onClick={() => removeOne(p.id)} aria-label={`Quitar uno de ${p.name}`} className="p-press absolute right-1.5 bottom-1.5 flex h-11 w-11 items-center justify-center rounded-full bg-black/[0.07] text-2xl font-semibold leading-none">
                          −
                        </button>
                      )}
                    </div>
                  );
                })}
                {shown.length === 0 && <p className="col-span-full py-8 text-center text-sm text-[var(--p-muted)]">{q ? `Nada con «${query.trim()}». Usa «Producto libre» si no está en la carta.` : "Esta categoría está vacía."}</p>}
              </div>
            )}
          </div>
        </div>

        {/* Ticket de la ronda: columna fija en el ordenador o la tablet */}
        <aside className="hidden w-[400px] shrink-0 flex-col 2xl:w-[480px] border-l border-[var(--p-line)] bg-[var(--p-surface)] p-4 lg:flex" aria-label="Ronda">
          <p className="mb-3 flex items-center justify-between text-base font-semibold">
            Ronda · Mesa {tableName}
            {lines.length > 0 && (
              <button type="button" onClick={async () => (await ask("¿Vaciar la ronda? Se quita todo lo marcado y no se envía nada a cocina.", { confirm: "Vaciar", danger: true })) && setLines([])} className="flex items-center gap-1.5 rounded-full bg-black/[0.05] px-4 text-sm font-semibold text-[var(--p-muted)] hover:text-[var(--p-accent)]">
                <TrashIcon />
                Vaciar
              </button>
            )}
          </p>
          {ticket}
        </aside>
      </div>

      {/* Móvil: barra abajo que se despliega en el ticket */}
      <div data-panel-bottom-bar className="fixed inset-x-0 bottom-0 z-10 border-t border-[var(--p-line)] bg-[var(--p-surface)] px-3 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.25)] lg:hidden">
        {ticketOpen ? (
          <div className="flex max-h-[70vh] flex-col">
            <button type="button" onClick={() => setTicketOpen(false)} className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-semibold text-[var(--p-muted)]">
              <NoraChevron /> Ocultar la ronda
            </button>
            {ticket}
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setTicketOpen(true)} disabled={!lines.length} className="p-press flex min-w-0 flex-1 flex-col items-start rounded-2xl bg-black/[0.05] px-4 py-2.5 text-left disabled:opacity-60">
              <span className="inline-flex items-center gap-1 text-xs text-[var(--p-muted)]">{lines.length ? <><NoraChevron className="rotate-180" /> Ver la ronda y notas</> : "Toca los productos"}</span>
              <span className="text-base font-semibold tabular-nums">
                {count} {count === 1 ? "producto" : "productos"} · {euros(total)}
              </span>
            </button>
            <button type="button" onClick={send} disabled={!lines.length || sending} className="p-press shrink-0 rounded-2xl bg-[var(--p-brand)] px-5 py-4 text-base font-bold text-white disabled:opacity-40">
              {sending ? "Enviando…" : "Enviar"}
            </button>
          </div>
        )}
      </div>

      {pad && lines[pad.i] && (
        <NumPad
          title={pad.mode === "qty" ? `Cantidad · ${lines[pad.i].name}` : `Precio por unidad · ${lines[pad.i].name}`}
          money={pad.mode === "price"}
          initial={pad.mode === "qty" ? String(lines[pad.i].quantity) : (unitOf(lines[pad.i]) / 100).toFixed(2).replace(".", ",")}
          hint={pad.mode === "price" && lines[pad.i].productId ? `En la carta: ${euros(lines[pad.i].unitPriceCents)}. Solo se puede bajar; a 0 queda invitado.` : undefined}
          onClose={() => setPad(null)}
          onOk={(v) => {
            const i = pad.i;
            if (pad.mode === "qty") setQty(i, Math.min(99, Math.max(0, Math.round(v))));
            else {
              const cents = Math.max(0, Math.round(v * 100));
              setLines((ls) => ls.map((l, j) => (j !== i ? l : l.productId ? { ...l, priceCents: Math.min(cents, l.unitPriceCents) } : { ...l, unitPriceCents: Math.min(cents, 99_999) })));
            }
            setPad(null);
          }}
        />
      )}

      {optionsFor && (
        <ProductOptionsSheet
          product={optionsFor as SheetProduct}
          withNote
          onClose={() => setOptionsFor(null)}
          onAdd={(line) => {
            add(optionsFor, line);
            setOptionsFor(null);
          }}
        />
      )}
      {comboFor && (
        <ComboSheet
          combo={{ id: comboFor.id, name: comboFor.name, description: comboFor.description, basePriceCents: comboFor.basePriceCents, comboSlots: comboFor.comboSlots ?? [] } as ComboProduct}
          catalog={catalog}
          withNote
          onClose={() => setComboFor(null)}
          onAdd={(line) => {
            add(comboFor, { optionIds: [], comboChoices: line.comboChoices, modifiers: line.modifiers, unitPriceCents: line.unitPriceCents, note: line.note });
            setComboFor(null);
          }}
        />
      )}
      {customOpen && (
        <CustomSheet
          canDiscount={canDiscount}
          onClose={() => setCustomOpen(false)}
          onAdd={(c) => {
            pushLine({ key: `libre:${c.name.toLowerCase()}:${c.priceCents}:${c.free ? 1 : 0}`, productId: null, name: c.name, unitPriceCents: c.priceCents, quantity: c.quantity, optionIds: [], modifiers: [], note: c.note, free: c.free });
            setCustomOpen(false);
          }}
        />
      )}
      {naming && onLabel && (
        <NameSheet
          table={tableName}
          current={tableLabel ?? ""}
          busy={namingBusy}
          onClose={() => setNaming(false)}
          onSave={async (l) => {
            setNamingBusy(true);
            try {
              await onLabel(l);
              setNaming(false);
            } finally {
              setNamingBusy(false);
            }
          }}
        />
      )}
    </div>,
    portal
  );
}

const CUSTOM_IDEAS = ["Chupito", "Café", "Agua", "Pan", "Postre del día", "Plato del día"];

// Producto libre: lo que no está en la carta, solo para esta cuenta.
function CustomSheet({ canDiscount, onClose, onAdd }: { canDiscount: boolean; onClose: () => void; onAdd: (c: { name: string; quantity: number; priceCents: number; free: boolean; note: string }) => void }) {
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState("");
  const [free, setFree] = useState(false);
  const [note, setNote] = useState("");
  const priceCents = free ? 0 : price.trim() ? parseEuros(price) : NaN;
  const valid = name.trim().length > 0 && Number.isInteger(priceCents) && (canDiscount ? priceCents >= 0 : priceCents > 0) && priceCents <= 99_999;
  return (
    <Sheet
      title="Producto libre"
      onClose={onClose}
      footer={
        <button type="button" disabled={!valid} onClick={() => onAdd({ name: name.trim().slice(0, 60), quantity, priceCents: Number.isInteger(priceCents) ? priceCents : 0, free, note: note.trim() })} className="p-press w-full rounded-2xl bg-[var(--p-brand)] py-4 text-base font-bold text-white disabled:opacity-40">
          {valid ? `Añadir ${quantity} × ${name.trim() || "producto"} · ${free ? "invita la casa" : euros(priceCents * quantity)}` : "Escribe el nombre y el precio"}
        </button>
      }
    >
      <p className="text-sm text-[var(--p-muted)]">Solo para esta cuenta. No se guarda en la carta ni descuenta stock.</p>
      <label className="mt-4 block text-[13px] font-semibold" htmlFor="libre-nombre">
        Qué es
      </label>
      <input id="libre-nombre" autoFocus value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} placeholder="Chupitos, café, plato fuera de carta…" className="mt-1 w-full rounded-xl border border-[var(--p-line)] px-4 py-3 text-base outline-none focus:border-[var(--p-brand)]" />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {CUSTOM_IDEAS.map((c) => (
          <button key={c} type="button" onClick={() => setName(c)} className="p-press rounded-full border border-[var(--p-line)] px-3.5 py-2 text-sm font-medium">
            {c}
          </button>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <p className="text-[13px] font-semibold">Cantidad</p>
          <div className="mt-1">
            <Stepper value={quantity} min={1} max={50} onChange={setQuantity} label="cantidad" />
          </div>
        </div>
        <div>
          <label className="text-[13px] font-semibold" htmlFor="libre-precio">
            Precio por unidad (€)
          </label>
          <input id="libre-precio" value={free ? "0,00" : price} disabled={free} onChange={(e) => setPrice(e.target.value.replace(/[^\d,.]/g, "").slice(0, 7))} inputMode="decimal" placeholder="2,50" className="mt-1 w-full rounded-xl border border-[var(--p-line)] px-4 py-3 text-base tabular-nums outline-none focus:border-[var(--p-brand)] disabled:bg-black/[0.04]" />
        </div>
      </div>
      {canDiscount && <button type="button" role="switch" aria-checked={free} onClick={() => setFree((v) => !v)} className={`mt-4 flex w-full items-center gap-3 rounded-2xl border-2 px-4 py-3.5 text-left ${free ? "border-amber-500 bg-amber-50" : "border-[var(--p-line)]"}`}>
        <span aria-hidden className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${free ? "bg-amber-500" : "bg-black/15"}`}>
          <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${free ? "left-6" : "left-1"}`} />
        </span>
        <span>
          <span className="block text-[15px] font-semibold">Invita la casa</span>
          <span className="block text-xs text-[var(--p-muted)]">A 0,00 €. En la comanda y en el ticket sale «Invita la casa».</span>
        </span>
      </button>}
      <label className="mt-4 block text-[13px] font-semibold" htmlFor="libre-nota">
        Nota para cocina o barra (opcional)
      </label>
      <input id="libre-nota" value={note} onChange={(e) => setNote(e.target.value.slice(0, 120))} placeholder="De hierbas, sin hielo…" className="mt-1 w-full rounded-xl border border-[var(--p-line)] px-4 py-3 text-base outline-none focus:border-[var(--p-brand)]" />
    </Sheet>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="h-5 w-5 fill-none stroke-current" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
    </svg>
  );
}

// Teclado grande para el dedo: cantidad («6 cafés») o precio por unidad.
function NumPad({ title, money, initial, hint, onClose, onOk }: { title: string; money: boolean; initial: string; hint?: string; onClose: () => void; onOk: (value: number) => void }) {
  const [v, setV] = useState(initial);
  const [fresh, setFresh] = useState(true); // la primera tecla sustituye lo que había
  const press = (k: string) => {
    setV((cur) => {
      const base = fresh ? "" : cur;
      if (k === "⌫") return base.slice(0, -1);
      if (k === ",") return !money || base.includes(",") ? base : (base || "0") + ",";
      if (money && base.includes(",") && base.split(",")[1].length >= 2) return base;
      return (base + k).replace(/^0(?=\d)/, "").slice(0, money ? 8 : 2);
    });
    setFresh(false);
  };
  const value = Number((v || "0").replace(",", "."));
  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <button type="button" onClick={() => onOk(value)} disabled={!money && value < 1} className="p-press min-h-14 w-full rounded-2xl bg-[var(--p-ink)] text-lg font-bold text-white disabled:opacity-40">
          Aceptar
        </button>
      }
    >
      <p className="rounded-2xl bg-black/[0.04] px-4 py-3 text-right text-4xl font-bold tabular-nums" aria-live="polite">
        {v || "0"}
        {money && " €"}
      </p>
      {hint && <p className="mt-2 text-sm text-[var(--p-muted)]">{hint}</p>}
      <div className="mt-3 grid grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", money ? "," : "", "0", "⌫"].map((k, n) =>
          k ? (
            <button key={n} type="button" onClick={() => press(k)} aria-label={k === "⌫" ? "Borrar" : k} className="p-press min-h-16 rounded-2xl bg-[var(--p-surface)] text-2xl font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.08)] ring-1 ring-[var(--p-line)]">
              {k}
            </button>
          ) : (
            <span key={n} />
          )
        )}
      </div>
    </Sheet>
  );
}
