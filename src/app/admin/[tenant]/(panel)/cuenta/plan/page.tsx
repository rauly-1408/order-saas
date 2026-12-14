import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/app/lib/auth";
import { formatGestionPrice, gestionTrialPrice } from "@/app/lib/gestionTrial";
import { prisma } from "@/app/lib/prisma";

async function loadPlan(slug: string) {
  const session = await getSession();
  if (!session) redirect(`/admin/${slug}/login`);

  const tenant = await prisma.tenant.findUnique({
    where: { slug },
    select: { id: true, addons: true, stores: { where: { active: true }, select: { name: true }, take: 2 } },
  });
  if (!tenant || session.role !== "TENANT_ADMIN" || session.tenantId !== tenant.id || session.terminalId) notFound();

  const price = gestionTrialPrice(slug, tenant.stores.length);
  if (price === null) notFound();
  return { tenant, price };
}

export default async function PlanPage({ params, searchParams }: {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<{ precio?: string }>;
}) {
  const { tenant: slug } = await params;
  const { tenant, price } = await loadPlan(slug);
  const { precio } = await searchParams;
  const active = tenant.addons.includes("COSTS");
  const path = `/admin/${slug}/cuenta/plan`;

  async function activate(form: FormData) {
    "use server";
    const current = await loadPlan(slug);
    if (form.get("price") !== String(current.price)) redirect(`${path}?precio=cambio`);

    await prisma.tenant.updateMany({
      where: { id: current.tenant.id, slug, NOT: { addons: { has: "COSTS" } } },
      data: { addons: { push: "COSTS" } },
    });
    redirect(path);
  }

  return (
    <main className="mx-auto max-w-xl">
      <h1 className="text-3xl font-semibold tracking-tight">Plan y facturación</h1>
      <p className="mt-1 text-sm text-[var(--p-muted)]">{tenant.stores[0].name} · TPV · Entorno de prueba</p>
      <section className="mt-6 rounded-2xl bg-[var(--p-surface)] p-6">
        <h2 className="text-xl font-semibold">Gestión</h2>
        <p className="mt-2">Escandallos, ingredientes y rentabilidad por plato.</p>
        <p className="mt-4 font-semibold">+{formatGestionPrice(price)} al mes · {active ? "Activo" : "Disponible"}</p>
        <p className="mt-2 text-sm text-[var(--p-muted)]">La activación de prueba no genera ningún cargo.</p>
        {precio === "cambio" && !active && <p role="alert" className="mt-3">El precio de prueba cambió. Revisa el importe y confirma de nuevo.</p>}
        {active ? (
          <Link className="mt-5 inline-block font-semibold underline" href={`/admin/${slug}/costes`}>Abrir Costes y margen</Link>
        ) : (
          <form action={activate} className="mt-5">
            <input type="hidden" name="price" value={price} />
            <button type="submit" className="rounded-full bg-[var(--p-brand)] px-5 py-3 font-semibold text-white">
              Confirmar activación de prueba
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
