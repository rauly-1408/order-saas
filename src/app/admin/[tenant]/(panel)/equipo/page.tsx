import { requireManagerPage } from "@/app/lib/auth";
import AttendanceCard from "./AttendanceCard";
import Usuarios from "../configuracion/usuarios/Usuarios";

export default async function Page({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  await requireManagerPage(tenant);
  return (
    <div className="space-y-6 text-[var(--p-ink)]">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Equipo</h1>
        <p className="mt-1 text-sm text-[var(--p-muted)]">Gestiona los empleados, sus puestos, accesos y permisos desde un único lugar.</p>
      </header>
      <AttendanceCard tenant={tenant} />
      <Usuarios tenant={tenant} />
    </div>
  );
}
