"use client";
import NoraSelect from "@/app/components/NoraSelect";

import PinFields from "../PinFields";
import { useEffect, useState } from "react";
import { notifyTerminalIdentity, terminalRequest } from "../CashTerminalClient";

type Employee = { id: string; name: string };

export default function CashTerminalLogin({ tenant, tenantName }: { tenant: string; tenantName: string }) {
  const [employees, setEmployees] = useState<Employee[] | null>(null);
  const [employeeId, setEmployeeId] = useState("");
  const [pin, setPin] = useState("");
  const [legacyPin, setLegacyPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/admin/${tenant}/caja/terminal`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setEmployees(data.employees);
        if (data.employees.length === 1) setEmployeeId(data.employees[0].id);
      })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message || "No se pudo cargar el equipo."); });
    return () => controller.abort();
  }, [tenant]);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--p-bg)] px-4 py-8 text-[var(--p-ink)]">
      <form className="w-full max-w-sm space-y-4 rounded-3xl bg-[var(--p-surface)] p-6 shadow-sm" onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError("");
        try {
          const response = await terminalRequest(tenant, { action: "unlock", employeeId, pin });
          if (!response.ok) throw new Error((await response.json()).error);
          notifyTerminalIdentity(tenant);
          const { home } = await response.json();
          window.location.replace(`/admin/${tenant}/${home}`);
        } catch (err) {
          setPin("");
          setError(err instanceof Error ? err.message : "No se pudo iniciar sesión.");
          setBusy(false);
        }
      }}>
        <div>
          <h1 className="text-2xl font-semibold">Terminal bloqueado</h1>
          <p className="text-sm text-[var(--p-muted)]">{tenantName}</p>
        </div>
        {employees?.length ? (
          <>
            <label className="block text-sm font-semibold">Empleado
              <NoraSelect className="mt-1 block min-h-12 w-full rounded-xl border border-[var(--p-line)] px-3" required value={employeeId} onChange={(event) => { setEmployeeId(event.target.value); setPin(""); }}>
                <option value="">Elige tu nombre</option>
                {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
              </NoraSelect>
            </label>
            {legacyPin ? (
              <label className="block text-sm font-semibold">PIN anterior de seis cifras
                <input className="mt-1 block min-h-12 w-full rounded-xl border border-[var(--p-line)] px-3" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(event) => setPin(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))} disabled={busy} />
              </label>
            ) : <div className="space-y-2"><p className="text-sm font-semibold">PIN de cuatro cifras</p><PinFields value={pin} onChange={setPin} disabled={busy} /></div>}
            <button type="button" className="text-sm underline" disabled={busy} onClick={() => { setPin(""); setLegacyPin(!legacyPin); }}>{legacyPin ? "Usar PIN de cuatro cifras" : "Introducir PIN anterior de seis cifras"}</button>
            <button type="submit" className="p-press min-h-12 w-full rounded-xl bg-[var(--p-brand)] font-semibold text-[var(--p-on-brand)] disabled:opacity-50" disabled={busy || !employeeId || pin.length !== (legacyPin ? 6 : 4)}>
              {busy ? "Desbloqueando…" : "Desbloquear Caja"}
            </button>
          </>
        ) : employees && <p className="text-sm">El gerente debe asignar un PIN a los empleados con acceso a Caja.</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <a className="block text-center text-sm font-medium underline" href="?acceso=cuenta">Entrar con correo y contraseña</a>
      </form>
    </main>
  );
}
