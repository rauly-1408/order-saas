import NoraCheckmark from "@/app/components/NoraCheckmark";
import { readBusiness } from "@/app/lib/business";
import { modifierLabels } from "@/app/lib/menuOptions";
import QRCode from "qrcode";
import { prisma } from "@/app/lib/prisma";
import { discountLines } from "@/app/lib/promotions";
import { getTenantTheme, themeToCssVars, SYSTEM_DEFAULT_THEME } from "@/app/lib/tenantConfig";
import { parseOnline } from "@/app/lib/brand";
import OrderTracker from "./OrderTracker";
import { customerCourier } from "@/app/lib/couriers";
import { ui } from "@/app/lib/i18n";
import { storeLang } from "@/app/lib/storeLang";
import { redirect } from "next/navigation";
import ClearCart from "./ClearCart";
import { includedTax, readTax } from "@/app/lib/storePolicies";

const euros = (cents: number) =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(cents / 100);

export default async function ConfirmacionPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenant: string; orderId: string }>;
  searchParams: Promise<{ pagado?: string }>;
}) {
  const { tenant, orderId } = await params;
  const { pagado } = await searchParams;

  const tenantData = await prisma.tenant.findUnique({
    where: { slug: tenant },
    select: { id: true, name: true, branding: true, settings: true },
  });

  const lang = await storeLang(tenantData?.settings);
  const T = ui(lang);
  const theme = getTenantTheme((tenantData?.branding as Record<string, unknown>) ?? {});
  const cssVars = themeToCssVars(theme ?? SYSTEM_DEFAULT_THEME);

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true, invoices: true, store: true, coupon: { select: { code: true } }, promotion: { select: { name: true } }, review: { select: { rating: true, comment: true } }, courier: true },
  });

  // El pedido tiene que ser de este restaurante.
  if (!order || order.tenantId !== tenantData?.id) {
    return (
      <div style={{ minHeight: "100vh", backgroundColor: cssVars["--bg-base"], display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "20px", padding: "24px", color: cssVars["--text-primary"] }}>
        <div style={{ fontSize: "48px" }}>?</div>
        <div style={{ fontSize: "18px", fontWeight: 700 }}>{T.orderNotFound}</div>
        <a href={"/pedir/" + tenant} style={{ padding: "13px 28px", borderRadius: "999px", backgroundColor: cssVars["--brand-accent"], color: cssVars["--on-accent"], fontWeight: 700, fontSize: "15px", textDecoration: "none" }}>
          {T.backToMenu}
        </a>
      </div>
    );
  }

  // Pago online todavía sin confirmar: a la página que lo comprueba.
  if (order.status === "AWAITING_PAYMENT") redirect(`/pedir/${tenant}/pago/${orderId}/vuelta`);
  const paidOnline = order.paymentStatus === "PAID" && order.paymentMethod !== "IN_STORE";
  const tax = readTax(tenantData?.settings);

  const isDelivery = order.channel === "DELIVERY";
  // VeriFactu: si el pedido ya está facturado, su factura simplificada con el QR de la AEAT.
  const invoice = order.invoices.find((i) => i.invoiceType === "F2") ?? null;
  const rectification = order.invoices.find((i) => i.invoiceType === "R5" || i.invoiceType === "R1") ?? null;
  const invoiceQr = invoice && !(tenant === "estafeten" && invoice.environment === "PRUEBAS") ? await QRCode.toString(invoice.qrUrl, { type: "svg", errorCorrectionLevel: "M", margin: 1, width: 132 }) : null;
  // Recogida: dirección del local (o la del negocio) y enlace para llegar.
  const biz = readBusiness(tenantData?.settings);
  const pickupAddress = order.store.address || [biz.street, [biz.postalCode, biz.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null;
  const mapsHref = biz.mapsLink || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${tenantData?.name ?? ""} ${pickupAddress ?? ""}`)}`;
  // Importes tal como se guardaron en el pedido (incluyen suplementos y cupón).
  const subtotalCents = order.subtotalCents;
  const deliveryFee = order.feesCents;
  const total = order.totalCents;
  const tenantDisplayName = tenantData?.name ?? order.store?.name ?? tenant;
  const logo = (tenantData?.branding as Record<string, unknown> | null)?.logoUrl;
  const logoUrl = typeof logo === "string" && logo ? logo : null;

  return (
    <div style={{ minHeight: "100vh", backgroundColor: cssVars["--bg-base"], color: cssVars["--text-primary"], fontFamily: cssVars["--font-body"], ...(cssVars as React.CSSProperties) }}>

      {/* Logo del restaurante en el centro (o su nombre si no tiene); lleva a la carta. */}
      <header style={{ backgroundColor: cssVars["--surface-0"], borderBottom: "1px solid " + cssVars["--border"], height: "64px", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 20px" }}>
        <a href={`/pedir/${tenant}`} aria-label={`${tenantDisplayName}: volver a la carta`} style={{ display: "flex", alignItems: "center", color: "inherit", textDecoration: "none" }}>
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo del restaurante, cualquier tamaño
            <img src={logoUrl} alt={tenantDisplayName} style={{ height: "40px", width: "auto", maxWidth: "180px", objectFit: "contain" }} />
          ) : (
            <span style={{ fontWeight: 600, fontSize: "16px" }}>{tenantDisplayName}</span>
          )}
        </a>
      </header>

      <main style={{ maxWidth: "560px", margin: "0 auto", padding: "32px 16px 60px" }}>

        <div style={{ textAlign: "center", marginBottom: "32px" }}>
          {/* Cancelado: una X en el color de aviso, no la marca de «hecho» */}
          <div className="p-rise" style={{ width: "72px", height: "72px", margin: "0 auto 18px", borderRadius: "999px", backgroundColor: order.status === "CANCELLED" ? cssVars["--brand-secondary"] : cssVars["--brand-accent"], color: order.status === "CANCELLED" ? "var(--on-secondary)" : cssVars["--on-accent"], display: "flex", alignItems: "center", justifyContent: "center" }}>
            {order.status === "CANCELLED" ? (
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M7 7l10 10M17 7L7 17" />
              </svg>
            ) : <NoraCheckmark size={34} />}
          </div>
          <h1 className="p-rise" style={{ ["--i" as string]: 1, fontFamily: cssVars["--font-heading"], textTransform: cssVars["--heading-case"] as "none", fontSize: "40px", lineHeight: 1, fontWeight: cssVars["--heading-case"] === "uppercase" ? 400 : 700, marginBottom: "10px", color: cssVars["--brand-accent"] }}>{order.status === "CANCELLED" ? T.cancelled : T.orderReceived}</h1>
          <p style={{ color: cssVars["--text-secondary"], fontSize: "14px", margin: "0" }}>
            {T.reference}
            <span style={{ color: cssVars["--brand-accent"], fontWeight: 700 }}>
              {order.orderNumber != null
                ? "#" + order.orderNumber
                : "#" + orderId.slice(-6).toUpperCase()}
            </span>
          </p>
        </div>

        {pagado === "1" && paidOnline && <ClearCart />}

        {/* Seguimiento en vivo, aviso en el móvil y valoración al entregarlo */}
        <OrderTracker
          lang={lang}
          orderId={order.id}
          channel={order.channel}
          initialStatus={order.status}
          estimatedReadyAt={order.estimatedReadyAt?.toISOString() ?? null}
          initialCourier={customerCourier(order.courier)}
          initialReview={order.review}
          googleReviewUrl={parseOnline((tenantData?.branding as Record<string, unknown> | null)?.online).reviewsUrl}
          scheduledFor={order.scheduledFor?.toISOString() ?? null}
          cancelledBy={order.cancelledBy}
          paidOnline={paidOnline}
          restaurantPhone={biz.phone}
        />

        <div style={{ backgroundColor: cssVars["--surface-1"], boxShadow: "0 1px 2px rgba(0,0,0,0.05)", borderRadius: "18px", padding: "20px", marginBottom: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ fontSize: "13px", fontWeight: 500, color: cssVars["--text-secondary"], marginBottom: "4px" }}>
            {T.orderDetails}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "14px" }}>
            <span style={{ color: cssVars["--text-secondary"] }}>{T.nameLabel}</span>
            <span style={{ fontWeight: 600 }}>{order.customerName}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "14px" }}>
            <span style={{ color: cssVars["--text-secondary"] }}>{T.phoneLabel}</span>
            <span style={{ fontWeight: 600 }}>{order.customerPhone}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "14px" }}>
            <span style={{ color: cssVars["--text-secondary"] }}>{T.typeLabel}</span>
            <span style={{ fontWeight: 600 }}>{isDelivery ? T.deliveryOnly : lang === "en" ? "Pickup" : "Recogida"}</span>
          </div>
          {!isDelivery && pickupAddress && (
            <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", fontSize: "14px" }}>
              <span style={{ color: cssVars["--text-secondary"] }}>{T.pickupAtLabel}</span>
              <span style={{ fontWeight: 600, textAlign: "right", maxWidth: "65%" }}>
                {pickupAddress}
                <br />
                <a href={mapsHref} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", padding: "12px 0 8px", fontSize: "14px", fontWeight: 600, color: cssVars["--brand-accent"] }}>
                  {T.howToGet} →
                </a>
              </span>
            </div>
          )}
          {isDelivery && order.customerAddress && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "14px" }}>
              <span style={{ color: cssVars["--text-secondary"] }}>{T.addressLabel}</span>
              <span style={{ fontWeight: 600, textAlign: "right", maxWidth: "60%", overflowWrap: "anywhere" }}>{order.customerAddress}</span>
            </div>
          )}
          {order.notes && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "14px" }}>
              <span style={{ color: cssVars["--text-secondary"] }}>{T.notesLabel}</span>
              <span style={{ fontWeight: 600, textAlign: "right", maxWidth: "60%", overflowWrap: "anywhere" }}>{order.notes}</span>
            </div>
          )}
        </div>

        <div style={{ backgroundColor: cssVars["--surface-1"], boxShadow: "0 1px 2px rgba(0,0,0,0.05)", borderRadius: "18px", padding: "20px", marginBottom: "16px" }}>
          <div style={{ fontSize: "13px", fontWeight: 500, color: cssVars["--text-secondary"], marginBottom: "14px" }}>
            {T.products}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {order.items.map((item) => (
              <div key={item.id} style={{ display: "flex", justifyContent: "space-between", gap: "12px", fontSize: "14px" }}>
                <span>
                  <span style={{ fontWeight: 700, color: cssVars["--brand-accent"], marginRight: "8px" }}>{item.quantity}x</span>
                  {item.productName}
                  {modifierLabels(item.modifiers, lang).length > 0 && (
                    <span style={{ display: "block", marginTop: "2px", fontSize: "12px", color: cssVars["--text-secondary"] }}>{modifierLabels(item.modifiers, lang).join(" · ")}</span>
                  )}
                  {item.note && <span style={{ display: "block", marginTop: "2px", fontSize: "12px", color: cssVars["--text-secondary"] }}>{item.note}</span>}
                </span>
                <span style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{euros(item.totalCents)}</span>
              </div>
            ))}
          </div>
          <div style={{ borderTop: "1px solid " + cssVars["--border"], marginTop: "16px", paddingTop: "16px", display: "flex", flexDirection: "column", gap: "8px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: cssVars["--text-secondary"] }}>
              <span>{T.subtotal}</span>
              <span>{euros(subtotalCents)}</span>
            </div>
            {discountLines(order).map((d) => (
              <div key={d.label} style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", fontWeight: 600, color: cssVars["--brand-secondary"] }}>
                <span>{d.label}</span>
                <span>−{euros(d.cents)}</span>
              </div>
            ))}
            {isDelivery && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: cssVars["--text-secondary"] }}>
                <span>{T.shipping}</span>
                <span>{deliveryFee === 0 ? T.free : euros(deliveryFee)}</span>
              </div>
            )}
            {order.tipCents > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: cssVars["--text-secondary"] }}>
                <span>{T.tip}</span>
                <span>{euros(order.tipCents)}</span>
              </div>
            )}
            {order.giftCardCents > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: cssVars["--brand-secondary"], fontWeight: 600 }}>
                <span>🎁 {T.giftCard}</span>
                <span>−{euros(order.giftCardCents)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "16px", fontWeight: 700 }}>
              <span>{T.total}</span>
              <span style={{ color: cssVars["--brand-accent"] }}>{euros(total)}</span>
            </div>
            {/* IVA incluido (Configuración → Impuestos) */}
            {tax.showOnReceipt && order.totalCents + order.giftCardCents > 0 && (
              <div style={{ fontSize: "12px", color: cssVars["--text-secondary"], textAlign: "right" }}>
                {T.taxIncluded(tax.rate, euros(includedTax(order.totalCents + order.giftCardCents - order.tipCents, tax.rate)))}
              </div>
            )}
            {paidOnline && (
              <div style={{ fontSize: "13px", fontWeight: 600, color: cssVars["--text-secondary"], textAlign: "right" }}>
                <NoraCheckmark /> {order.paymentMethod === "BIZUM" ? T.paidByBizum : T.paidByCard}
              </div>
            )}
          </div>
        </div>

        {/* VeriFactu: la factura simplificada del pedido, con el QR de cotejo de la AEAT */}
        {invoice && invoiceQr && (
          <div style={{ backgroundColor: cssVars["--surface-1"], boxShadow: "0 1px 2px rgba(0,0,0,0.05)", borderRadius: "18px", padding: "20px", marginBottom: "16px", display: "flex", gap: "16px", alignItems: "center" }}>
            <div aria-hidden style={{ width: "132px", height: "132px", flexShrink: 0, background: "#fff", borderRadius: "8px", overflow: "hidden" }} dangerouslySetInnerHTML={{ __html: invoiceQr }} />
            <div style={{ minWidth: 0, fontSize: "13px", lineHeight: 1.5 }}>
              <div style={{ fontWeight: 700, fontSize: "14px" }}>{T.invoiceTitle}</div>
              <div style={{ color: cssVars["--text-secondary"] }}>
                Nº {invoice.numSerie} · {invoice.issueDate}
              </div>
              <div style={{ color: cssVars["--text-secondary"] }}>
                {invoice.issuerName} · NIF {invoice.issuerNif}
              </div>
              {rectification && (
                <div style={{ color: cssVars["--brand-secondary"], fontWeight: 600 }}>
                  {T.invoiceRectified(rectification.numSerie)}
                </div>
              )}
              {invoiceQr && invoice.mode === "VERIFACTU" && <div style={{ fontWeight: 700, marginTop: "4px" }}>VERI*FACTU</div>}
              {invoiceQr && <a href={invoice.qrUrl} target="_blank" rel="noopener noreferrer" style={{ color: cssVars["--brand-accent"], fontWeight: 600 }}>
                {T.invoiceCheck}
              </a>}
            </div>
          </div>
        )}

        <a
          href={"/pedir/" + tenant}
          style={{ display: "block", width: "100%", padding: "16px", borderRadius: "14px", backgroundColor: cssVars["--brand-accent"], color: cssVars["--on-accent"], fontWeight: 800, fontSize: "16px", textAlign: "center", textDecoration: "none", boxSizing: "border-box" }}
        >
          {T.orderAgain}
        </a>

      </main>
    </div>
  );
}
