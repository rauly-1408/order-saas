"use client";
import NoraCheckmark from "@/app/components/NoraCheckmark";
import NoraChevron from "@/app/components/NoraChevron";
import NoraSelect from "@/app/components/NoraSelect";

import { useCallback, useEffect, useRef, useState } from "react";
import { modifierLabels } from "@/app/lib/menuOptions";
import Link from "next/link";
import NewOrder, { type NewOrderProps } from "../NewOrder";
import { useRouter } from "next/navigation";
import OrderCard, { ALL_PERMS, type Perms } from "./OrderCard";
import PaidWithChooser, { type PaidWith } from "./PaidWith";
import {
  cancelLabel,
  COLUMNS,
  dropTarget,
  fromLabel,
  howLabel,
  nextAction,
  orderLabel,
  toEuros,
  type ColumnKey,
  type DropKey,
  type Estimates,
  type Order,
} from "./orderBoard";
import StoreControls, { type StoreLive } from "./StoreControls";
import { usePrintPreview } from "../PrintPreview";
import { playOrderChime, repeatUntilAccepted, setRepeatUntilAccepted, setSoundEnabled, SOUND_EVENT, soundEnabled, unlockAudio } from "../sound";

const POLL_MS = 10_000;
const CLOCK_MS = 15_000;
// Mientras haya pedidos sin aceptar, el aviso se repite (como las tablets de
// Glovo / Uber Eats) para que ninguno se quede olvidado.

type TableRound = { orderId: string; orderNumber: number | null; paymentStatus: string; servedAt: string | null; totalCents: number; id: string; tableName: string; round: number; createdAt: string; status: string; items: { id: string; productName: string; quantity: number; totalCents: number; modifiers: unknown; note: string | null; readyAt: string | null }[] };
type OrdersResponse = { tableRounds?: TableRound[]; orders: Order[]; history?: Order[]; deliveryRiders?: { id: string; name: string; active: boolean }[]; canManageDeliveryRiders?: boolean; estimates?: Estimates; store?: StoreLive | null; courierEnabled?: boolean; printingEnabled?: boolean; stores?: { id: string; name: string }[]; storeFilter?: string | null };
const STORE_FILTER_KEY = "panel-store-filter";

const DEFAULT_ESTIMATES: Estimates = { deliveryMinutes: 45, pickupMinutes: 20 };

