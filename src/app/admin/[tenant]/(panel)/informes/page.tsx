import { getSession, requireAreaPage } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";
import { localParts, tenantTimeZone } from "@/app/lib/time";
import InformesClient from "./InformesClient";

export default async function InformesPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  await requireAreaPage(tenant, "reports");
  const session = await getSession();
  if (!session?.seesTakings) {
    return (
      <div className="mx-auto max-w-md rounded-2xl bg-[var(--p-surface)] p-6 text-center shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <h1 className="text-xl font-semibold">Informes</h1>
        <p className="mt-2 text-sm text-[var(--p-muted)]">Las ventas solo las ve quien tiene el permiso «Ve lo recaudado». Pídeselo al administrador principal (Configuración → Usuarios y permisos).</p>
      </div>
    );
  }
  const t = await prisma.tenant.findUnique({ where: { slug: tenant }, select: { id: true, settings: true } });
  // "Hoy" en la hora del restaurante, para que los atajos de periodo cuadren.
  const today = localParts(new Date(), tenantTimeZone(t?.settings)).ymd;
  const stores = t ? await prisma.store.findMany({
    where: { tenantId: t.id, ...(session.storeId && { id: session.storeId }) },
    orderBy: { name: "asc" },
    select: { name: true, id: true, _count: { select: { drinkSuggestions: true } } },
  }) : [];
  const metrics = await Promise.all(stores.filter(s => s._count.drinkSuggestions > 0).flatMap(s =>
    (["TAKEAWAY", "DELIVERY"] as const).map(async (channel) => {
      const where = { storeId: s.id, channel };
      const [shown, added, paid] = await Promise.all([
        prisma.drinkSuggestion.count({ where }),
        prisma.drinkSuggestion.count({ where: { ...where, addedAt: { not: null } } }),
        prisma.drinkSuggestion.aggregate({
          where: { ...where, order: { paymentStatus: "PAID", status: { not: "CANCELLED" } } },
          _count: true, _sum: { attributedCents: true },
        }),
      ]);
      return { id: `${s.id}-${channel}`, name: s.name, channel, shown, added, paid: paid._count, cents: paid._sum.attributedCents ?? 0 };
    })
  ));
  const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
  return <>
    <InformesClient tenant={tenant} today={today} />
    <section className="mt-6 rounded-2xl bg-[var(--p-surface)] p-5">
      <h2 className="text-xl font-semibold">Sugerencias en el carrito</h2>
      <p className="mt-1 text-sm text-[var(--p-muted)]">Acumulado por local y canal. Las ventas atribuidas corresponden a una unidad por sugerencia en pedidos pagados y descuentan su parte de las promociones y cupones.</p>
      {!metrics.length ? <p className="mt-3 text-sm">Todavía no hay sugerencias registradas.</p> : (
        <ul className="mt-3 divide-y divide-[var(--p-line)]">
          {metrics.map(s => <li key={s.id} className="py-3">
            <p className="font-semibold">{s.name} · {s.channel === "TAKEAWAY" ? "Recogida" : "Domicilio"}</p>
            <dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4 text-sm tabular-nums">
              <div><dt>Mostradas</dt><dd>{s.shown}</dd></div>
              <div><dt>Añadidas</dt><dd>{s.added}</dd></div>
              <div><dt>Pagadas</dt><dd>{s.paid}</dd></div>
              <div><dt>Ventas atribuidas</dt><dd>{euros.format(s.cents / 100)}</dd></div>
            </dl>
          </li>)}
        </ul>
      )}
    </section>
  </>;
}
