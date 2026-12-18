import type { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { employeeOperation } from "@/app/lib/employeeAudit";
import { allInvoiceHistoryQuery, formatAllInvoiceHistory, type RawInvoiceHistoryRow } from "@/app/lib/allInvoiceHistory";
import { addDays, startOfDayIn, tenantTimeZone } from "@/app/lib/time";
import { prisma } from "@/app/lib/prisma";
import { denyUnlessArea, getSessionFromRequest } from "@/app/lib/auth";
import { emailConfigured, sendEmail } from "@/app/lib/email";
import { invoiceEmail, loadInvoiceDoc } from "@/app/lib/invoiceDoc";
import { VerifactuError, issueFullInvoice, readRecipient, readVerifactu } from "@/app/lib/verifactu";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Facturas completas a nombre del cliente. Cualquier usuario del restaurante (la
// pide el cliente en el mostrador); con local asignado, solo los pedidos de su local.
//   GET ?buscar=T2026-000012 | 83   → el pedido de ese ticket o número
//   GET ?pedido=<id>                → ese pedido
//   GET                             → las últimas facturas hechas
//   POST { orderId, nif, name, address, email? } → la emite (y la envía si hay email)
// Ver docs/VERIFACTU.md

async function ctx(req: NextRequest) {
  const parts = new URL(req.url).pathname.split("/");
  const slug = parts[parts.indexOf("admin") + 1];
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, settings: true } });
  if (!tenant) return { error: NextResponse.json({ error: "Tenant no encontrado" }, { status: 404 }) };
  const session = await getSessionFromRequest(req);
  if (!session) return { error: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
  if (session.role !== "SUPERADMIN" && session.tenantId !== tenant.id) return { error: NextResponse.json({ error: "Prohibido" }, { status: 403 }) };
  const noArea = denyUnlessArea(session, "facturas");
  if (noArea) return { error: noArea };
  return { tenant, session, storeId: session.storeId ?? null };
}

const orderView = {
  id: true,
  orderNumber: true,
  createdAt: true,
  customerName: true,
  totalCents: true,
  paymentStatus: true,
  status: true,
  storeId: true,
  items: { select: { quantity: true, productName: true }, orderBy: { createdAt: "asc" as const } },
  invoices: { select: { id: true, invoiceType: true, numSerie: true, recipientName: true } },
};

