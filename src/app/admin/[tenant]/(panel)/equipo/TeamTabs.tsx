import Link from "next/link";
import { ArrowDownRight, ArrowLeft, CalendarDays, ClipboardCheck, Clock3, ShieldCheck, Sun, UsersRound } from "lucide-react";
import Usuarios from "../configuracion/usuarios/Usuarios";
import AttendanceHistory from "./AttendanceHistory";

const modules = [
  { id: "empleados", label: "Gestionar personal", description: "Altas, fichas e invitaciones de empleados.", icon: UsersRound, tint: "bg-[#d6f1e2] text-[#114132]", available: true },
  { id: "horario", label: "Control horario", description: "Fichajes, correcciones e informes.", icon: Clock3, tint: "bg-[#dce9ff] text-[#244884]", available: true },
  { id: "permisos", label: "Permisos", description: "Accesos y funciones de cada puesto.", icon: ShieldCheck, tint: "bg-[#eae2fb] text-[#553789]", available: true },
  { id: "ausencias", label: "Vacaciones y ausencias", icon: Sun, tint: "bg-[#faeac9] text-[#765117]", available: false },
  { id: "turnos", label: "Planificar turnos", icon: CalendarDays, tint: "bg-[#dce9ff] text-[#244884]", available: false },
  { id: "tareas", label: "Planificar tareas", icon: ClipboardCheck, tint: "bg-[#f8e0db] text-[#833b2d]", available: false },
] as const;

export default function TeamTabs({ tenant, section }: { tenant: string; section?: string }) {
  const base = `/admin/${tenant}/equipo`;
  const selected = modules.find(module => module.available && module.id === section);
  if (selected) return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Link href={base} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--p-brand)]"><ArrowLeft size={17} aria-hidden /> Volver a Equipo</Link>
      {selected.id === "horario" && <Link href={`/admin/${tenant}/cuenta`} className="inline-flex min-h-11 items-center rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] px-4 text-sm font-medium">Ir a mi jornada</Link>}
    </div>
    {selected.id === "horario" ? <AttendanceHistory tenant={tenant} /> : <Usuarios tenant={tenant} overview={selected.id === "empleados"} />}
  </div>;

  return <div className="space-y-7">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {modules.filter(module => module.available).map(module => {
        const { id, label, icon: Icon, tint } = module;
        const featured = id === "empleados";
        return <Link key={id} href={`${base}?seccion=${id}`}
          className={`group relative isolate flex min-h-40 flex-col justify-between gap-5 overflow-hidden rounded-[1.4rem] border p-5 transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 ${featured ? "border-[#164238] bg-[#123a30] text-white sm:col-span-2" : "border-[var(--p-line)] bg-[var(--p-surface)] text-[var(--p-ink)]"}`}>
          {featured && <span aria-hidden className="pointer-events-none absolute -right-10 -top-32 -z-10 size-80 rounded-full border border-white/15 bg-white/[0.03] shadow-[0_0_0_22px_rgba(255,255,255,.035),0_0_0_44px_rgba(255,255,255,.025)]" />}
          <span className="flex items-start justify-between gap-4">
            <span className={`grid size-12 place-items-center rounded-2xl ${tint}`}><Icon size={23} strokeWidth={1.8} aria-hidden /></span>
            <ArrowDownRight size={20} className="opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:translate-y-0.5" aria-hidden />
          </span>
          <span>
            <span className={`block font-semibold tracking-tight ${featured ? "text-2xl sm:text-3xl" : "text-lg"}`}>{label}</span>
            <span className={`mt-1 block text-sm ${featured ? "text-emerald-50/85" : "text-[var(--p-muted)]"}`}>{module.description}</span>
          </span>
        </Link>;
      })}
    </div>
    <section aria-labelledby="team-planning" className="space-y-3">
      <h2 id="team-planning" className="text-lg font-semibold">Planificación</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {modules.filter(module => !module.available).map(({ id, label, icon: Icon, tint }) => <div key={id} className="flex items-center gap-3 rounded-2xl border border-dashed border-[var(--p-line)] bg-[var(--p-surface)] p-4">
          <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${tint}`}><Icon size={20} aria-hidden /></span>
          <div><p className="text-sm font-semibold">{label}</p><p className="mt-0.5 text-xs text-[var(--p-muted)]">Pendiente de implementar</p></div>
        </div>)}
      </div>
    </section>
  </div>;
}
