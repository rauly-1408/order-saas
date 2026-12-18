"use client";
import NoraCheckmark from "@/app/components/NoraCheckmark";

import { useRef, useState } from "react";

// El cobro ya está registrado: imprimir es una acción independiente.
export default function ReceiptChoice({ tenant, orderId, onContinue }: { tenant: string; orderId: string; onContinue: () => void }) {
  const [phase, setPhase] = useState<"ready" | "sending" | "sent" | "error">("ready");
  const [error, setError] = useState("");
  const busy = useRef(false);

  async function print() {
    if (busy.current || phase === "sent") return;
    busy.current = true;
    setPhase("sending");
    try {
      const response = await fetch(`/api/admin/${tenant}/print/${orderId}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "RECEIPT" }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "No se pudo enviar el ticket.");
      setPhase("sent");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar el ticket.");
      setPhase("error");
    } finally { busy.current = false; }
  }

  return <div className="mt-5 grid w-full gap-2 text-center">
    {phase === "sent" ? <p role="status" className="text-sm font-semibold text-emerald-700"><NoraCheckmark /> Ticket enviado a la impresora</p> : <>
      <p className="font-semibold">¿Deseas imprimir el ticket?</p>
      {phase === "error" && <p role="alert" className="text-sm text-[var(--p-accent)]">{error} Puedes continuar y reimprimir desde Pedidos.</p>}
      <button type="button" disabled={phase === "sending"} onClick={print} className="p-press w-full rounded-full bg-[var(--p-brand)] py-3.5 font-semibold text-white disabled:opacity-50">{phase === "sending" ? "Enviando…" : phase === "error" ? "Reintentar impresión" : "Imprimir ticket"}</button>
    </>}
    <button type="button" disabled={phase === "sending"} onClick={onContinue} className="p-press w-full rounded-full bg-black/[0.06] py-3.5 font-semibold disabled:opacity-50">{phase === "sent" ? "Continuar" : "No imprimir"}</button>
  </div>;
}
