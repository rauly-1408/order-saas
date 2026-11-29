import { requireManagerPage } from "@/app/lib/auth";
import Usuarios from "../configuracion/usuarios/Usuarios";

export default async function Page({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  await requireManagerPage(tenant);
  return (
    <div className="space-y-6 text-[var(--p-ink)]">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Equipo</h1>
        <p className="mt-1 text-sm text-[var(--p-muted)]">Consulta los miembros de tu equipo y su estado.</p>
      </header>
      <Usuarios tenant={tenant} overview />
      <a href={`/admin/${tenant}/configuracion/usuarios`} className="inline-flex min-h-12 items-center rounded-full bg-[var(--p-brand)] px-5 text-sm font-semibold text-[var(--p-on-brand)]">Gestionar usuarios y permisos</a>
    </div>
  );
}