export async function GET(req: NextRequest) {
  try {
    const c = await ctx(req);
    if (c.error) return c.error;
    const url = new URL(req.url);
    const store = c.storeId ? { storeId: c.storeId } : {};
    const cfg = readVerifactu(c.tenant.settings);
    const base = { enabled: cfg.enabled, email: emailConfigured() };

    const q = (url.searchParams.get("buscar") ?? "").trim().toUpperCase().replace(/^#/, "");
    const id = url.searchParams.get("pedido");
    if (q || id) {
      let order = null;
      if (id) order = await prisma.order.findFirst({ where: { id, tenantId: c.tenant.id, ...store }, select: orderView });
      else if (/^[A-Z]{1,4}\d{4}-\d{1,6}$/.test(q)) {
        const [series, n] = q.split("-");
        const inv = await prisma.invoice.findFirst({ where: { tenantId: c.tenant.id, numSerie: `${series}-${n.padStart(6, "0")}` }, select: { orderId: true } });
        if (inv) order = await prisma.order.findFirst({ where: { id: inv.orderId, tenantId: c.tenant.id, ...store }, select: orderView });
      } else if (/^\d{1,9}$/.test(q)) {
        order = await prisma.order.findFirst({ where: { tenantId: c.tenant.id, orderNumber: Number(q), ...store }, orderBy: { createdAt: "desc" }, select: orderView });
      }
      if (!order) return NextResponse.json({ ...base, order: null, error: "No encontramos ese ticket. Prueba con el número del ticket (T2026-000012) o del pedido (83)." });
      await employeeOperation(c.session, c.tenant.id, order.storeId, "INVOICE_LOOKUP", order.id);
      return NextResponse.json({ ...base, order });
    }

    const page = Math.max(1, Math.min(100000, Math.floor(Number(url.searchParams.get("page")) || 1)));
    const requestedSize = Number(url.searchParams.get("pageSize"));
    const pageSize = [10, 20, 30, 40, 50].includes(requestedSize) ? requestedSize : 100;
    const where: Prisma.InvoiceWhereInput = { tenantId: c.tenant.id, ...store };
    const type = url.searchParams.get("type");
    if (type === "F1") where.invoiceType = { in: ["F1", "F3"] };
    if (type === "R") where.invoiceType = { in: ["R1", "R5"] };
    const date = url.searchParams.get("date");
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) where.issueDate = date.split("-").reverse().join("-");
    const search = (url.searchParams.get("search") ?? "").trim().slice(0, 100);
    if (type === "all") {
      const timeZone = tenantTimeZone(c.tenant.settings);
      const rows = await prisma.$queryRaw<RawInvoiceHistoryRow[]>(allInvoiceHistoryQuery({
        tenantId: c.tenant.id, storeId: c.storeId, timeZone, date, search, page, pageSize,
      }));
      const { total, recent } = formatAllInvoiceHistory(rows, timeZone);
      await employeeOperation(c.session, c.tenant.id, c.storeId, "INVOICE_LIST");
      return NextResponse.json({ ...base, total, recent, hasMore: page * pageSize < total });
    }
    if (type === "F2") {
      const tz = tenantTimeZone(c.tenant.settings);
      const range = date && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? { gte: startOfDayIn(tz, date), lt: startOfDayIn(tz, addDays(date, 1)) }
        : undefined;
      const match: Prisma.OrderWhereInput[] = [
        { customerName: { contains: search, mode: "insensitive" } },
        { invoices: { some: { tenantId: c.tenant.id, invoiceType: "F2", numSerie: { contains: search, mode: "insensitive" } } } },
      ];
      if (/^#?\d{1,9}$/.test(search)) match.push({ orderNumber: Number(search.replace(/^#/, "")) });
      const amount = search.replace(/\s|€/g, "").replace(",", ".");
      if (/^\d{1,7}(\.\d{1,2})?$/.test(amount)) match.push({ totalCents: Math.round(Number(amount) * 100) });
      const saleWhere: Prisma.OrderWhereInput = {
        tenantId: c.tenant.id,
        ...store,
        AND: [
          { OR: [
            { paidAt: range ?? { not: null } },
            { paidAt: null, paymentStatus: "PAID", ...(range ? { createdAt: range } : {}) },
          ] },
          ...(search ? [{ OR: match }] : []),
        ],
      };
      const [total, recent] = await prisma.$transaction([
        prisma.order.count({ where: saleWhere }),
        prisma.order.findMany({
          where: saleWhere,
          orderBy: [{ paidAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: { id: true, orderNumber: true, paidAt: true, createdAt: true, totalCents: true },
        }),
      ], { isolationLevel: "RepeatableRead" });
      const dateLabel = new Intl.DateTimeFormat("es-ES", { timeZone: tz, day: "2-digit", month: "2-digit", year: "numeric" });
      await employeeOperation(c.session, c.tenant.id, c.storeId, "INVOICE_LIST");
      return NextResponse.json({ ...base, total, recent: recent.map(sale => ({
        id: sale.id, orderId: sale.id, invoiceType: "F2", saleTicket: true,
        numSerie: sale.orderNumber == null ? "Ticket de venta" : `#${sale.orderNumber}`,
        issueDate: dateLabel.format(sale.paidAt ?? sale.createdAt),
        totalCents: sale.totalCents, aeatStatus: null, recipientName: null, recipientNif: null,
        order: { orderNumber: sale.orderNumber },
      })), hasMore: page * pageSize < total });
    }
    if (search) {
      where.OR = [
        { numSerie: { contains: search, mode: "insensitive" } },
        { recipientName: { contains: search, mode: "insensitive" } },
        { recipientNif: { contains: search, mode: "insensitive" } },
        { order: { customerName: { contains: search, mode: "insensitive" } } },
      ];
      if (/^\d{1,9}$/.test(search)) where.OR.push({ order: { orderNumber: Number(search) } });
      const amount = search.replace(/\s|€/g, "").replace(",", ".");
      if (/^-?\d{1,7}(\.\d{1,2})?$/.test(amount)) where.OR.push({ totalCents: Math.round(Number(amount) * 100) });
    }
    const [total, recent] = await prisma.$transaction([
      prisma.invoice.count({ where }),
      prisma.invoice.findMany({
        where,
        orderBy: { chainIndex: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { id: true, orderId: true, invoiceType: true, aeatStatus: true, numSerie: true, issueDate: true, totalCents: true, recipientName: true, recipientNif: true, order: { select: { orderNumber: true } } },
      }),
    ], { isolationLevel: "RepeatableRead" });
    await employeeOperation(c.session, c.tenant.id, c.storeId, "INVOICE_LIST");
    return NextResponse.json({ ...base, total, recent, hasMore: page * pageSize < total });
  } catch (err) {
    console.error("[GET /api/admin/facturas]", err);
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const c = await ctx(req);
    if (c.error) return c.error;
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const orderId = typeof b.orderId === "string" ? b.orderId : "";
    const order = await prisma.order.findFirst({ where: { id: orderId, tenantId: c.tenant.id }, select: { id: true, storeId: true } });
    if (!order) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
    if (c.storeId && c.storeId !== order.storeId) return NextResponse.json({ error: "Este pedido es de otro local" }, { status: 403 });
    const recipient = readRecipient(b);
    if (typeof recipient === "string") return NextResponse.json({ error: recipient }, { status: 400 });
    const email = typeof b.email === "string" ? b.email.trim() : "";
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return NextResponse.json({ error: "El email no es válido" }, { status: 400 });

    const invoice = await issueFullInvoice(order.id, recipient);
    await employeeOperation(c.session, c.tenant.id, order.storeId, "INVOICE_ISSUE", invoice.id);
    let sent = false;
    if (email && emailConfigured()) {
      try {
        const doc = await loadInvoiceDoc(c.tenant.id, invoice.id);
        if (doc) sent = await sendEmail({ to: email, ...invoiceEmail(doc) });
      } catch (err) {
        console.error("[POST /api/admin/facturas] No se pudo enviar la factura emitida", invoice.id, err instanceof Error ? err.name : "Error");
      }
    }
    return NextResponse.json({ id: invoice.id, numSerie: invoice.numSerie, sent });
  } catch (err) {
    if (err instanceof VerifactuError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("[POST /api/admin/facturas]", err);
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}
