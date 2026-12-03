import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { prisma } from "@/app/lib/prisma";
import { getSession } from "@/app/lib/auth";
import { accessOf } from "@/app/lib/roles";
import { emailConfigured, euros } from "@/app/lib/email";
import { loadInvoiceDoc } from "@/app/lib/invoiceDoc";
import InvoiceActions from "./InvoiceActions";

// Factura completa a nombre del cliente, en A4 para imprimir o guardar en PDF.
// Fuera del panel (sin menú) para que salga limpia; exige sesión del restaurante.
// Ver docs/VERIFACTU.md

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Facturas y tickets", robots: { index: false, follow: false } };

export default async function FacturaPage({ params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant, id } = await params;
  const session = await getSession();
  if (!session) redirect(`/admin/${tenant}/login`);
  const t = await prisma.tenant.findUnique({ where: { slug: tenant }, select: { id: true } });
  if (!t || (session.role !== "SUPERADMIN" && session.tenantId !== t.id)) redirect(`/admin/${tenant}/login`);
  if (!accessOf(session).facturas) redirect(`/admin/${tenant}/${accessOf(session).home}`);
  const record = await prisma.invoice.findFirst({ where: { id, tenantId: t.id, ...(session.storeId ? { storeId: session.storeId } : {}) }, select: { id: true, invoiceType: true, numSerie: true, issueDate: true, issuerName: true, issuerNif: true, recipientName: true, recipientNif: true, baseCents: true, taxCents: true, totalCents: true, taxRate: true, qrUrl: true, environment: true, mode: true, rectifiedInvoiceId: true, orderId: true } });
  if (!record) notFound();
  if (["F2", "R1", "R5"].includes(record.invoiceType)) {
    const ticket = record.invoiceType === "F2";
    const order = ticket ? await prisma.order.findFirst({
      where: { id: record.orderId, tenantId: t.id, ...(session.storeId ? { storeId: session.storeId } : {}) },
      select: { orderNumber: true, items: { orderBy: { createdAt: "asc" }, select: { id: true, productName: true, quantity: true, totalCents: true } } },
    }) : null;
    const original = record.rectifiedInvoiceId ? await prisma.invoice.findFirst({ where: { id: record.rectifiedInvoiceId, tenantId: t.id }, select: { numSerie: true } }) : null;
    const qr = tenant === "estafeten" && record.environment === "PRUEBAS" ? null : await QRCode.toString(record.qrUrl, { type: "svg", errorCorrectionLevel: "M", margin: 0, width: 110 });
    return <main className="min-h-screen bg-neutral-100 px-4 py-6 text-neutral-900 print:bg-white print:p-0">
      <InvoiceActions tenant={tenant} id={record.id} canEmail={false} historyType={ticket ? "F2" : "R"} />
      <article className={`mx-auto rounded-2xl bg-white p-6 shadow-sm print:shadow-none ${ticket ? "max-w-sm" : "max-w-[210mm]"}`}>
        <h1 className="text-2xl font-bold">{ticket ? "Ticket" : record.invoiceType === "R5" ? "Ticket rectificativo" : "Factura rectificativa"}</h1>
        <p className="text-sm">{record.numSerie} · {record.issueDate}</p>
        <p className="mt-4 font-semibold">{record.issuerName}</p><p>NIF {record.issuerNif}</p>
        {record.recipientName && <p className="mt-4">{record.recipientName} · {record.recipientNif}</p>}
        {original && <p className="mt-4">Rectifica: {original.numSerie}</p>}
        {ticket && order && (
          <section aria-label="Detalle del pedido" className="mt-4 border-t border-dashed pt-3 text-sm">
            <h2 className="font-semibold">{order.orderNumber == null ? "Detalle del pedido" : `Pedido nº ${order.orderNumber}`}</h2>
            <ul className="mt-2 space-y-2">
              {order.items.map((item) => (
                <li key={item.id} className="flex justify-between gap-3">
                  <span className="min-w-0 break-words">{item.quantity} × {item.productName}</span>
                  <span className="shrink-0 tabular-nums">{euros(item.totalCents)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <dl className="mt-4 space-y-2"><div className="flex justify-between"><dt>Base imponible</dt><dd>{euros(record.baseCents)}</dd></div><div className="flex justify-between"><dt>IVA {record.taxRate} %</dt><dd>{euros(record.taxCents)}</dd></div><div className="flex justify-between border-t pt-2 font-bold"><dt>Total</dt><dd>{euros(record.totalCents)}</dd></div></dl>
        <p className="mt-4 text-xs text-neutral-600">Consulta de registro fiscal · No sustituye al documento original</p>
        {qr ? <div className="mt-6 flex items-center gap-3"><div aria-hidden dangerouslySetInnerHTML={{ __html: qr }} /><p className="text-xs">{record.mode === "VERIFACTU" ? "VERI*FACTU · QR de cotejo de la AEAT" : "QR de cotejo de la AEAT"}</p></div> : <p className="mt-4 text-xs text-neutral-600">Registro de pruebas · No válido como factura fiscal</p>}
      </article>
    </main>;
  }
  const doc = await loadInvoiceDoc(t.id, id);
  if (!doc) notFound();
  const qr = await QRCode.toString(doc.qrUrl, { type: "svg", errorCorrectionLevel: "M", margin: 0, width: 110 });
  const th = "py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-neutral-500";
  const td = "border-t border-neutral-200 py-2";

  return (
    <main className="min-h-screen bg-neutral-100 px-4 py-6 text-neutral-900 print:bg-white print:p-0">
      <InvoiceActions tenant={tenant} id={doc.id} canEmail={emailConfigured()} historyType="F1" />
      <article className="mx-auto max-w-[210mm] rounded-2xl bg-white p-6 shadow-sm sm:p-10 print:max-w-none print:rounded-none print:p-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <p className="text-2xl font-bold">Factura</p>
            <p className="mt-1 text-sm">
              Nº <span className="font-semibold">{doc.numSerie}</span>
            </p>
            <p className="text-sm">Fecha de expedición: {doc.issueDate}</p>
            {doc.operationDate !== doc.issueDate && <p className="text-sm">Fecha de la operación: {doc.operationDate}</p>}
            {doc.substitutes && <p className="mt-1 text-xs text-neutral-600">Sustituye a la factura simplificada {doc.substitutes}</p>}
          </div>
          <div className="text-sm sm:text-right">
            <p className="font-semibold">{doc.issuer.name}</p>
            <p>NIF {doc.issuer.nif}</p>
            {doc.issuer.address && <p className="max-w-[260px] sm:ml-auto">{doc.issuer.address}</p>}
          </div>
        </header>

        <section className="mt-8 rounded-xl bg-neutral-50 p-4 text-sm print:border print:border-neutral-300 print:bg-white">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Cliente</p>
          <p className="mt-1 font-semibold">{doc.recipient.name}</p>
          <p>NIF {doc.recipient.nif}</p>
          <p>{doc.recipient.address}</p>
        </section>

        <div className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[280px] text-sm">
            <thead>
              <tr>
                <th className={th}>Concepto</th>
                <th className={`${th} text-right`}>Uds.</th>
                <th className={`${th} text-right`}>Importe</th>
              </tr>
            </thead>
            <tbody>
              {doc.lines.map((l, i) => (
                <tr key={i}>
                  <td className={td}>{l.name}</td>
                  <td className={`${td} text-right tabular-nums`}>{l.quantity}</td>
                  <td className={`${td} text-right tabular-nums`}>{euros(l.totalCents)}</td>
                </tr>
              ))}
              {doc.feesCents > 0 && (
                <tr>
                  <td className={td}>Envío y otros cargos</td>
                  <td className={td} />
                  <td className={`${td} text-right tabular-nums`}>{euros(doc.feesCents)}</td>
                </tr>
              )}
              {doc.discountCents > 0 && (
                <tr>
                  <td className={td}>Descuentos</td>
                  <td className={td} />
                  <td className={`${td} text-right tabular-nums`}>−{euros(doc.discountCents)}</td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="mt-1 text-[11px] text-neutral-500">Importes con IVA incluido.</p>
        </div>

        <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
          <div className="flex items-center gap-3 text-[11px] text-neutral-600">
            <div aria-hidden className="h-[110px] w-[110px] shrink-0" dangerouslySetInnerHTML={{ __html: qr }} />
            <p className="max-w-[220px]">{doc.verifactu ? "VERI*FACTU · Factura verificable en la sede electrónica de la AEAT" : "QR de cotejo de la AEAT"}</p>
          </div>
          <dl className="ml-auto w-full max-w-[260px] text-sm">
            <div className="flex justify-between py-1">
              <dt>Base imponible</dt>
              <dd className="tabular-nums">{euros(doc.baseCents)}</dd>
            </div>
            <div className="flex justify-between py-1">
              <dt>IVA {doc.taxRate} %</dt>
              <dd className="tabular-nums">{euros(doc.taxCents)}</dd>
            </div>
            <div className="mt-1 flex justify-between border-t border-neutral-300 pt-2 text-base font-bold">
              <dt>Total</dt>
              <dd className="tabular-nums">{euros(doc.totalCents)}</dd>
            </div>
          </dl>
        </div>
        {doc.orderNumber != null && <p className="mt-8 text-[11px] text-neutral-500">Pedido nº {doc.orderNumber}</p>}
      </article>
    </main>
  );
}