export default function AdminPanel({ tenant, perms = ALL_PERMS, newOrder = null }: { tenant: string; perms?: Perms; newOrder?: NewOrderProps | null }) {
  // «＋ Nuevo pedido» encima del tablero, sin cambiar de página (?nuevo=telefono lo abre por teléfono).
  const [composer, setComposer] = useState<null | { phone: boolean }>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("nuevo");
    if (q && newOrder) {
      setComposer({ phone: q === "telefono" });
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [newOrder]);
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [tableRounds, setTableRounds] = useState<TableRound[]>([]);
  const [channel, setChannel] = useState("ALL");
  const [history, setHistory] = useState<Order[]>([]);
  const [estimates, setEstimates] = useState<Estimates>(DEFAULT_ESTIMATES);
  const [storeLive, setStoreLive] = useState<StoreLive | null>(null);
  const [courierEnabled, setCourierEnabled] = useState(false);
  const [printingEnabled, setPrintingEnabled] = useState(false);
  const [deliveryRiders, setDeliveryRiders] = useState<{ id: string; name: string; active: boolean }[]>([]);
  const [canManageDeliveryRiders, setCanManageDeliveryRiders] = useState(false);
  // Sucursales: filtro por local (se recuerda en este dispositivo).
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  const [storeFilter, setStoreFilter] = useState<string>(() => {
    try {
      return typeof window === "undefined" ? "" : localStorage.getItem(STORE_FILTER_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updating, setUpdating] = useState<string | null>(null);
  const [tab, setTab] = useState<ColumnKey>("NEW");
  const [now, setNow] = useState(() => Date.now());
  // El sonido lo gestiona el aviso global (OrderAlerts); aquí solo el interruptor.
  const [soundOn, setSoundOn] = useState(true);
  const [repeatOn, setRepeatOn] = useState(true);

  // Arrastrar tarjetas: solo con ratón y tablero en columnas (lg). En el móvil
  // arrastrar choca con el scroll; ahí manda el botón de cada tarjeta.
  const [canDrag, setCanDrag] = useState(false);
  const [drag, setDrag] = useState<{ id: string; to: DropKey } | null>(null);
  const [over, setOver] = useState<DropKey | null>(null);
  const [payRequests, setPayRequests] = useState<Record<string, number>>({});
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px) and (pointer: fine)");
    const sync = () => setCanDrag(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const prevIds = useRef<Set<string>>(new Set());
  // Distingue la primera carga de un panel vacío: el primer pedido nuevo sí
  // cambia a la pestaña "Nuevos".
  const initialLoadDone = useRef(false);


  const loadOrders = useCallback(async () => {
    try {
      const res = await fetch(`/api/orders/${tenant}${storeFilter ? `?store=${encodeURIComponent(storeFilter)}` : ""}`, { cache: "no-store" });
      if (res.status === 401) {
        router.replace(`/admin/${tenant}/login`);
        return;
      }
      if (!res.ok) {
        setError("No se pudieron cargar los pedidos. Reintentando…");
        return;
      }
      const data = (await res.json()) as OrdersResponse;
      const incoming = data.orders ?? [];
      const hasNew = incoming.some((o) => !prevIds.current.has(o.id));
      if (hasNew && initialLoadDone.current) setTab("NEW");
      prevIds.current = new Set(incoming.map((o) => o.id));
      initialLoadDone.current = true;
      setOrders(incoming);
      setTableRounds(data.tableRounds ?? []);
      setHistory(data.history ?? []);
      if (data.estimates) setEstimates(data.estimates);
      setStoreLive(data.store ?? null);
      setCourierEnabled(!!data.courierEnabled);
      setPrintingEnabled(!!data.printingEnabled);
      setDeliveryRiders(data.deliveryRiders ?? []);
      setCanManageDeliveryRiders(!!data.canManageDeliveryRiders);
      setStores(data.stores ?? []);
      setError("");
    } catch {
      setError("Sin conexión. Reintentando…");
    } finally {
      setLoading(false);
      setNow(Date.now());
    }
  }, [tenant, router, storeFilter]);

  useEffect(() => {
    loadOrders();
    const poll = setInterval(loadOrders, POLL_MS);
    const clock = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => {
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [loadOrders]);

  // Llegada desde el aviso «Nuevo pedido» (#pedido-<id>): abrir su columna, llevarlo a la vista y resaltarlo.
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current) return;
    const id = window.location.hash.startsWith("#pedido-") ? window.location.hash.slice(8) : "";
    const order = id ? orders.find((o) => o.id === id) : undefined;
    if (!order) return;
    focused.current = true;
    const col = COLUMNS.find((c) => c.statuses.includes(order.status));
    if (col) setTab(col.key);
    requestAnimationFrame(() => {
      const el = [...document.querySelectorAll<HTMLElement>(`[id="pedido-${id}"]`)].find((n) => n.offsetParent !== null);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.style.outline = "3px solid var(--p-brand)";
      el.style.outlineOffset = "2px";
      setTimeout(() => { el.style.outline = ""; el.style.outlineOffset = ""; }, 2600);
    });
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, [orders]);

  // Pedido nuevo detectado por el aviso global: refrescar el tablero ya.
  useEffect(() => {
    const onNew = () => loadOrders();
    window.addEventListener("panel-new-order", onNew);
    return () => window.removeEventListener("panel-new-order", onNew);
  }, [loadOrders]);

  useEffect(() => {
    const sync = () => {
      setSoundOn(soundEnabled());
      setRepeatOn(repeatUntilAccepted());
    };
    sync();
    window.addEventListener(SOUND_EVENT, sync);
    return () => window.removeEventListener(SOUND_EVENT, sync);
  }, []);

  async function toggleSound() {
    const next = !soundOn;
    setSoundEnabled(next);
    if (next && (await unlockAudio())) playOrderChime();
  }

  // newStatus null = solo apuntar el cobro de un pedido ya entregado.
  async function handleStatus(orderId: string, newStatus: string | null, paidWith?: PaidWith) {
    setUpdating(orderId);
    setError("");
    try {
      const res = await fetch(`/api/orders/status/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(newStatus && { status: newStatus }), ...(paidWith && { paidWith }) }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; refundError?: string | null };
      await loadOrders();
      // Después de refrescar (que borra los avisos): el error o, si se canceló un
      // pedido pagado online y la pasarela no devolvió el dinero, ese aviso.
      if (!res.ok) setError(data.error ?? "No se pudo actualizar el pedido");
      else if (data.refundError) setError(data.refundError);
    } catch {
      setError("Sin conexión. No se pudo actualizar el pedido.");
    } finally {
      setUpdating(null);
    }
  }


  // Reimprimir comanda o ticket: con vista previa (o al momento si así se ha configurado).
  // La cola la vacía el agente del local.
  const printer = usePrintPreview(tenant);
  function handlePrint(orderId: string, kind: "KITCHEN" | "RECEIPT") {
    const o = [...orders, ...history].find((x) => x.id === orderId);
    printer.print(orderId, kind, o?.orderNumber ? `#${o.orderNumber}` : undefined);
  }

  // Repartidor propio: asignar o quitar una asignación de un pedido a domicilio.
  async function handleAssignRider(orderId: string, riderId: string | null) {
    setUpdating(orderId);
    setError("");
    try {
      const res = await fetch(`/api/admin/${tenant}/repartidores/asignar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, riderId }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      await loadOrders();
      if (!res.ok) setError(data.error ?? "No se pudo asignar el repartidor");
    } catch {
      setError("Sin conexión. No se pudo asignar el repartidor.");
    } finally {
      setUpdating(null);
    }
  }

  // Repartidor externo: pedir/reintentar (POST) o cancelar (DELETE).
  async function handleCourier(orderId: string, action: "request" | "cancel") {
    setUpdating(orderId);
    setError("");
    try {
      const res = await fetch(`/api/admin/${tenant}/courier/${orderId}`, { method: action === "request" ? "POST" : "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      await loadOrders();
      if (!res.ok) setError(data.error ?? "No se pudo gestionar el repartidor");
    } catch {
      setError("Sin conexión. Inténtalo de nuevo.");
    } finally {
      setUpdating(null);
    }
  }

  // Soltar la tarjeta: la misma transición que el botón. Si hay que cobrar al
  // entregar, la tarjeta pregunta cómo ha pagado en vez de cerrarse sin más.
  function handleDrop(key: DropKey) {
    const current = drag;
    setDrag(null);
    setOver(null);
    if (!current || current.to !== key) return;
    const order = orders.find((o) => o.id === current.id);
    const action = order && nextAction(order);
    if (!order || !action) return;
    const needsPay = action.status === "DELIVERED" && order.paymentStatus !== "PAID" && order.paymentStatus !== "REFUNDED";
    if (needsPay) setPayRequests((r) => ({ ...r, [order.id]: (r[order.id] ?? 0) + 1 }));
    else handleStatus(order.id, action.status);
  }
  const dropProps = (key: DropKey) =>
    canDrag
      ? {
          onDragOver: (e: React.DragEvent) => {
            if (drag?.to !== key) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (over !== key) setOver(key);
          },
          onDragLeave: (e: React.DragEvent) => {
            if (over === key && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
          },
          onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            handleDrop(key);
          },
        }
      : {};
  const dragged = drag ? orders.find((o) => o.id === drag.id) : null;
  const dropLabel = dragged ? nextAction(dragged)?.label : null;

  const byColumn = (key: ColumnKey) => {
    const col = COLUMNS.find((c) => c.key === key);
    return col ? orders.filter((o) => col.statuses.includes(o.status) && (channel === "ALL" || (channel === "DELIVERY" ? o.channel === "DELIVERY" : channel === "PICKUP" ? o.channel !== "DELIVERY" : false))) : [];
  };

  async function serveRound(r: TableRound) {
    setUpdating(r.id);
    try {
      const res = await fetch(`/api/admin/${tenant}/mesas/servir`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({orderId:r.orderId,round:r.round})});
      if (!res.ok) {setError((await res.json()).error ?? "No se pudo marcar servido"); return;}
      await loadOrders();
    } catch {setError("No se pudo marcar servido");} finally {setUpdating(null);}
  }
  const roundsByColumn = (key: ColumnKey) => channel === "ALL" || channel === "TABLE" ? tableRounds.filter(r => r.status === key) : [];
  const [collectFor, setCollectFor] = useState<string | null>(null); // pedido del historial al que apuntar el cobro
  const [openHist, setOpenHist] = useState<string | null>(null); // pedido del historial desplegado
  const delivered = history.filter((o) => o.status === "DELIVERED").length;
  const cancelled = history.length - delivered;

  return (
    <div className="text-[var(--p-ink)]">
      {printer.node}
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-3xl font-semibold tracking-tight sm:text-4xl">
            Pedidos
            {perms.station && <span className="rounded-full bg-[var(--p-brand-soft)] px-3 py-1 text-sm font-semibold tracking-normal text-[var(--p-brand)]">Vista de {perms.station === "COCINA" ? "cocina" : "barra"}</span>}
          </h1>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--p-muted)]">
            <span className={`h-2 w-2 rounded-full ${error ? "bg-red-500" : "bg-emerald-400"}`} />
            {error ? "Problema de conexión" : "En directo"}
            {!error && <span className="hidden sm:inline">· actualiza cada 10 s</span>}
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          {/* Todos los pedidos se apuntan aquí: en el local o por teléfono */}
          {newOrder && (
            <button type="button" onClick={() => setComposer({ phone: false })} className="p-press col-span-2 flex min-h-12 items-center justify-center gap-1.5 rounded-full bg-[var(--p-brand)] px-5 text-sm font-semibold text-[var(--p-on-brand)] shadow-sm">
              ＋ Nuevo pedido
            </button>
          )}
          <button
            onClick={toggleSound}
            aria-pressed={soundOn}
            title={soundOn ? "Silenciar los avisos" : "Activar los avisos sonoros"}
            className={`p-press min-h-12 rounded-full border px-3 py-2 text-xs font-semibold ${
              soundOn
                ? "border-transparent bg-black/[0.05] text-[var(--p-ink)] hover:bg-black/[0.08]"
                : "border-[var(--p-accent)] bg-[var(--p-accent)] text-white"
            }`}
          >
            {soundOn ? "🔔 Sonido activado" : "🔕 Sonido silenciado"}
          </button>
          {soundOn && (
            <button
              onClick={() => setRepeatUntilAccepted(!repeatOn)}
              aria-pressed={repeatOn}
              title={repeatOn ? "Suena sin parar hasta que aceptes el pedido" : "Suena una sola vez por pedido nuevo"}
              className="p-press min-h-12 rounded-full border border-transparent bg-black/[0.05] px-3 py-2 text-xs font-semibold text-[var(--p-ink)] hover:bg-black/[0.08]"
            >
              {repeatOn ? "🔁 Repetir hasta aceptar" : "1️⃣ Sonar una vez"}
            </button>
          )}
        </div>
      </header>

      {!soundOn && (
        <p className="mb-4 rounded-2xl bg-[var(--p-accent-soft)] px-4 py-3 text-sm text-[var(--p-accent)]">
          Los avisos sonoros están silenciados. No oirás los pedidos nuevos.
        </p>
      )}

      {stores.length > 1 && (
        <label className="mb-4 flex items-center gap-2 text-sm">
          <span className="font-medium text-[var(--p-muted)]">📍 Local</span>
          <NoraSelect
            value={storeFilter}
            onChange={(e) => {
              setStoreFilter(e.target.value);
              try {
                localStorage.setItem(STORE_FILTER_KEY, e.target.value);
              } catch {}
            }}
            className="rounded-full border border-[var(--p-line)] bg-[var(--p-surface)] px-3 py-1.5 text-sm font-medium"
          >
            <option value="">Todos los locales</option>
            {stores.map((st) => (
              <option key={st.id} value={st.id}>
                {st.name}
              </option>
            ))}
          </NoraSelect>
        </label>
      )}
      {storeLive && (stores.length <= 1 || storeFilter) && <StoreControls tenant={tenant} live={storeLive} onChange={loadOrders} store={storeFilter || null} />}

      {error && <div className="mb-4 rounded-2xl bg-[var(--p-accent-soft)] px-4 py-2 text-sm text-[var(--p-accent)]">{error}</div>}

      {!perms.station && <nav aria-label="Canales de pedidos" className="mb-4 grid grid-cols-4 gap-1.5">{[["ALL","Todos"],["TABLE","Mesa"],["PICKUP","Recogida"],["DELIVERY","Domicilio"]].map(([key,label]) => <button key={key} type="button" aria-pressed={channel === key} onClick={() => {setChannel(key); if(key === "TABLE") setTab("PREPARING");}} className={`min-h-11 rounded-full px-1 text-xs sm:text-sm font-semibold ${channel === key ? "bg-[var(--p-brand)] text-[var(--p-on-brand)]" : "bg-black/[0.05]"}`}>{label}</button>)}</nav>}
      {/* Pestañas con contador (móvil / tablet vertical) */}
      <nav aria-label="Estados de pedidos" className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:hidden">
        {COLUMNS.map((col) => {
          const count = byColumn(col.key).length + roundsByColumn(col.key).length;
          const active = tab === col.key;
          return (
            <button
              key={col.key}
              onClick={() => setTab(col.key)}
              aria-pressed={active}
              className={`p-press flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-semibold ${
                active ? "bg-[var(--p-brand)] text-[var(--p-on-brand)]" : "bg-black/[0.05] text-[var(--p-ink)]"
              }`}
            >
              {col.label}
              <span
                className={`rounded-full px-1.5 text-xs tabular-nums ${
                  col.key === "NEW" && count > 0 ? "bg-[var(--p-accent)] text-white" : active ? "bg-white/20 text-[var(--p-on-brand)]" : "bg-black/[0.06] text-[var(--p-ink)]"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </nav>

      {loading ? (
        <div className="py-20 text-center text-[var(--p-muted)]">Cargando pedidos…</div>
      ) : (
        <div>
          <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
            {COLUMNS.map((col) => {
              const list = byColumn(col.key);
              const isTarget = drag?.to === col.key;
              const dimmed = !!drag && !isTarget;
              return (
                <section
                  key={col.key}
                  {...dropProps(col.key)}
                  className={`${tab === col.key ? "block" : "hidden lg:block"} rounded-2xl transition-[opacity,box-shadow,background-color] duration-150 ${
                    dimmed ? "opacity-40" : ""
                  } ${isTarget ? "-m-2 bg-[var(--p-brand)]/[0.06] p-2 ring-2 ring-dashed ring-[var(--p-brand-soft)]" : ""} ${over === col.key ? "!bg-[var(--p-brand)]/[0.12] !ring-[var(--p-brand)]" : ""}`}
                >
                  <h2
                    className={`mb-3 hidden items-center justify-between px-1 text-[15px] font-semibold lg:flex ${col.accent}`}
                  >
                    <span>
                      {col.label}
                    </span>
                    <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-black/[0.05] px-2 text-sm tabular-nums text-[var(--p-ink)]">{list.length + roundsByColumn(col.key).length}</span>
                  </h2>
                  {isTarget && (
                    <p className="mb-3 rounded-xl border border-dashed border-[var(--p-brand)] bg-[var(--p-surface)] px-3 py-2 text-center text-sm font-semibold text-[var(--p-brand)]">
                      Suelta aquí · {dropLabel}
                    </p>
                  )}
                  <div className="space-y-3">
                    {roundsByColumn(col.key).map(r => <article key={r.id} className="rounded-2xl bg-[var(--p-surface)] p-4 shadow-sm ring-1 ring-[var(--p-line)]"><p className="text-xs font-semibold text-[var(--p-muted)]">En mesa · Ronda {r.round}</p><h3 className="mt-1 text-lg font-semibold">Mesa {r.tableName}</h3><p className="text-sm font-medium">{r.status === "READY" ? "Listo para servir" : "En cocina"}</p><ul className="my-3 space-y-2 text-sm">{r.items.map(i => <li key={i.id}><span>{i.quantity}× {i.productName}{i.readyAt ? <>{" "}<NoraCheckmark /></> : ""}</span>{modifierLabels(i.modifiers).length > 0 && <p className="text-xs text-[var(--p-muted)]">{modifierLabels(i.modifiers).join(" · ")}</p>}{i.note && <p className="text-xs">{i.note}</p>}</li>)}</ul>{r.status === "READY" && <button type="button" disabled={updating === r.id} onClick={() => void serveRound(r)} className="mb-3 min-h-12 w-full rounded-full bg-[var(--p-brand)] px-4 text-sm font-semibold text-[var(--p-on-brand)] disabled:opacity-50">{updating === r.id ? "Guardando…" : "Marcar como servido"}</button>}<p className="text-xs text-[var(--p-muted)]">La cuenta se gestiona desde Mesas.</p></article>)}
                    {list.length === 0 && roundsByColumn(col.key).length === 0 ? (
                      <p className="rounded-2xl border border-dashed border-[var(--p-line)] bg-[var(--p-surface)] px-4 py-10 text-center text-sm text-[var(--p-faint)]">
                        {col.key === "NEW" ? "Sin pedidos nuevos" : "No hay pedidos en este estado"}
                      </p>
                    ) : (
                      list.map((o) => (
                        <OrderCard
                          key={o.id}
                          order={o}
                          perms={perms}
                          estimates={estimates}
                          now={now}
                          busy={updating === o.id}
                          onStatus={handleStatus}
                          courierEnabled={courierEnabled}
                          onCourier={handleCourier}
                          deliveryRiders={deliveryRiders}
                          onAssignRider={canManageDeliveryRiders ? handleAssignRider : undefined}
                          printingEnabled={printingEnabled}
                          onPrint={handlePrint}
                          draggable={canDrag && !perms.station && !!dropTarget(o)}
                          dragging={drag?.id === o.id}
                          onDragStart={(id) => {
                            const to = dropTarget(o);
                            if (to) setDrag({ id, to });
                          }}
                          onDragEnd={() => {
                            setDrag(null);
                            setOver(null);
                          }}
                          payRequest={payRequests[o.id] ?? 0}
                        />
                      ))
                    )}
                  </div>
                </section>
              );
            })}
          </div>

          {/* Zona «Entregado»: barra fija abajo mientras se arrastra un pedido listo o en reparto (solo lg) */}
          {drag?.to === "DONE" && (
            <div
              {...dropProps("DONE")}
              className={`fixed inset-x-4 bottom-5 z-30 rounded-2xl border-2 border-dashed py-6 text-center text-[15px] font-semibold shadow-lg transition-colors lg:left-[calc(16rem+2.5rem)] lg:[.menu-mini_&]:left-[calc(4.5rem+2.5rem)] lg:right-10 ${
                over === "DONE" ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-emerald-400/70 bg-emerald-50/90 text-emerald-700"
              }`}
            >
              <NoraCheckmark /> Suelta aquí · {dropLabel}
            </div>
          )}

          {tableRounds.some(r => r.status === "SERVED") && <details className="mt-5 rounded-2xl bg-[var(--p-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04)] [&[open]]:pb-3 sm:[&[open]]:pb-4"><summary className="cursor-pointer px-5 py-4 text-[15px] font-semibold">Rondas servidas · {tableRounds.filter(r => r.status === "SERVED").length}</summary><ul className="mx-3 space-y-2 rounded-2xl bg-[var(--p-bg)] p-2 sm:mx-4 sm:p-3">{tableRounds.filter(r => r.status === "SERVED").map(r => <li key={r.id} className="rounded-2xl bg-[var(--p-surface)] px-3 text-sm shadow-[0_1px_2px_rgba(0,0,0,0.05)] ring-1 ring-black/[0.04]"><details className="group open:pb-3">
                <summary className="flex min-h-14 w-full cursor-pointer list-none items-center gap-3 py-2 text-left">
                  <span aria-hidden className="text-[var(--p-muted)] transition-transform group-open:rotate-90"><NoraChevron className="-rotate-90" /></span>
                  <span className="min-w-0 flex-1"><span className="block truncate"><span className="font-bold">{r.orderNumber != null ? "#" + r.orderNumber : ""}</span> <span className="font-medium">Mesa {r.tableName}</span></span><span className="block truncate text-xs text-[var(--p-muted)]">Ronda {r.round} · {new Date(r.servedAt ?? r.createdAt).toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"})}</span></span>
                  <span className="flex shrink-0 flex-col items-end gap-1"><span className="font-semibold tabular-nums">{toEuros(r.totalCents)}</span><span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Servido</span></span>
                </summary>
                <div className="rounded-2xl bg-[var(--p-bg)] p-4">
                  <ul className="space-y-2">{r.items.map(l=><li key={l.id} className="flex gap-2"><span className="w-7 shrink-0 font-semibold">{l.quantity}×</span><span className="min-w-0 flex-1">{l.productName}{modifierLabels(l.modifiers).length>0 && <span className="block text-xs text-[var(--p-muted)]">{modifierLabels(l.modifiers).join(" · ")}</span>}{l.note && <span className="block text-xs text-[var(--p-muted)]">{l.note}</span>}</span><span className="shrink-0 tabular-nums">{toEuros(l.totalCents)}</span></li>)}</ul>
                  <div className="mt-3 space-y-1 border-t border-black/10 pt-3"><p>Pedido: Sala · Mesa {r.tableName}</p><p>Servido: {new Date(r.servedAt ?? r.createdAt).toLocaleString("es-ES")}</p><p>Pago: {r.paymentStatus === "PAID" ? "Pagado" : "Cuenta abierta · consultar en Mesas"}</p><p className="pt-2 font-semibold">Subtotal de ronda {toEuros(r.totalCents)}</p></div>
                </div>
              </details></li>)}</ul></details>}
          <details open className="mt-8 rounded-2xl bg-[var(--p-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04)] [&[open]]:pb-3 sm:[&[open]]:pb-4">
            <summary className="cursor-pointer px-5 py-4 text-[15px] font-semibold">
              Últimas 24 h · {delivered} entregados · {cancelled} cancelados
            </summary>
            {history.length === 0 ? (
              <p className="px-4 pb-4 text-sm text-[var(--p-muted)]">Todavía no hay pedidos cerrados.</p>
            ) : (
              <ul className="mx-3 space-y-2 rounded-2xl bg-[var(--p-bg)] p-2 sm:mx-4 sm:p-3">
                {history.map((o) => (
                  <li key={o.id} className={`rounded-2xl bg-[var(--p-surface)] px-3 text-sm shadow-[0_1px_2px_rgba(0,0,0,0.05)] ring-1 ring-black/[0.04] ${openHist === o.id ? "pb-3" : ""}`}>
                    {/* Nombre y hora arriba; de dónde viene y cómo, debajo; importe y estado a la derecha. Nada cortado. */}
                    <button type="button" onClick={() => setOpenHist(openHist === o.id ? null : o.id)} aria-expanded={openHist === o.id} className={`flex min-h-14 w-full items-center gap-3 py-2 text-left ${o.status === "CANCELLED" ? "opacity-60" : ""}`}>
                      <span aria-hidden className={`text-[var(--p-muted)] transition-transform ${openHist === o.id ? "rotate-90" : ""}`}><NoraChevron className="-rotate-90" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">
                          <span className="font-bold">{orderLabel(o)}</span> <span className="font-medium">{o.customerName}</span>
                        </span>
                        <span className="block truncate text-xs text-[var(--p-muted)]">
                          {new Date(o.createdAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })} · {fromLabel(o.source)} · {howLabel(o)}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className={`font-semibold tabular-nums ${o.status === "CANCELLED" ? "line-through" : ""}`}>{toEuros(o.totalCents)}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${o.status === "DELIVERED" ? "bg-emerald-50 text-emerald-700" : o.cancelledBy === "CUSTOMER" ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-600"}`}>
                          {o.status === "DELIVERED" ? "Entregado" : cancelLabel(o)}
                        </span>
                      </span>
                    </button>
                    {o.status === "DELIVERED" && o.paymentStatus !== "PAID" && o.paymentStatus !== "REFUNDED" && o.totalCents > 0 && perms.canCharge && (
                      <button type="button" onClick={() => setCollectFor(collectFor === o.id ? null : o.id)} className="mb-2 ml-6 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100">
                        Sin cobrar · apuntar
                      </button>
                    )}
                    {openHist === o.id && (
                      <HistoryDetail
                        o={o}
                        onPrint={(kind) => handlePrint(o.id, kind)}
                        invoiceHref={o.status === "DELIVERED" && o.paymentStatus === "PAID" && o.totalCents > 0 && perms.canInvoice ? `/admin/${tenant}/facturas?pedido=${o.id}` : null}
                      />
                    )}
                    {collectFor === o.id && (
                      <div className="basis-full">
                        <PaidWithChooser
                          compact
                          title={`¿Cómo pagó el ${orderLabel(o)}?`}
                          busy={updating === o.id}
                          onCancel={() => setCollectFor(null)}
                          onPick={(m) => {
                            setCollectFor(null);
                            handleStatus(o.id, null, m);
                          }}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </details>
        </div>
      )}
      {composer && newOrder && (
        <NewOrder
          tenant={tenant}
          {...newOrder}
          startPhone={composer.phone}
          onClose={() => {
            setComposer(null);
            void loadOrders();
          }}
        />
      )}
    </div>
  );
}

const HISTORY_ACTION = "inline-flex min-h-11 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-full bg-black/[0.05] px-1 text-xs font-semibold sm:px-4";

// Detalle de un pedido del historial («Últimas 24 h»): qué llevaba, el cliente,
// cómo se pagó y reimprimir. Ver docs/PEDIDOS.md
const PAY_TEXT: Record<string, string> = { CASH: "Efectivo", CARD_TERMINAL: "Datáfono", BIZUM: "Bizum", CARD: "Tarjeta online", IN_STORE: "Al recoger o entregar" };
function HistoryDetail({ o, onPrint, invoiceHref }: { o: Order; onPrint: (kind: "KITCHEN" | "RECEIPT") => void; invoiceHref: string | null }) {
  const euros = (c: number) => (c / 100).toLocaleString("es-ES", { style: "currency", currency: "EUR" });
  const how = howLabel(o);
  const from = o.source === "TABLE" ? `Sala · ${o.customerName}` : fromLabel(o.source);
  return (
    <div className="basis-full rounded-2xl bg-[var(--p-bg)] p-4 text-sm">
      <ul className="space-y-1.5">
        {o.items.map((l) => (
          <li key={l.id} className="flex gap-2">
            <span className="w-7 shrink-0 font-semibold tabular-nums">{l.quantity}×</span>
            <span className="min-w-0 flex-1">
              {l.productName}
              {modifierLabels(l.modifiers).length > 0 && <span className="block text-xs text-[var(--p-muted)]">{modifierLabels(l.modifiers).join(" · ")}</span>}
              {l.note && <span className="block text-xs text-[var(--p-muted)]">Nota: {l.note}</span>}
            </span>
            <span className="tabular-nums">{euros(l.totalCents)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 grid gap-x-4 gap-y-1 border-t border-[var(--p-line)] pt-3 sm:grid-cols-2">
        <p><span className="text-[var(--p-muted)]">Pedido:</span> {from} · {how}</p>
        <p><span className="text-[var(--p-muted)]">Hora:</span> {new Date(o.createdAt).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
        {o.customerPhone && <p><span className="text-[var(--p-muted)]">Teléfono:</span> <a href={`tel:${o.customerPhone}`} className="font-medium text-[var(--p-brand)]">{o.customerPhone}</a></p>}
        {o.customerAddress && <p><span className="text-[var(--p-muted)]">Dirección:</span> {o.customerAddress}</p>}
        <p><span className="text-[var(--p-muted)]">Pago:</span> {o.totalCents === 0 ? "Sin importe (0 €)" : o.paymentStatus === "PAID" ? PAY_TEXT[o.paymentMethod ?? ""] ?? "Cobrado" : o.paymentStatus === "REFUNDED" ? "Devuelto" : "Sin cobrar"}</p>
        {(o.tipCents ?? 0) > 0 && <p><span className="text-[var(--p-muted)]">Propina:</span> {euros(o.tipCents ?? 0)}</p>}
        {o.coupon && <p><span className="text-[var(--p-muted)]">Cupón:</span> {o.coupon.code}</p>}
      </div>
      {o.notes && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-amber-900">Nota: {o.notes}</p>}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <p className="text-base font-semibold">Total {euros(o.totalCents)}</p>
        <div className={`grid gap-1.5 sm:flex sm:items-center sm:gap-2 ${invoiceHref ? "grid-cols-3" : "grid-cols-2"}`}>
          {invoiceHref && (
            <Link href={invoiceHref} className={HISTORY_ACTION}>
              <span aria-hidden className="hidden sm:inline">🧾</span> Factura
            </Link>
          )}
          <button type="button" onClick={() => onPrint("KITCHEN")} className={HISTORY_ACTION}>
            <span aria-hidden className="hidden sm:inline">🖨</span> Comanda
          </button>
          <button type="button" onClick={() => onPrint("RECEIPT")} className={HISTORY_ACTION}>
            <span aria-hidden className="hidden sm:inline">🖨</span> Ticket
          </button>
        </div>
      </div>
    </div>
  );
}
