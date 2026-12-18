"use client";
import NoraChevron from "@/app/components/NoraChevron";

import { useState } from "react";
import { ask } from "@/app/lib/dialog";

const field = "min-h-11 w-full min-w-0 rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-3 text-sm";
const cents = (value: string) => {
  if (value === "") return 0;
  const normalized = value.trim().replace(",", ".");
  return /^\d{1,5}(\.\d{1,2})?$/.test(normalized) ? Math.round(Number(normalized) * 100) : NaN;
};

export default function CashRefundForm({ tenant, originalCash, originalOther, orderId, sessionId, onDone }: {
  tenant: string; originalCash: number; originalOther: number; orderId: string; sessionId: string; onDone: () => void;
}) {
  const [cash, setCash] = useState("");
  const [other, setOther] = useState("");
  const [reason, setReason] = useState("");
  const [requestId, setRequestId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const cashCents = cents(cash);
  const otherCents = cents(other);
  const valid = cashCents <= originalCash && otherCents <= originalOther && cashCents + otherCents > 0 && reason.trim();
  return (
    <details className="group/refund mt-2 rounded-2xl border border-[var(--p-accent)] open:pb-3 open:[&>form]:px-3 open:[&>p]:px-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-2xl px-3 text-sm font-semibold text-[var(--p-accent)] [&::-webkit-details-marker]:hidden">
        <NoraChevron className="-rotate-90 group-open/refund:rotate-0" />
        Registrar devolución
      </summary>
      <p className="mb-2 text-xs text-[var(--p-muted)]">Entrega el efectivo en mano o confirma la devolución en el datáfono o Bizum antes de registrarla.</p>
      <form className="space-y-2" onSubmit={async (event) => {
        event.preventDefault();
        if (!valid || busy) return;
        if (!await ask("¿Confirmas que has devuelto este importe al cliente?", { confirm: "Registrar devolución" })) return;
        setBusy(true);
        setMessage("");
        const id = requestId ?? crypto.randomUUID();
        setRequestId(id);
        try {
          const response = await fetch(`/api/admin/${tenant}/caja/devoluciones`, { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cashCents, otherCents, reason, orderId, sessionId, requestId: id }) });
          const json = await response.json();
          if (!response.ok) throw new Error(json.error ?? "La devolución no se ha registrado");
          setCash(""); setOther(""); setReason(""); setRequestId(undefined);
          setMessage(json.invoiceNumber ? `Rectificativa ${json.invoiceNumber} emitida` : "Devolución registrada");
          onDone();
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "La devolución no se ha registrado");
        } finally {
          setBusy(false);
        }
      }}>
        <div className="grid gap-2 sm:grid-cols-2">
          {originalCash > 0 && <label className="min-w-0 text-xs">Efectivo (€)<input className={field} inputMode="decimal" value={cash} onChange={(event) => { setCash(event.target.value); setRequestId(undefined); }} /></label>}
          {originalOther > 0 && <label className="min-w-0 text-xs">Datáfono o Bizum (€)<input className={field} inputMode="decimal" value={other} onChange={(event) => { setOther(event.target.value); setRequestId(undefined); }} /></label>}
        </div>
        <label className="block text-xs">Motivo<input required className={field} maxLength={160} value={reason} onChange={(event) => { setReason(event.target.value); setRequestId(undefined); }} /></label>
        <div className="flex flex-wrap gap-2">
          {!requestId && <button type="button" className="min-h-11 rounded-full bg-black/[0.05] px-4 text-sm" onClick={() => { setCash((originalCash / 100).toFixed(2)); setOther((originalOther / 100).toFixed(2)); }}>Importe completo</button>}
          <button disabled={!valid || busy} className="min-h-11 rounded-full bg-[var(--p-brand)] px-4 text-sm font-semibold text-[var(--p-on-brand)] disabled:opacity-50">{busy ? "Registrando…" : "Registrar devolución"}</button>
        </div>
        {message && <p aria-live="polite" className="text-sm">{message}</p>}
      </form>
    </details>
  );
}
