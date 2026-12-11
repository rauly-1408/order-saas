"use client";
import { useState } from "react";
import Usuarios from "../configuracion/usuarios/Usuarios";
import Link from "next/link";
import AttendanceHistory from "./AttendanceHistory";

const tabs = ["Empleados", "Control horario", "Permisos"] as const;
export default function TeamTabs({ tenant }: { tenant: string }) {
  const [active, setActive] = useState<(typeof tabs)[number]>("Empleados");
  return <>
    <nav aria-label="Secciones de Equipo" className="flex flex-wrap gap-2">
      {tabs.map(tab => <button key={tab} type="button" aria-pressed={tab === active} onClick={() => setActive(tab)}
        className={`min-h-11 rounded-full px-4 text-sm font-semibold ${tab === active ? "bg-[var(--p-brand)] text-[var(--p-on-brand)]" : "border border-[var(--p-line)]"}`}>{tab}</button>)}
    </nav>
    {active === "Control horario" ? <><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">Jornadas del equipo</h2><Link href={`/admin/${tenant}/cuenta`} className="inline-flex min-h-11 items-center rounded-full border border-[var(--p-line)] px-4 text-sm font-medium">Ir a mi jornada</Link></div><AttendanceHistory tenant={tenant} /></> :
      <Usuarios key={active} tenant={tenant} overview={active === "Empleados"} />}
  </>;
}
