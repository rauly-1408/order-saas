"use client";
import { useState } from "react";
import Usuarios from "../configuracion/usuarios/Usuarios";
import AttendanceCard from "./AttendanceCard";
import AttendanceHistory from "./AttendanceHistory";

const tabs = ["Empleados", "Control horario", "Permisos"] as const;
export default function TeamTabs({ tenant }: { tenant: string }) {
  const [active, setActive] = useState<(typeof tabs)[number]>("Empleados");
  return <>
    <nav aria-label="Secciones de Equipo" className="flex flex-wrap gap-2">
      {tabs.map(tab => <button key={tab} type="button" aria-pressed={tab === active} onClick={() => setActive(tab)}
        className={`min-h-11 rounded-full px-4 text-sm font-semibold ${tab === active ? "bg-[var(--p-brand)] text-[var(--p-on-brand)]" : "border border-[var(--p-line)]"}`}>{tab}</button>)}
    </nav>
    {active === "Control horario" ? <><AttendanceCard tenant={tenant} /><AttendanceHistory tenant={tenant} /></> :
      <Usuarios key={active} tenant={tenant} overview={active === "Empleados"} />}
  </>;
}
