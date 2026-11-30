"use client";

import { ask } from "@/app/lib/dialog";
import { CASH_DENOMINATIONS } from "@/app/lib/cashCount";
import { useState } from "react";
import PanelPortal from "../PanelPortal";
import { usePrintPreview } from "../PrintPreview";

// Hoja «Caja»: abrir con un fondo (obligatorio para vender en la Caja; se
// escribe el total o se cuenta por billetes), apuntar entradas y salidas de
// efectivo, cerrar el turno (X, cualquiera) y cerrar el día (Z, encargado o
// gerente) contando el cajón. Si no cuadra, la nota es obligatoria. Quien no
// tiene «Ve lo recaudado» cuenta a ciegas: no ve cuánto debería haber ni la
// diferencia. Ver docs/CAJA.md

type PayKey = "CASH" | "CARD_TERMINAL" | "BIZUM" | "CARD" | "IN_STORE";
type Invitation = { name: string; quantity: number; valueCents: number; by: string | null };
type Figures = { orders: number; byPayment: Record<PayKey, number>; totalCents: number; cashSalesCents: number; cashRefundsCents?: number; inCents: number; outCents: number; expectedCashCents: number; invitations?: Invitation[]; invitedCents?: number };
type Movement = { id: string; kind: "IN" | "OUT" | "WITHDRAWAL"; amountCents: number; reason: string; userName: string | null; createdAt: string };
export type ClosingSummaryView = { orders: number; byPayment: Record<string, number>; totalCents: number; inCents: number; outCents: number; tipsCents?: number; discountCents?: number; cancelled?: number; refundedCents?: number; cashRefundsCents?: number; taxRate?: number; baseCents?: number; taxCents?: number; invitations?: Invitation[]; invitedCents?: number };
// Un turno cerrado (informe X). Quien cuenta a ciegas solo recibe hora, quién y nota.
export type ShiftView = { id: string; number: number; startedAt: string; endedAt: string; startedByName: string | null; closedByName: string | null; openingCashCents?: number; expectedCashCents?: number; countedCashCents?: number; differenceCents?: number; summary?: ClosingSummaryView; notes: string | null };
export type Closing = { id: string; openedAt: string; closedAt: string; openedByName: string | null; closedByName: string | null; openingFloatCents: number; countedCashCents: number; expectedCashCents: number; differenceCents: number; notes: string | null; summary?: ClosingSummaryView | null; shifts?: ShiftView[] };
export type CashState = {
  seesTakings: boolean;
  storeId: string;
  registerId: string | null;
  registers: { id: string; name: string }[];
  stores?: { id: string; name: string }[];
  canManage?: boolean;
  drawers?: { id: string; name: string }[];
  canRefund?: boolean;
  canOpenShift: boolean;
  canDrawer: boolean;
  canReopen: boolean;
  latestClosedId: string | null;
  canCloseDay: boolean; // encargado o gerente (o a quien se lo presten): cierre del día (Z)
  canLend: boolean; // encargado o gerente: puede prestar la caja
  lent: { by: string | null; closeDay: boolean; until: string | null } | null; // tiene la caja prestada
  open: {
    id: string;
    openedAt: string;
    openedByName: string | null;
    blindCount?: boolean;
    openingFloatCents: number;
    movements: Movement[];
    shift: { number: number; startedAt: string; startedByName: string | null; openingCashCents: number | null } | null; // el turno en curso
    shifts: ShiftView[]; // turnos ya cerrados hoy
  } | null;
  figures: Figures | null; // el turno en curso
  dayFigures: Figures | null; // todo el día
  history: Closing[];
  reasons: string[];
};
type Closed = { kind: "X" | "Z"; id: string; shiftNumber: number; countedCashCents: number; expectedCashCents?: number; differenceCents?: number; figures?: Figures; dayFigures?: Figures | null; dayDifferenceCents?: number | null };
type CloseKind = "X" | "Z";

