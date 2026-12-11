import { requireManagerPage } from "@/app/lib/auth";
import TeamTabs from "./TeamTabs";

export default async function Page({ params, searchParams }: { params: Promise<{ tenant: string }>; searchParams: Promise<{ seccion?: string | string[] }> }) {
  const { tenant } = await params;
  await requireManagerPage(tenant);
  const { seccion } = await searchParams;
  return (
    <div className="space-y-6 text-[var(--p-ink)]">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Equipo</h1>
        <p className="mt-1 text-sm text-[var(--p-muted)]">Gestiona los empleados, sus puestos, accesos y permisos desde un único lugar.</p>
      </header>
      <TeamTabs tenant={tenant} section={typeof seccion === "string" ? seccion : undefined} />
    </div>
  );
}
