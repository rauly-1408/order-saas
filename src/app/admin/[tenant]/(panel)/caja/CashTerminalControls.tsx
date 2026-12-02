"use client";
import NoraSelect from "@/app/components/NoraSelect";

import { useState } from "react";
import { ask } from "@/app/lib/dialog";
import { notifyTerminalIdentity, terminalRequest } from "../../CashTerminalClient";
import { forgetOfflinePages } from "../PanelOffline";
import { pendingList } from "../outbox";

export default function CashTerminalControls({ tenant, operator, stores, registered }: {
  tenant: string;
  operator?: string;
  stores: { id: string; name: string }[];
  registered: boolean;
}) {
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function act(action: "setup" | "lock" | "remove") {
    if (action === "setup") {
      if (pendingList().some((operation) => !operation.error)) {
        setError("Espera a que se envíen las operaciones pendientes antes de habilitar el terminal.");
        return;
      }
      if (!(await ask("¿Habilitar esta caja como terminal compartido? Tu sesión se cerrará en este dispositivo y los empleados entrarán con su PIN."))) return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await terminalRequest(tenant, { action, storeId });
      if (!response.ok && !(action === "lock" && response.status === 401)) throw new Error((await response.json()).error);
      forgetOfflinePages();
      notifyTerminalIdentity(tenant);
      window.location.replace(`/admin/${tenant}/${action === "remove" ? "caja" : "login"}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cambiar el estado del terminal.");
      setBusy(false);
    }
  }

  if (!operator && !stores.length) return null;
  return (
    <div className="mb-4 text-sm text-[var(--p-ink)]">
      {operator ? (
        <div className="flex flex-wrap items-center gap-3">
          <p><span className="text-[var(--p-muted)]">Atendiendo:</span> <strong>{operator}</strong></p>
          <button type="button" disabled={busy} onClick={() => void act("lock")} className="p-press min-h-11 rounded-full border border-[var(--p-line)] px-4 font-semibold">Cambiar empleado</button>
        </div>
      ) : (
        <details>
          <summary className="cursor-pointer font-semibold">Terminal compartido</summary>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {registered ? (
              <button type="button" disabled={busy} onClick={() => void act("remove")} className="p-press min-h-11 rounded-full border border-[var(--p-line)] px-4 font-semibold">Deshabilitar en este dispositivo</button>
            ) : (
              <>
                {stores.length > 1 && <NoraSelect aria-label="Local del terminal" className="min-h-11 rounded-xl border border-[var(--p-line)] px-3" value={storeId} onChange={(event) => setStoreId(event.target.value)}>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</NoraSelect>}
                <button type="button" disabled={busy || !storeId} onClick={() => void act("setup")} className="p-press min-h-11 rounded-full border border-[var(--p-line)] px-4 font-semibold">Habilitar en este dispositivo</button>
              </>
            )}
          </div>
        </details>
      )}
      {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
    </div>
  );
}
