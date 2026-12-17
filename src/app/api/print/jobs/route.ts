import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { readPrinting, releaseScheduledKitchen } from "@/app/lib/printing";
import { rateLimit } from "@/app/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/print/jobs → trabajos pendientes para el agente de impresión del
// local. Se identifica con el token de Configuración → Impresoras
// (Authorization: Bearer …). Ver docs/IMPRESION.md y tools/print-agent.

async function tenantByToken(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  // No descargar el JSON completo ni devolver el token en cada sondeo.
  const [tenant] = await prisma.$queryRaw<{ id: string; settings: unknown; pending: boolean }[]>`
    SELECT t.id, jsonb_build_object('printing', jsonb_build_object(
      'agentSeenAt', t.settings #> '{printing,agentSeenAt}',
      'printers', CASE WHEN ${req.method === "GET" && new URL(req.url).searchParams.has("store")}
        THEN t.settings #> '{printing,printers}' END
    )) AS settings,
    EXISTS (SELECT 1 FROM "PrintJob" j WHERE j."tenantId" = t.id AND j.status = 'PENDING') AS pending
    FROM "Tenant" t
    WHERE t.settings #> '{printing,agentToken}' = to_jsonb(${token}::text)
    LIMIT 1
  `;
  return tenant ?? null;
}

export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "print-agent", 120, 60); // el agente pregunta cada 2 s
  if (limited) return limited;
  try {
    const tenant = await tenantByToken(req);
    if (!tenant) return NextResponse.json({ error: "Token no válido" }, { status: 401 });

    // «Visto por última vez»: se guarda como mucho una vez por minuto.
    const cfg = readPrinting(tenant.settings);
    const released = await releaseScheduledKitchen(tenant.id); // comandas de programados que ya toca empezar
    const seen = cfg.agentSeenAt ? Date.parse(cfg.agentSeenAt) : 0;
    if (Date.now() - seen > 60_000) {
      // Solo esa clave: reescribir toda la configuración podría deshacer un
      // cambio que el gerente guarde a la vez (p. ej. un token nuevo).
      const iso = new Date().toISOString();
      await prisma.$executeRaw`UPDATE "Tenant" SET settings = jsonb_set(settings::jsonb, '{printing,agentSeenAt}', to_jsonb(${iso}::text)) WHERE id = ${tenant.id} AND settings::jsonb ? 'printing'`;
    }

    // La liberación de programados puede haber añadido trabajo tras el SELECT.
    if (!tenant.pending && !released) return NextResponse.json({ jobs: [] });

    // No imprimir lo que ya no sirve: pedidos cancelados o trabajos de hace más
    // de 2 horas (p. ej. si el agente estuvo apagado toda la noche).
    const stale = new Date(Date.now() - 2 * 3_600_000);
    await prisma.printJob.updateMany({ where: { tenantId: tenant.id, status: "PENDING", createdAt: { lt: stale } }, data: { status: "FAILED", error: "Caducado: llevaba más de 2 horas en cola" } });
    // Una sola operación en PostgreSQL, sin transferir IDs de pedidos a Vercel.
    await prisma.$executeRaw`
      UPDATE "PrintJob" AS j
      SET status = 'FAILED', error = 'Pedido cancelado'
      FROM "Order" AS o
      WHERE j."tenantId" = ${tenant.id}
        AND j.status = 'PENDING'
        AND o.id = j."orderId"
        AND o."tenantId" = j."tenantId"
        AND o.status = 'CANCELLED'
    `;

    // Con varios locales, cada agente pide solo los de las impresoras de su local (--store).
    const params = new URL(req.url).searchParams;
    const store = params.get("store");
    const supportsUsb = params.get("usb") === "1";
    const printerIds = store ? cfg.printers.filter((p) => !p.storeId || p.storeId === store).map((p) => p.id) : null;
    const jobs = await prisma.printJob.findMany({
      where: { tenantId: tenant.id, status: "PENDING", attempts: { lt: 5 }, ...(!supportsUsb && { port: { not: 0 } }), ...(printerIds && { printerId: { in: printerIds } }) },
      orderBy: { createdAt: "asc" },
      take: 20,
      select: { id: true, kind: true, host: true, port: true, data: true, attempts: true },
    });
    return NextResponse.json({
      jobs: jobs.map((j) => ({ id: j.id, kind: j.kind, host: j.host, port: j.port, attempts: j.attempts, data: Buffer.from(j.data).toString("base64") })),
    });
  } catch (err) {
    console.error("[GET /api/print/jobs]", err);
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}

// POST /api/print/jobs { id, ok, error? } → el agente confirma impreso o fallo.
export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, "print-agent-ack", 240, 60);
  if (limited) return limited;
  try {
    const tenant = await tenantByToken(req);
    if (!tenant) return NextResponse.json({ error: "Token no válido" }, { status: 401 });
    const b = (await req.json().catch(() => ({}))) as { id?: unknown; ok?: unknown; error?: unknown; attempt?: unknown };
    if (typeof b.id !== "string") return NextResponse.json({ error: "Falta id" }, { status: 400 });
    const job = await prisma.printJob.findFirst({ where: { id: b.id, tenantId: tenant.id }, select: { id: true, status: true, attempts: true } });
    if (!job) return NextResponse.json({ error: "Trabajo no encontrado" }, { status: 404 });
    if (job.status !== "PENDING" || (typeof b.attempt === "number" && b.attempt !== job.attempts)) {
      return NextResponse.json({ ok: true });
    }
    const ok = b.ok === true;
    const error = typeof b.error === "string" ? b.error.slice(0, 200) : null;
    const attempts = job.attempts + 1;
    await prisma.printJob.updateMany({
      where: { id: job.id, tenantId: tenant.id, status: "PENDING", attempts: job.attempts },
      data: ok ? { status: "PRINTED", printedAt: new Date(), attempts, error: null } : { status: attempts >= 5 ? "FAILED" : "PENDING", attempts, error },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[POST /api/print/jobs]", err);
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}
