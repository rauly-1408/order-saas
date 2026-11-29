import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { denyUnlessTenantAdmin } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  if (!tenant) return NextResponse.json({ error: "Restaurante no encontrado" }, { status: 404 });
  const denied = await denyUnlessTenantAdmin(req, tenant.id);
  if (denied) return denied;

  const contentType = req.headers.get("content-type")?.split(";")[0].trim();
  const body = contentType === "application/json" ? await req.json().catch(() => null) : null;
  if (body?.confirm !== slug) {
    return NextResponse.json({ error: "Confirma el restaurante que quieres reiniciar." }, { status: 400 });
  }

  const scope = { tenantId: tenant.id };
  const testInvoice = { environment: "PRUEBAS", aeatStatus: "PENDIENTE_ENVIO", aeatResponse: { equals: Prisma.DbNull } };
  try {
    const reset = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"verifactu:" + tenant.id}))`;
      if (await tx.invoice.findFirst({ where: { ...scope, NOT: testInvoice }, select: { id: true } })) return false;

      await tx.$executeRaw`SELECT set_config('norapp.reset_test_tenant', ${tenant.id}, true)`;
      await tx.invoice.deleteMany({ where: { ...scope, ...testInvoice } });
      await tx.printJob.deleteMany({
        where: { ...scope, OR: [{ orderId: { not: null } }, { kind: "CLOSING" }] },
      });
      await tx.orderLine.deleteMany({ where: { order: scope } });
      await tx.order.deleteMany({ where: scope });
      await tx.cashSession.deleteMany({ where: scope });
      if (body.includeCustomers === true) {
        await tx.campaignSend.deleteMany({ where: { customer: scope } });
        await tx.customer.deleteMany({ where: scope });
      } else {
        await tx.customer.updateMany({
          where: scope,
          data: { ordersCount: 0, totalSpentCents: 0, firstOrderAt: null, lastOrderAt: null, segment: "NEW" },
        });
      }
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 45_000 });

    if (!reset) {
      return NextResponse.json({ error: "Hay facturas de producción o con trámite de Hacienda registrado. Se ha conservado todo el historial." }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2034" || err.code === "P2003")) {
      return NextResponse.json({ error: "Los datos cambiaron durante el reinicio. Revisa el restaurante antes de volver a intentarlo." }, { status: 409 });
    }
    console.error("[reiniciar]", err);
    return NextResponse.json({ error: "No se ha podido reiniciar el restaurante." }, { status: 500 });
  }
}
