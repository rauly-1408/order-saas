import Link from "next/link";
import { formatGestionPrice, gestionTrialPrice } from "@/app/lib/gestionTrial";
import { getSession, requireManagerPage } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";
import CostesClient from "./CostesClient";

export default async function CostesPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  await requireManagerPage(tenant);

  const t = await prisma.tenant.findUnique({ where: { slug: tenant }, select: { id: true, addons: true, _count: { select: { stores: { where: { active: true } } } } } });
  if (!t?.addons.includes("COSTS")) {
    const session = await getSession();
    const price = session?.role === "TENANT_ADMIN" && session.tenantId === t?.id && !session.terminalId
      ? gestionTrialPrice(tenant, t._count.stores)
      : null;
    return <CostesUpsell tenant={tenant} price={price} />;
  }
  return <CostesClient tenant={tenant} />;
}

// Pantalla para restaurantes que no tienen el módulo contratado.
function CostesUpsell({ tenant, price }: { tenant: string; price: number | null }) {
  const items = [
    ["Escandallos", "Coste exacto de cada plato, incluido el pan, la guarnición y cada extra."],
    ["Margen real", "Lo que ganas en cada pedido, descontando ingredientes y comisiones."],
    ["Tu objetivo", "Recargo, food cost o margen, como lo calcules tú: qué platos llegan y cuáles no."],
    ["Alérgenos", "Los 14 alérgenos obligatorios, ligados a tus ingredientes."],
  ];
  return (
    <div className="mx-auto max-w-2xl text-[var(--p-ink)]">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Costes y margen</h1>
      <p className="mt-1 text-sm text-[var(--p-muted)]">Módulo opcional · no está activado en tu restaurante</p>
      <div className="mt-6 rounded-2xl bg-[var(--p-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-6">
        <p className="text-lg font-semibold">Sabe cuánto ganas en cada plato y en cada pedido.</p>
        <ul className="mt-4 space-y-3">
          {items.map(([title, text]) => (
            <li key={title} className="flex gap-3">
              <span className="mt-0.5 text-[var(--p-brand)]">✓</span>
              <span>
                <span className="font-semibold">{title}.</span> <span className="text-[var(--p-muted)]">{text}</span>
              </span>
            </li>
          ))}
        </ul>
        {price !== null ? (
          <div className="mt-6">
            <p className="mb-3 text-sm">+{formatGestionPrice(price)} al mes · precio de prueba</p>
            <Link href={`/admin/${tenant}/cuenta/plan`} className="inline-block rounded-full bg-[var(--p-brand)] px-5 py-3 font-semibold text-white">
              Activar Gestión
            </Link>
          </div>
        ) : <p className="mt-6 rounded-lg bg-[var(--p-bg)] px-4 py-3 text-sm text-[var(--p-muted)]">
          Para activarlo, contacta con tu gestor de cuenta.
        </p>}
      </div>
    </div>
  );
}