const euros = (c: number) => (c / 100).toLocaleString("es-ES", { style: "currency", currency: "EUR" });
const parseEuros = (v: string): number | null => {
  const s = v.trim().replace(",", ".");
  if (s === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
};
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
const dayHour = (iso: string) => new Date(iso).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const PAY: Record<PayKey, string> = { CASH: "Efectivo", CARD_TERMINAL: "Datáfono", BIZUM: "Bizum", CARD: "Tarjeta online", IN_STORE: "Al recoger" };
const diffLabel = (d: number) => (d === 0 ? "Cuadra" : d > 0 ? `Sobran ${euros(d)}` : `Faltan ${euros(-d)}`);
const diffTone = (d: number) => (d === 0 ? "bg-emerald-50 text-emerald-700" : Math.abs(d) <= 100 ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-600");

function MoneyInput({ value, onChange, label, autoFocus }: { value: string; onChange: (v: string) => void; label: string; autoFocus?: boolean }) {
  return (
    <div className="relative">
      <input
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d,.]/g, "").replace(".", ","))}
        inputMode="decimal"
        placeholder="0,00"
        aria-label={label}
        className="w-full rounded-2xl border border-[var(--p-line)] bg-transparent px-4 py-3 pr-10 text-right text-3xl font-semibold tabular-nums outline-none focus:border-[var(--p-brand)]"
      />
      <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xl text-[var(--p-muted)]">€</span>
    </div>
  );
}

