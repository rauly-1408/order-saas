import { Prisma } from "@prisma/client";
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
  const storeIds = stores.filter(s => s._count.drinkSuggestions > 0).map(s => s.id);
  const metrics = storeIds.length ? await prisma.$queryRaw<{
    storeId: string; channel: string; productId: string | null; product: string | null;
    shown: number; added: number; paid: number; cents: number;
  }[]>(Prisma.sql`
    SELECT s."storeId", s.channel, s."productId", MAX(p.name) AS product,
      COUNT(DISTINCT COALESCE(s."cartId", s.id))::int AS shown,
      (COUNT(DISTINCT COALESCE(s."cartId", s.id)) FILTER (WHERE s."addedAt" IS NOT NULL))::int AS added,
      (COUNT(DISTINCT COALESCE(s."cartId", s.id)) FILTER (WHERE o.id IS NOT NULL))::int AS paid,
      COALESCE(SUM(s."attributedCents") FILTER (WHERE o.id IS NOT NULL), 0)::int AS cents
    FROM "DrinkSuggestion" s
    LEFT JOIN "Order" o ON o.id = s."orderId" AND o."paymentStatus" = 'PAID' AND o.status <> 'CANCELLED'
    LEFT JOIN "Store" st ON st.id = s."storeId"
    LEFT JOIN "Product" p ON p.id = s."productId" AND p."tenantId" = st."tenantId"
    WHERE s."storeId" IN (${Prisma.join(storeIds)})
    GROUP BY GROUPING SETS ((s."storeId", s.channel), (s."storeId", s.channel, s."productId"))
    ORDER BY s."storeId", s.channel, GROUPING(s."productId"), shown DESC, s."productId"
  `) : [];
  const sauceStoreIds = stores.map(store => store.id);
  const sauces = t && sauceStoreIds.length ? await prisma.$queryRaw<{ storeId: string; name: string; units: number }[]>(Prisma.sql`
    SELECT o."storeId", trim(option->>'option') AS name, SUM(l.quantity)::int AS units
    FROM "Order" o
    JOIN "OrderLine" l ON l."orderId" = o.id
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(l.modifiers) = 'array' THEN l.modifiers ELSE '[]'::jsonb END
    ) AS modifiers(option)
    WHERE o."tenantId" = ${t.id} AND o."storeId" IN (${Prisma.join(sauceStoreIds)})
      AND o."paymentStatus" = 'PAID' AND o.status <> 'CANCELLED'
      AND COALESCE(o."paidAt", o."createdAt") >= CURRENT_TIMESTAMP - INTERVAL '90 days'
      AND option->>'groupCode' = 'SAUCES' AND NULLIF(trim(option->>'option'), '') IS NOT NULL
    GROUP BY o."storeId", trim(option->>'option')
    ORDER BY o."storeId", units DESC, name ASC
  `) : [];
  const percent = new Intl.NumberFormat("es-ES", { style: "percent", maximumFractionDigits: 1 });
  const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
  return <>
    <InformesClient tenant={tenant} today={today} />
    <section className="mt-6 rounded-2xl bg-[var(--p-surface)] p-5">
      <h2 className="text-xl font-semibold">Sugerencias en el carrito</h2>
      <p className="mt-1 text-sm text-[var(--p-muted)]">Acumulado por local y canal. Las ventas atribuidas corresponden a una unidad por sugerencia en pedidos pagados y descuentan su parte de las promociones y cupones.</p>
      {!metrics.length ? <p className="mt-3 text-sm">Todavía no hay sugerencias registradas.</p> : (
        <ul className="mt-4 grid gap-3">
          {metrics.filter(s => !s.productId).map(s => <li key={`${s.storeId}:${s.channel}`} className="rounded-2xl border border-[var(--p-line)] bg-[var(--workspace-wash,var(--p-bg))] p-3 sm:p-4">
            <p className="font-semibold">{stores.find(store => store.id === s.storeId)?.name} · {s.channel === "TAKEAWAY" ? "Recogida" : "Domicilio"}</p>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm tabular-nums sm:grid-cols-4 [&_dt]:text-xs [&_dt]:text-[var(--p-muted)] [&_dd]:font-semibold">
              <div><dt>Mostradas</dt><dd>{s.shown}</dd></div>
              <div><dt>Aceptación</dt><dd>{percent.format(s.added / s.shown)} · {s.added}</dd></div>
              <div><dt>Conversión a pago</dt><dd>{percent.format(s.paid / s.shown)} · {s.paid}</dd></div>
              <div><dt>Ventas atribuidas</dt><dd>{euros.format(s.cents / 100)}</dd></div>
            </dl>
            <details className="group/products report-disclosure mt-4 text-sm">
              <summary className="cursor-pointer">
                <span className="group-open/products:hidden">Ver resultados por producto</span>
                <span className="hidden group-open/products:inline">Ocultar resultados por producto</span>
              </summary>
              <ul className="report-content mt-2 space-y-2">
                {metrics.filter(p => p.storeId === s.storeId && p.channel === s.channel && p.productId).map(p => (
                  <li key={p.productId} className="flex flex-wrap justify-between gap-2 rounded-lg border border-[var(--p-line)] bg-[var(--p-surface)] p-3">
                    <span className="font-medium">{p.product ?? "Producto fuera de carta"}</span>
                    <span>{p.shown} vistas · {percent.format(p.added / p.shown)} aceptación · {percent.format(p.paid / p.shown)} pagadas · {euros.format(p.cents / 100)}</span>
                  </li>
                ))}
              </ul>
            </details>
          </li>)}
        </ul>
      )}
    </section>
    <section className="mt-6 rounded-2xl bg-[var(--p-surface)] p-5">
      <h2 className="text-xl font-semibold">Salsas más pedidas</h2>
      <p className="mt-1 text-sm text-[var(--p-muted)]">Unidades añadidas como extra en pedidos pagados de los últimos 90 días.</p>
      {!sauces.length && <p className="mt-3 text-sm">Todavía no hay salsas registradas en este periodo.</p>}
      <div className="mt-3 divide-y divide-[var(--p-line)]">
        {stores.map(store => {
          const ranked = sauces.filter(sauce => sauce.storeId === store.id).slice(0, 5);
          return ranked.length > 0 && <div key={store.id} className="py-3">
            <h3 className="text-sm font-semibold">{store.name}</h3>
            <ol className="mt-2 space-y-2 text-sm">
              {ranked.map(sauce => <li key={sauce.name} className="flex items-start justify-between gap-3">
                <span>{sauce.name}</span><span className="shrink-0 tabular-nums">{sauce.units} ud.</span>
              </li>)}
            </ol>
          </div>;
        })}
      </div>
    </section>
  </>;
}
