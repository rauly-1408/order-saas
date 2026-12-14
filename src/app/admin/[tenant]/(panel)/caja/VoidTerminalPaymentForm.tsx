"use client";

import { useState } from "react";

export default function VoidTerminalPaymentForm({ tenant, orderId, sessionId, total, onDone }: {
  tenant: string; orderId: string; sessionId: string; total: string; onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <details className="mt-2 rounded-2xl border border-[var(--p-line)] px-3">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Anular cobro registrado por error</summary>
      <form className="space-y-3 pb-3" onSubmit={async (event) => {
        event.preventDefault();
        if (busy || !confirmed || reason.trim().length < 5) return;
        setBusy(true);
        setError("");
        try {
          const response = await fetch(`/api/admin/${tenant}/caja/ticket/${orderId}`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId, reason, confirmedNoCharge: confirmed }),
          });
          if (!response.ok) {
            const result = await response.json().catch(() => null);
            throw new Error(result?.error ?? "No se pudo anular el cobro registrado");
          }
          onDone();
        } catch (e) {
          setError(e instanceof Error ? e.message : "No se pudo anular el cobro registrado");
        } finally {
          setBusy(false);
        }
      }}>
        <p className="text-sm text-[var(--p-muted)]">
          Quita {total} de las ventas y conserva el ticket en el historial. No devuelve dinero ni modifica el stock.
        </p>
        <label className="block text-sm">
          Motivo
          <input required minLength={5} maxLength={160} value={reason} onChange={(event) => setReason(event.target.value)} disabled={busy}
            className="mt-1 block min-h-11 w-full rounded-xl border border-[var(--p-line)] px-3" />
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" required checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />
          He comprobado que no se cobró en el datáfono.
        </label>
        {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
        <button type="submit" disabled={busy || !confirmed || reason.trim().length < 5}
          className="min-h-11 rounded-xl bg-red-700 px-4 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? "Anulando…" : "Confirmar anulación sin devolución"}
        </button>
      </form>
    </details>
  );
}