// start: abrir la hoja directamente en «cerrar caja» o en «entra / sale dinero»
// (botones de la página Caja).
export default function CashSessionSheet({
  tenant,
  state,
  onState,
  onClose,
  start = "main",
}: {
  tenant: string;
  state: CashState | null;
  onState: (s: CashState) => void;
  onClose: () => void;
  start?: "reopen" | "main" | "shift" | "close" | "in" | "out" | "movimientos";
}) {
  const api = `/api/admin/${tenant}/caja/sesion?${new URLSearchParams({ ...(state?.storeId && { store: state.storeId }), ...(state?.registerId && { register: state.registerId }) })}`;
  const printer = usePrintPreview(tenant); // vista previa del cierre antes de imprimir
  const [step, setStep] = useState<"main" | "move" | "close" | "done" | "movimientos">(start === "close" || start === "shift" ? "close" : start === "in" || start === "out" ? "move" : start === "movimientos" ? "movimientos" : "main");
  const [amount, setAmount] = useState("");
  const [moveKind, setMoveKind] = useState<"IN" | "OUT" | "WITHDRAWAL">(start === "in" ? "IN" : "OUT");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [closed, setClosed] = useState<Closed | null>(null);
  const [partialMsg, setPartialMsg] = useState("");
  const [blindCount, setBlindCount] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [moveRequestId, setMoveRequestId] = useState<string>();
  const [byCoins, setByCoins] = useState(false); // contar el cajón por billetes y monedas
  const [closeKind, setCloseKind] = useState<CloseKind>(start === "close" ? "Z" : "X");
  const [needNote, setNeedNote] = useState<{ diff: number | null } | null>(null); // no cuadra: nota obligatoria

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "No se pudo guardar");
      onState({ ...state, ...json } as CashState);
      return json as CashState & { closed?: Closed };
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function openCash() {
    const c = parseEuros(amount);
    if (c == null) return setError("Escribe con cuánto efectivo empiezas, por ejemplo 100. Si no dejas nada, pon 0.");
    if (await post({ action: start === "reopen" ? "reopen" : "open", sessionId: state?.latestClosedId, floatCents: c, blindCount, denominations: byCoins ? counts : undefined })) {
      setAmount("");
      setByCoins(false);
      setStep("main");
      onClose(); // abierta: a vender
    }
  }
  async function addMove() {
    const c = parseEuros(amount);
    if (!c) return setError("Escribe un importe.");
    if (!reason.trim()) return setError("Indica un motivo para el movimiento.");
    const requestId = moveRequestId ?? crypto.randomUUID();
    setMoveRequestId(requestId);
    if (await post({ action: "move", kind: moveKind, amountCents: c, reason, sessionId: state?.open?.id, requestId })) {
      setMoveRequestId(undefined);
      setAmount("");
      setStep("main");
    }
  }
  // Cerrar turno (X) o el día (Z). Se cuenta a ciegas; si no cuadra, el
  // servidor lo dice y pide una nota antes de guardar.
  async function closeCash() {
    const c = parseEuros(amount);
    if (c == null) return setError("Escribe el efectivo que has contado (puede ser 0).");
    if (needNote && !notes.trim()) return setError("Escribe una nota: por qué no cuadra la caja.");
    const isDay = closeKind === "Z";
    if (!needNote && !(await ask(isDay ? `¿Cerrar la caja del día con ${euros(c)} contados en el cajón?` : `¿Cerrar tu turno con ${euros(c)} contados en el cajón?`, { confirm: isDay ? "Cerrar el día" : "Cerrar el turno" }))) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: isDay ? "close" : "shift", countedCents: c, notes, sessionId: state?.open?.id, shiftNumber: state?.open?.shift?.number, denominations: byCoins ? counts : undefined }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.needNote) {
          setNeedNote({ diff: typeof json.differenceCents === "number" ? json.differenceCents : null });
          return;
        }
        throw new Error(json.error ?? "No se pudo guardar");
      }
      onState({ ...state, ...json } as CashState);
      setClosed(json.closed as Closed);
      setAmount("");
      setNotes("");
      setNeedNote(null);
      setByCoins(false);
      setStep("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setBusy(false);
    }
  }
  const startClose = (k: CloseKind) => {
    setCloseKind(k);
    setByCoins(false);
    setCounts({});
    setAmount("");
    setNotes("");
    setNeedNote(null);
    setError("");
    setStep("close");
  };


  // Cierre parcial (informe X): sale en la impresora y la caja sigue abierta.
  async function printPartial() {
    setBusy(true);
    setPartialMsg("");
    try {
      const res = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "partial" }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "No se pudo imprimir");
      setPartialMsg(json.printed ? "Cierre parcial enviado a la impresora. La caja sigue abierta." : "No hay impresora de tickets: las cifras de arriba son el cierre parcial.");
    } catch (e) {
      setPartialMsg(e instanceof Error ? e.message : "No se pudo imprimir");
    } finally {
      setBusy(false);
    }
  }

  const open = state?.open;
  const fig = state?.figures;

  return (
    <PanelPortal>
    {printer.node}
    <div className="fixed inset-0 z-50 flex items-end justify-center lg:items-center" role="dialog" aria-modal="true" aria-label="Caja">
      <button type="button" aria-label="Cerrar" onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div className="relative flex max-h-[92vh] w-full flex-col overflow-y-auto rounded-t-[24px] bg-[var(--p-surface)] p-5 pb-[max(20px,env(safe-area-inset-bottom))] text-[var(--p-ink)] lg:max-w-lg lg:rounded-[24px]">
        <div aria-hidden className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-black/15 lg:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Caja</h2>
            <p className="text-xs text-[var(--p-muted)]">{open ? `Abierta desde las ${hhmm(open.openedAt)}${open.openedByName ? ` · ${open.openedByName}` : ""}` : "Cerrada"}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full px-3 py-1 text-sm font-medium text-[var(--p-muted)] hover:bg-black/[0.05]">
            Cerrar
          </button>
        </div>

        {!state ? (
          <p className="py-8 text-center text-sm text-[var(--p-muted)]">Cargando…</p>
        ) : step === "done" && closed ? (
          /* ── Resultado del cierre (turno X o día Z) ── */
          <div className="mt-6 text-center" role="status">
            <p className="text-sm font-semibold text-[var(--p-muted)]">{closed.kind === "Z" ? "Caja del día cerrada" : `Turno ${closed.shiftNumber} cerrado`}</p>
            {closed.differenceCents != null ? (
              <>
                <p className={`mx-auto mt-3 inline-block rounded-2xl px-5 py-3 text-3xl font-semibold ${diffTone(closed.differenceCents)}`}>{diffLabel(closed.differenceCents)}</p>
                <dl className="mx-auto mt-5 max-w-xs space-y-1.5 text-left text-sm">
                  <Row label="Debería haber" value={euros(closed.expectedCashCents ?? 0)} />
                  <Row label="Contado" value={euros(closed.countedCashCents)} />
                  {closed.figures && <Row label={closed.kind === "Z" ? "Cobrado en el último turno" : "Cobrado en el turno"} value={euros(closed.figures.totalCents)} />}
                  {closed.kind === "Z" && closed.dayFigures && <Row label="Cobrado en todo el día" value={euros(closed.dayFigures.totalCents)} />}
                </dl>
                {closed.kind === "Z" && closed.dayDifferenceCents != null && (
                  <p className={`mx-auto mt-4 max-w-xs rounded-xl px-3 py-2 text-sm font-semibold ${diffTone(closed.dayDifferenceCents)}`}>
                    {closed.dayDifferenceCents === 0 ? "Día con cuadre perfecto" : `Descuadre del día: ${diffLabel(closed.dayDifferenceCents).toLowerCase()}`}
                  </p>
                )}
              </>
            ) : (
              <>
                <div className="mx-auto mt-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">✓</div>
                <p className="mt-3 text-sm text-[var(--p-muted)]">Recuento guardado: {euros(closed.countedCashCents)}. El encargado verá si cuadra.</p>
              </>
            )}
            {closed.kind === "X" && <p className="mt-4 text-sm">El siguiente turno empieza con <b className="tabular-nums">{euros(closed.countedCashCents)}</b> en el cajón.</p>}
            {closed.differenceCents != null && (
              <div className="mt-5 grid gap-2 sm:grid-cols-2">
                {closed.kind === "Z" ? (
                  <>
                    <button type="button" disabled={busy} onClick={() => printer.printReport({ sessionId: closed.id }, "hoy")} className="p-press min-h-12 rounded-2xl bg-black/[0.05] text-sm font-semibold disabled:opacity-50">
                      🖨 Imprimir resumen
                    </button>
                    <button type="button" disabled={busy} onClick={() => printer.printReport({ sessionId: closed.id, detailed: true }, "hoy")} className="p-press min-h-12 rounded-2xl bg-black/[0.05] text-sm font-semibold disabled:opacity-50">
                      🖨 Imprimir detallado
                    </button>
                  </>
                ) : (
                  <button type="button" disabled={busy} onClick={() => printer.printReport({ shiftId: closed.id }, `Turno ${closed.shiftNumber}`)} className="p-press min-h-12 rounded-2xl bg-black/[0.05] text-sm font-semibold disabled:opacity-50 sm:col-span-2">
                    🖨 Imprimir el turno
                  </button>
                )}
              </div>
            )}
            {partialMsg && <p className="mt-2 text-xs text-[var(--p-muted)]">{partialMsg}</p>}
            {closed.kind === "Z" && <p className="mt-4 text-xs text-[var(--p-muted)]">Queda guardado en Caja → «Cierres de caja», con cada turno, para verlo o imprimirlo cuando quieras.</p>}
            <button type="button" onClick={onClose} className="p-press mt-6 w-full rounded-full bg-[var(--p-brand)] py-3.5 text-base font-semibold text-white">
              Listo
            </button>
          </div>
        ) : !open ? (
          /* ── Abrir caja ── */
          <div className="mt-5">
            {start === "reopen" && <p className="mb-2 text-sm">Se abrirá una nueva sesión vinculada al último cierre.</p>}
            <p className="text-sm font-medium">¿Con cuánto efectivo empiezas?</p>
            <p className="mt-0.5 text-xs text-[var(--p-muted)]">Obligatorio para poder vender: el cambio que dejas en el cajón. Escribe el total o cuéntalo por billetes. Si no dejas nada, pon 0.</p>
            <div className="mt-3">
              <MoneyInput value={amount} onChange={setAmount} label="Fondo de apertura" autoFocus={!byCoins} />
            </div>
            {!byCoins && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[0, 50, 100, 150, 200].map((v) => (
                  <button key={v} type="button" onClick={() => setAmount(String(v))} className="p-press min-h-11 rounded-full bg-black/[0.05] px-3.5 text-sm font-semibold tabular-nums">
                    {v} €
                  </button>
                ))}
              </div>
            )}
            <button type="button" onClick={() => setByCoins((v) => !v)} aria-expanded={byCoins} className="mt-2 min-h-11 text-sm font-semibold text-[var(--p-brand)]">
              {byCoins ? "▾ Ocultar el recuento por billetes" : "▸ Contar por billetes y monedas"}
            </button>
            {byCoins && <CoinCounter onTotal={(c, values) => { setCounts(values); setAmount((c / 100).toFixed(2).replace(".", ",")); }} />}
            {state.seesTakings && <label className="mt-3 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={blindCount} onChange={(event) => setBlindCount(event.target.checked)} /> Arqueo ciego para esta jornada</label>}
            {error && <p className="mt-3 text-sm text-[var(--p-accent)]" role="alert">{error}</p>}
            <button type="button" onClick={openCash} disabled={busy || amount === ""} className="p-press mt-5 w-full rounded-full bg-[var(--p-brand)] py-3.5 text-base font-semibold text-white disabled:opacity-50">
              {busy ? "Abriendo…" : start === "reopen" ? "Reabrir último cierre" : "Abrir caja"}
            </button>
            {state.history.length > 0 && <History items={state.history} />}
          </div>
        ) : step === "move" ? (
          /* ── Entrada o salida de dinero ── */
          <div className="mt-5">
            <div className="flex gap-1.5 rounded-xl bg-black/[0.05] p-1" role="radiogroup" aria-label="Tipo de movimiento">
              {(
                [
                  ["OUT", "Sale dinero"],
                  ["WITHDRAWAL", "Retirada"],
                  ["IN", "Entra dinero"],
                ] as const
              ).map(([k, l]) => (
                <button key={k} type="button" role="radio" aria-checked={moveKind === k} onClick={() => setMoveKind(k)} className={`flex-1 rounded-lg py-2 text-sm font-semibold ${moveKind === k ? "bg-white shadow-[0_1px_3px_rgba(0,0,0,0.18)]" : "text-[var(--p-muted)]"}`}>
                  {l}
                </button>
              ))}
            </div>
            <div className="mt-3">
              <MoneyInput value={amount} onChange={setAmount} label="Importe" autoFocus />
            </div>
            <p className="mt-3 text-sm font-medium">Motivo</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {state.reasons.map((r) => (
                <button key={r} type="button" onClick={() => setReason(r)} aria-pressed={reason === r} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${reason === r ? "bg-[var(--p-ink)] text-white" : "bg-black/[0.05]"}`}>
                  {r}
                </button>
              ))}
            </div>
            <input aria-label="Detalle del motivo" value={reason} maxLength={120} onChange={(event) => setReason(event.target.value)} className="mt-3 min-h-11 w-full rounded-xl border border-[var(--p-line)] px-3 text-sm" />
            {error && <p className="mt-3 text-sm text-[var(--p-accent)]" role="alert">{error}</p>}
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setStep("main")} className="rounded-full border border-[var(--p-line)] px-5 py-3 text-sm font-medium">
                Volver
              </button>
              <button type="button" onClick={addMove} disabled={busy || !reason.trim()} className="p-press flex-1 rounded-full bg-[var(--p-brand)] py-3 text-sm font-semibold text-white disabled:opacity-50">
                {busy ? "Guardando…" : moveKind === "IN" ? "Apuntar entrada" : "Apuntar salida"}
              </button>
            </div>
          </div>
        ) : step === "close" ? (
          /* ── Cerrar turno (X) o día (Z): contar el cajón a ciegas ── */
          <div className="mt-5">
            <p className="text-base font-semibold">{closeKind === "Z" ? "Cerrar la caja del día (Z)" : `Cerrar el turno ${open.shift?.number ?? ""} (X)`}</p>
            <p className="mt-0.5 text-xs text-[var(--p-muted)]">
              {closeKind === "Z" ? "Cierra el último turno y el día. " : "El siguiente turno empezará con lo que cuentes. "}
              Cuenta billetes y monedas del cajón y escribe el total, o cuéntalo por billetes.
            </p>
            <div className="mt-3">
              <MoneyInput value={amount} onChange={(v) => { setAmount(v); setNeedNote(null); }} label="Efectivo contado" autoFocus={!byCoins} />
            </div>
            <button type="button" onClick={() => setByCoins((v) => !v)} aria-expanded={byCoins} className="mt-2 min-h-11 text-sm font-semibold text-[var(--p-brand)]">
              {byCoins ? "▾ Ocultar el recuento por billetes" : "▸ Contar por billetes y monedas"}
            </button>
            {byCoins && <CoinCounter onTotal={(c, values) => { setCounts(values); setAmount((c / 100).toFixed(2).replace(".", ",")); setNeedNote(null); }} />}
            {needNote && (
              <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900" role="alert">
                La caja no cuadra{needNote.diff != null ? `: ${diffLabel(needNote.diff).toLowerCase()}` : ""}. Vuelve a contar o explica por qué en la nota.
              </p>
            )}
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value.slice(0, 300))}
              rows={2}
              aria-label="Nota del cierre"
              placeholder={needNote ? "Nota obligatoria: un billete roto, un vale, un error de cambio…" : "Nota (si no cuadra será obligatoria)"}
              className={`mt-3 w-full resize-none rounded-xl border bg-transparent px-3 py-2.5 text-sm outline-none focus:border-[var(--p-brand)] ${needNote && !notes.trim() ? "border-amber-400" : "border-[var(--p-line)]"}`}
            />
            <input aria-label="Detalle del motivo" value={reason} maxLength={120} onChange={(event) => setReason(event.target.value)} className="mt-3 min-h-11 w-full rounded-xl border border-[var(--p-line)] px-3 text-sm" />
            {error && <p className="mt-3 text-sm text-[var(--p-accent)]" role="alert">{error}</p>}
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setStep("main")} className="rounded-full border border-[var(--p-line)] px-5 py-3 text-sm font-medium">
                Volver
              </button>
              <button type="button" onClick={closeCash} disabled={busy || amount === "" || (!!needNote && !notes.trim())} className="p-press flex-1 rounded-full bg-[var(--p-accent)] py-3 text-sm font-semibold text-white disabled:opacity-50">
                {busy ? "Guardando…" : needNote ? "Guardar con la nota" : closeKind === "Z" ? "Cerrar el día" : "Cerrar el turno"}
              </button>
            </div>
          </div>
        ) : step === "movimientos" ? (
          /* ── Solo movimientos, cierre parcial e historial (desde la página Caja, que ya enseña las cifras) ── */
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--p-muted)]">Entradas y salidas de hoy</p>
            {open.movements.length === 0 ? (
              <p className="mt-2 rounded-2xl bg-[var(--p-bg)] p-4 text-sm text-[var(--p-muted)]">Todavía no has metido ni sacado dinero del cajón. Hazlo con «+ Entra dinero» o «− Sale dinero».</p>
            ) : (
              <ul className="mt-1 divide-y divide-[var(--p-line)] text-sm">
                {open.movements.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{m.reason}</span>
                      <span className="block text-xs text-[var(--p-muted)]">
                        {hhmm(m.createdAt)}
                        {m.userName && ` · ${m.userName}`}
                      </span>
                    </span>
                    <span className={`shrink-0 font-semibold tabular-nums ${m.kind !== "IN" ? "text-[var(--p-accent)]" : "text-emerald-700"}`}>
                      {m.kind !== "IN" ? "−" : "+"}
                      {euros(m.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {fig && (
              <div className="mt-5 rounded-2xl bg-[var(--p-bg)] p-4">
                <p className="text-sm font-semibold">Cómo va la caja</p>
                <p className="mt-0.5 text-xs text-[var(--p-muted)]">Imprime las ventas y el efectivo esperado hasta ahora sin cerrar nada. Para el cambio de turno usa «Cerrar turno (X)».</p>
                <button type="button" onClick={printPartial} disabled={busy} className="p-press mt-3 min-h-12 w-full rounded-2xl bg-[var(--p-surface)] px-3 text-sm font-semibold ring-1 ring-[var(--p-line)] disabled:opacity-50">
                  Imprimir cómo va
                </button>
                {partialMsg && (
                  <p className="mt-2 text-center text-xs text-[var(--p-muted)]" role="status">
                    {partialMsg}
                  </p>
                )}
              </div>
            )}
            
          </div>
        ) : (
          /* ── Caja abierta ── */
          <div className="mt-5">
            {fig ? (
              <div className="rounded-2xl bg-[var(--p-bg)] p-4">
                <p className="text-xs uppercase tracking-wide text-[var(--p-muted)]">Debería haber en el cajón · turno {open.shift?.number ?? 1}</p>
                <p className="text-4xl font-semibold tabular-nums tracking-tight">{euros(fig.expectedCashCents)}</p>
                <dl className="mt-3 space-y-1 text-sm">
                  <Row label={(open.shift?.number ?? 1) > 1 ? "Al empezar el turno" : "Fondo de apertura"} value={euros(open.shift?.openingCashCents ?? open.openingFloatCents)} />
                  <Row label="+ Ventas en efectivo" value={euros(fig.cashSalesCents)} />
                  {fig.inCents > 0 && <Row label="+ Entradas" value={euros(fig.inCents)} />}
                  {fig.outCents > 0 && <Row label="− Salidas" value={euros(fig.outCents)} />}
                </dl>
                <div className="mt-3 border-t border-[var(--p-line)] pt-3">
                  <p className="text-xs text-[var(--p-muted)]">
                    Cobrado en este turno · {fig.orders} {fig.orders === 1 ? "pedido" : "pedidos"}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {(Object.keys(PAY) as PayKey[])
                      .filter((k) => fig.byPayment[k] > 0)
                      .map((k) => (
                        <span key={k} className="rounded-full bg-[var(--p-surface)] px-2.5 py-1 text-xs font-medium">
                          {PAY[k]} <span className="tabular-nums">{euros(fig.byPayment[k])}</span>
                        </span>
                      ))}
                    {fig.orders === 0 && <span className="text-xs text-[var(--p-muted)]">Todavía nada.</span>}
                  </div>
                </div>
              </div>
            ) : (
              <p className="rounded-2xl bg-[var(--p-bg)] p-4 text-sm text-[var(--p-muted)]">Fondo de apertura: {euros(open.openingFloatCents)}. Al cerrar contarás el cajón.</p>
            )}

            {open.movements.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--p-muted)]">Entradas y salidas</p>
                <ul className="mt-1 divide-y divide-[var(--p-line)] text-sm">
                  {open.movements.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                      <span className="min-w-0 truncate">
                        <span className="text-[var(--p-muted)]">{hhmm(m.createdAt)}</span> {m.reason}
                      </span>
                      <span className={`shrink-0 font-semibold tabular-nums ${m.kind !== "IN" ? "text-[var(--p-accent)]" : "text-emerald-700"}`}>
                        {m.kind !== "IN" ? "−" : "+"}
                        {euros(m.amountCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {state.canOpenShift && (
              <>
                <div className="mt-5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMoveKind("OUT");
                      setAmount("");
                      setError("");
                      setStep("move");
                    }}
                    className="p-press rounded-2xl bg-black/[0.05] px-3 py-3 text-sm font-semibold"
                  >
                    − Sale dinero
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoveKind("IN");
                      setAmount("");
                      setError("");
                      setStep("move");
                    }}
                    className="p-press rounded-2xl bg-black/[0.05] px-3 py-3 text-sm font-semibold"
                  >
                    + Entra dinero
                  </button>
                </div>
                <button type="button" onClick={() => startClose("X")} className="p-press mt-3 w-full rounded-full bg-[var(--p-ink)] py-3.5 text-base font-semibold text-white">
                  Cerrar turno (X)
                </button>
              </>
            )}
            {state.canCloseDay ? (
              <button type="button" onClick={() => startClose("Z")} className="p-press mt-2 w-full rounded-full bg-[var(--p-accent)] py-3.5 text-base font-semibold text-white">
                Cerrar caja del día (Z)
              </button>
            ) : (
              <p className="mt-2 text-center text-xs text-[var(--p-muted)]">Tu perfil no tiene permiso para cerrar el día.</p>
            )}
            {state.history.length > 0 && <History items={state.history} />}
          </div>
        )}
      </div>
    </div>
    </PanelPortal>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-[var(--p-muted)]">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

// Cierres anteriores (solo con «Ve lo recaudado»).
function History({ items }: { items: Closing[] }) {
  return (
    <div className="mt-6">
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--p-muted)]">Cierres anteriores</p>
      <ul className="mt-1 divide-y divide-[var(--p-line)]">
        {items.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <span className="min-w-0">
              <span className="block truncate font-medium first-letter:uppercase">{dayHour(c.closedAt)}</span>
              <span className="block truncate text-xs text-[var(--p-muted)]">
                Contado {euros(c.countedCashCents)}
                {c.closedByName ? ` · ${c.closedByName}` : ""}
                {c.notes ? ` · ${c.notes}` : ""}
              </span>
            </span>
            <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${diffTone(c.differenceCents)}`}>{diffLabel(c.differenceCents)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Recuento por billetes y monedas: cuántos hay de cada uno y la suma se pone sola.

function CoinCounter({ onTotal }: { onTotal: (cents: number, counts: Record<string, number>) => void }) {
  const [n, setN] = useState<Record<number, string>>({});
  const total = CASH_DENOMINATIONS.reduce((a, d) => a + d * (parseInt(n[d] || "0", 10) || 0), 0);
  const set = (d: number, v: string) => {
    const next = { ...n, [d]: v.replace(/\D/g, "").slice(0, 4) };
    setN(next);
    onTotal(CASH_DENOMINATIONS.reduce((a, x) => a + x * (parseInt(next[x] || "0", 10) || 0), 0), Object.fromEntries(Object.entries(next).map(([key, count]) => [key, Number(count) || 0])));
  };
  const label = (d: number) => (d >= 100 ? `${d / 100} €` : `${d} cts`);
  return (
    <div className="mt-2 rounded-2xl bg-[var(--p-bg)] p-3">
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-3">
        {CASH_DENOMINATIONS.map((d) => (
          <label key={d} className="flex items-center justify-between gap-2 text-sm">
            <span className={d >= 500 ? "font-semibold" : "text-[var(--p-muted)]"}>{label(d)}</span>
            <input value={n[d] ?? ""} onChange={(e) => set(d, e.target.value)} inputMode="numeric" placeholder="0" aria-label={`Cuántos de ${label(d)}`} className="w-16 rounded-lg border border-[var(--p-line)] bg-[var(--p-surface)] px-2 text-right tabular-nums" />
          </label>
        ))}
      </div>
      <p className="mt-2 flex justify-between border-t border-[var(--p-line)] pt-2 text-sm font-semibold">
        <span>Suma</span>
        <span className="tabular-nums">{euros(total)}</span>
      </p>
    </div>
  );
}
