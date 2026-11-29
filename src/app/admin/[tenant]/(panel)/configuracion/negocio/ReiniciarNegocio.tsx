"use client";

import { useState } from "react";
import { ask } from "@/app/lib/dialog";

export default function ReiniciarNegocio({ tenant }: { tenant: string }) {
  const [resetting, setResetting] = useState(false);
  const [resetComplete, setResetComplete] = useState(false);
  const [resetError, setResetError] = useState("");
  const [includeCustomers, setIncludeCustomers] = useState(false);

  async function resetBusiness() {
    const customerWarning = includeCustomers ? " También se borrarán las fichas de clientes y su historial de envíos de campañas." : "";
    if (resetting || !(await ask(`¿Borrar definitivamente la caja, los pedidos y sus facturas de prueba pendientes de este restaurante? Las estadísticas de ventas volverán a cero.${customerWarning}`, {
      confirm: "Borrar y empezar de cero",
    }))) return;
    setResetting(true);
    setResetError("");
    try {
      const res = await fetch(`/api/admin/${tenant}/reiniciar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: tenant, includeCustomers }),
      });
      if (res.ok) {
        setResetComplete(true);
        return;
      }
      const data = await res.json().catch(() => null);
      setResetError(data?.error ?? "No se ha podido reiniciar el restaurante.");
    } catch {
      setResetError("Se perdió la conexión. Revisa el panel para comprobar si terminó el reinicio.");
    } finally {
      setResetting(false);
    }
  }

  return (
    <details className="mt-6 rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] px-4">
      <summary className="cursor-pointer py-3 font-semibold">Reiniciar caja, pedidos y estadísticas</summary>
      <div className="space-y-3 pb-4 text-sm">
        <p className="text-[var(--p-muted)]">Se borrarán los pedidos, sus facturas de prueba pendientes y el historial de caja de todos los locales de este restaurante.</p>
        {resetComplete ? (
          <p role="status">
            Reinicio completado. <a className="font-semibold underline" href={`/admin/${tenant}/caja`}>Ver Caja</a>
            {includeCustomers && <> · <a className="font-semibold underline" href={`/admin/${tenant}/clientes`}>Ver Clientes</a></>}
          </p>
        ) : (
          <>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={includeCustomers} onChange={(event) => setIncludeCustomers(event.target.checked)} disabled={resetting} />
              Borrar también las fichas de clientes
            </label>
            <button type="button" onClick={() => void resetBusiness()} disabled={resetting} className="min-h-11 rounded-xl bg-red-700 px-3 py-2 font-semibold text-white disabled:opacity-60">
              {resetting ? "Reiniciando…" : "Borrar y empezar de cero"}
            </button>
          </>
        )}
        {resetError && <p role="alert" className="text-red-700">{resetError}</p>}
      </div>
    </details>
  );
}
