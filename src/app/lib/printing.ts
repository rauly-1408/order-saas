import { isPosDrink, readPosGrouping, type PosGrouping } from "./posCategoryGroups";
import { isBarPrinter, isDrinkCategory, receivesCategory } from "./printRouting";
import { isMarketplaceSource, MARKETPLACE_SOURCES } from "@/app/lib/marketplaceSources";
// Impresión de comandas y tickets: configuración en settings.printing, cola en
// PrintJob y un agente en el local que la vacía contra la impresora (puerto
// 9100). Ver docs/IMPRESION.md
import { randomBytes } from "crypto";
import QRCode from "qrcode";
import type { PrintKind, Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { Escpos, type Codepage } from "@/app/lib/escpos";
import { previewEscpos, type Preview } from "@/app/lib/escposPreview";
import { rasterPng, receiptLogo, receiptLogoUrl, type Raster } from "@/app/lib/printLogo";
import { receiptImage, type ReceiptModel } from "@/app/lib/receiptImage";
import { readTicket, type TicketSettings } from "@/app/lib/ticketSettings";
import { readBusiness } from "@/app/lib/business";
import { includedTax, readTax } from "@/app/lib/storePolicies";
import { modifierLabels } from "@/app/lib/menuOptions";
import { tenantTimeZone } from "@/app/lib/time";

export type PrinterRole = "kitchen" | "receipt";
export type Printer = {
  id: string;
  name: string;
  host: string; // IP privada o nombre de cola USB de Windows
  port: number; // 0 identifica una cola USB de Windows
  roles: PrinterRole[];
  width: 48 | 42 | 32; // caracteres por línea: 80 mm = 48, 58 mm = 32
  codepage: Codepage;
  drawer: boolean; // abre el cajón al cobrar en efectivo
  copies: number; // copias de la comanda (1–3)
  storeId: string | null; // local donde está (null = imprime los pedidos de todos)
  // Comandas: solo estas categorías de la carta (null = todo). «LIBRE» = productos libres.
  // Ej.: cocina con la comida y barra con «Bebidas». Ver docs/IMPRESION.md
  categories: string[] | null;
};

export const FREE_CATEGORY = "LIBRE";
export type PrintingSettings = {
  agentToken: string | null;
  agentSeenAt: string | null;
  autoKitchen: boolean; // comanda al entrar cualquier pedido
  autoReceipt: boolean; // ticket al cobrar en la Caja
  skipPreview: boolean; // «Imprimir sin vista previa»: Comanda/Ticket imprimen al primer toque
  printers: Printer[];
};

// Solo impresoras de la red del local: IPv4 privada y puertos de impresión en
// crudo (9100–9109). Así el agente no se puede usar para conectar con otra cosa.
export function isPrinterAddress(host: string, port: number): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m || m.slice(1).some((x) => Number(x) > 255)) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  const privateNet = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  return privateNet && Number.isInteger(port) && port >= 9100 && port <= 9109;
}

export function readPrinting(settings: unknown): PrintingSettings {
  const p = ((settings ?? {}) as Record<string, unknown>).printing as Record<string, unknown> | undefined;
  const list = Array.isArray(p?.printers) ? (p!.printers as unknown[]) : [];
  return {
    agentToken: typeof p?.agentToken === "string" ? p.agentToken : null,
    agentSeenAt: typeof p?.agentSeenAt === "string" ? p.agentSeenAt : null,
    autoKitchen: p?.autoKitchen !== false,
    autoReceipt: p?.autoReceipt === true,
    skipPreview: p?.skipPreview === true,
    printers: list.map(parsePrinter).filter((x): x is Printer => x !== null),
  };
}

export function parsePrinter(raw: unknown): Printer | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const host = typeof r.host === "string" ? r.host.trim() : "";
  const port = r.port === undefined || r.port === null || r.port === "" ? 9100 : Number(r.port);
  if (port === 0) {
    if (r.port !== 0 || !/^[a-z0-9][a-z0-9 _().-]{0,79}$/i.test(host)) return null;
  } else if (!isPrinterAddress(host, port)) {
    return null;
  }
  const roles = (Array.isArray(r.roles) ? r.roles : []).filter((x): x is PrinterRole => x === "kitchen" || x === "receipt");
  const width = r.width === 42 || r.width === 32 ? r.width : 48;
  const copies = Number.isInteger(r.copies) ? Math.min(Math.max(r.copies as number, 1), 3) : 1;
  return {
    id: typeof r.id === "string" && /^[a-z0-9_-]{1,40}$/i.test(r.id) ? r.id : randomBytes(4).toString("hex"),
    name: (typeof r.name === "string" && r.name.trim().slice(0, 40)) || host,
    host,
    port,
    roles,
    width,
    codepage: r.codepage === "ascii" ? "ascii" : "cp858",
    drawer: r.drawer === true,
    copies,
    storeId: typeof r.storeId === "string" && /^[a-z0-9]{10,40}$/i.test(r.storeId) ? r.storeId : null,
    categories: parseCategories(r.categories),
  };
}

function parseCategories(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const ids = [...new Set(raw.filter((x): x is string => typeof x === "string" && /^[a-z0-9_-]{1,100}$/i.test(x)))].slice(0, 100);
  return ids.length ? ids : null; // ninguna marcada = todo
}

// ─── Comandas por categoría ────────────────────────────────────────────────
type KitchenLine = { quantity: number; productName: string; productId: string; modifiers: unknown; note: string | null };
type Mod = { groupCode?: string; option?: string };
// covered: categorías que tiene alguna impresora de comandas (null si alguna lo imprime todo).
// Lo que no tiene impresora (una categoría nueva, un producto sin categoría) sale en todas: mejor repetido que perdido.
export type LineCategories = { byProduct: Map<string, string>; byName: Map<string, string>; covered?: Set<string> | null; drinks?: Set<string> };

export function coverage(printers: Printer[]): Set<string> | null {
  if (printers.some((p) => !p.categories && !isBarPrinter(p.name))) return null;
  return new Set(printers.flatMap((p) => p.categories ?? []));
}

// El producto de cada paso de un menú se guarda como «Nombre (detalles)». El
// nombre también puede llevar paréntesis («Pionono casero (1 ud.)»): se prueba
// el texto entero y sin el último paréntesis.
const comboCandidates = (option: string) => [option.trim(), option.replace(/\s*\([^()]*\)\s*$/, "").trim()];
const modsOf = (l: { modifiers: unknown }): Mod[] => (Array.isArray(l.modifiers) ? (l.modifiers as Mod[]) : []);

// Categoría de cada producto de las líneas (y de lo elegido dentro de los menús).
export async function lineCategories(tenantId: string, lines: { productId: string; modifiers: unknown }[], grouping?: PosGrouping): Promise<LineCategories> {
  const ids = [...new Set(lines.map((l) => l.productId).filter((id) => id !== FREE_CATEGORY))];
  const names = [...new Set(lines.flatMap((l) => modsOf(l).filter((m) => m.groupCode === "COMBO" && m.option).flatMap((m) => comboCandidates(m.option!))))];
  const [byId, byNameRows, categories] = await Promise.all([
    ids.length ? prisma.product.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, categoryId: true } }) : Promise.resolve([]),
    names.length ? prisma.product.findMany({ where: { tenantId, name: { in: names } }, select: { name: true, categoryId: true } }) : Promise.resolve([]),
    prisma.category.findMany({ where: { tenantId }, select: { id: true, name: true, slug: true } }),
  ]);
  return {
    byProduct: new Map(byId.map((p) => [p.id, p.categoryId])),
    byName: new Map(byNameRows.map((p) => [p.name, p.categoryId])),
    drinks: new Set(categories.filter((c) => grouping ? isPosDrink(c, grouping) : isDrinkCategory(c.name) || isDrinkCategory(c.slug)).map((c) => c.id)),
  };
}

// Lo que le toca a una impresora: las líneas de sus categorías. De un menú, los
// pasos de sus categorías (la bebida del menú va a la barra; el mollete, a cocina).
export function linesForPrinter<T extends KitchenLine>(lines: T[], p: Printer, cats: LineCategories): T[] {
  if (!cats.drinks && !p.categories) return lines;
  const mine = new Set(p.categories);
  const orphan = (c: string) => cats.covered != null && !cats.covered.has(c);
  const takes = (c: string) => cats.drinks
    ? receivesCategory(p, c, cats.drinks.has(c), orphan(c))
    : mine.has(c) || orphan(c);
  const out: T[] = [];
  for (const l of lines) {
    if (l.productId === FREE_CATEGORY) {
      if (takes(FREE_CATEGORY)) out.push(l);
      continue;
    }
    const cat = cats.byProduct.get(l.productId) ?? "";
    const steps = modsOf(l).filter((m) => m.groupCode === "COMBO" && m.option);
    if (!steps.length) {
      if (takes(cat)) out.push(l);
      continue;
    }
    // Menú: cada paso a la impresora de su categoría. Entero solo si la impresora
    // tiene la categoría del menú y ninguna de las de sus pasos.
    const stepCat = (option: string) => comboCandidates(option).map((n) => cats.byName.get(n)).find(Boolean) ?? "";
    const picked = steps.filter((m) => takes(stepCat(m.option!)));
    if (picked.length) out.push({ ...l, modifiers: picked });
    else if (mine.has(cat) || (orphan(cat) && steps.every((m) => orphan(stepCat(m.option!))))) {
      if (!cats.drinks) out.push(l);
      else if (!isBarPrinter(p.name) && !cats.drinks.has(cat)) {
        const modifiers = modsOf(l).filter((m) => !m.option || m.groupCode !== "COMBO" || !cats.drinks!.has(stepCat(m.option)));
        if (modifiers.some((m) => m.groupCode === "COMBO" && m.option)) out.push({ ...l, modifiers });
      }
    }
  }
  return out;
}

export const newAgentToken = () => randomBytes(24).toString("base64url");

const euros = (c: number) => (c / 100).toFixed(2).replace(".", ",") + " €";
const hhmm = (d: Date, tz: string) => new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: tz }).format(d);
const dmy = (d: Date, tz: string) => new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: tz }).format(d);

type OrderForPrint = Prisma.OrderGetPayload<{ include: { items: true; invoices: true; table: { select: { name: true } }; tenant: { select: { name: true; slug: true; settings: true } }; store: { select: { name: true; address: true; phone: true } } } }>;

const PAYMENT_LABEL: Record<string, string> = { CASH: "efectivo", CARD_TERMINAL: "datáfono", BIZUM: "Bizum", CARD: "tarjeta online", IN_STORE: "al recoger" };
const modeOf = (o: OrderForPrint) => (o.table ? `MESA ${o.table.name}` : o.channel === "DELIVERY" ? "A DOMICILIO" : o.dineIn ? "COMER AQUÍ" : "PARA LLEVAR");
const sourceOf = (o: OrderForPrint) => isMarketplaceSource(o.source) ? MARKETPLACE_SOURCES[o.source] : (o.source === "TABLE" ? "Sala" : o.source === "COUNTER" ? "Mostrador" : o.source === "PHONE" ? "Teléfono" : "Online");
const isTable = (o: OrderForPrint) => o.source === "TABLE";

// Comanda para cocina: grande y sin precios.
// Mesas: `round` imprime solo esa ronda; `voided` imprime una anulación.
export type KitchenOpts = { round?: number; voided?: KitchenLine[]; lines?: KitchenLine[] };
export function renderKitchen(o: OrderForPrint, p: PrintFormat, opts: KitchenOpts = {}): Uint8Array {
  const tz = tenantTimeZone(o.tenant.settings);
  const t = new Escpos({ width: p.width, codepage: p.codepage });
  if (o.table) {
    t.align("center").bold(true).size(2, 2).line(`MESA ${o.table.name}`).size(1, 1).bold(false);
    if (opts.voided) t.bold(true).size(1, 2).line("*** ANULADO ***").size(1, 1).bold(false);
    else if (opts.round) t.bold(true).size(1, 2).line(`Ronda ${opts.round}`).size(1, 1).bold(false);
    t.line(`${hhmm(new Date(), tz)} · Cuenta nº ${o.orderNumber ?? "?"}${o.guests ? ` · ${o.guests} pax` : ""}`);
    t.align("left").rule("=");
    const items = opts.voided ?? opts.lines ?? (opts.round ? o.items.filter((l) => l.round === opts.round) : o.items);
    for (const l of items) {
      t.bold(true).size(1, 2).wrap(`${l.quantity}x ${l.productName}`).size(1, 1).bold(false);
      for (const m of modifierLabels(l.modifiers)) t.wrap(m, { indent: 3 });
      if (l.note) t.bold(true).wrap(`>> ${l.note}`, { indent: 3 }).bold(false);
    }
    t.rule();
    if (opts.voided) t.align("center").bold(true).line("NO PREPARAR").bold(false);
    t.cut();
    return t.bytes();
  }
  t.align("center").bold(true).size(2, 2).line(`Nº ${o.orderNumber ?? "?"}`).size(1, 1).bold(false);
  t.line(`${hhmm(o.createdAt, tz)} · ${sourceOf(o)}`);
  if (o.marketplaceOrderId) t.wrap(`Ref. ${o.marketplaceOrderId}`);
  t.bold(true).size(1, 2).line(modeOf(o)).size(1, 1).bold(false);
  if (o.scheduledFor) t.bold(true).line(`PROGRAMADO: ${dmy(o.scheduledFor, tz)} ${hhmm(o.scheduledFor, tz)}`).bold(false);
  t.align("left").rule("=");
  if (o.customerName && !["Mostrador", "Teléfono"].includes(o.customerName)) t.line(`Cliente: ${o.customerName}${o.customerPhone ? ` · ${o.customerPhone}` : ""}`);
  if (o.channel === "DELIVERY" && o.customerAddress) t.wrap(`Dirección: ${o.customerAddress}`);
  t.rule();
  for (const l of opts.lines ?? o.items) {
    t.bold(true).size(1, 2).wrap(`${l.quantity}x ${l.productName}`).size(1, 1).bold(false);
    for (const m of modifierLabels(l.modifiers)) t.wrap(m, { indent: 3 });
    if (l.note) t.bold(true).wrap(`>> ${l.note}`, { indent: 3 }).bold(false);
  }
  t.rule();
  if (o.notes) t.bold(true).wrap(`NOTA: ${o.notes}`).bold(false).rule();
  t.align("center").bold(true).line(o.paymentStatus === "PAID" ? `PAGADO (${PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod})` : "SIN COBRAR").bold(false);
  t.cut();
  return t.bytes();
}

// Ticket para el cliente: con precios, IVA incluido y datos del negocio.
type PrintFormat = Pick<Printer, "width" | "codepage">;
type ReceiptFormat = PrintFormat & Pick<Printer, "drawer">;
const DEMO_PAPER = { width: 48, codepage: "cp858", drawer: false } satisfies ReceiptFormat;

export function renderReceipt(o: OrderForPrint, p: ReceiptFormat, opts: { drawer?: boolean; logo?: Raster | null } = {}): Uint8Array {
  const tz = tenantTimeZone(o.tenant.settings);
  const biz = readBusiness(o.tenant.settings);
  const tax = readTax(o.tenant.settings);
  const t = new Escpos({ width: p.width, codepage: p.codepage });
  t.align("center");
  // Con logo (Personalización), el logo en lugar del nombre en grande.
  if (opts.logo) t.image(opts.logo);
  else t.bold(true).size(2, 2).line(o.tenant.name).size(1, 1).bold(false);
  const addr = [o.store.address || biz.street, [biz.postalCode, biz.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  if (addr) t.wrap(addr);
  if (biz.legalName && biz.legalName !== o.tenant.name) t.wrap(biz.legalName);
  if (biz.taxId) t.line(`NIF ${biz.taxId}`);
  const phone = o.store.phone || biz.phone;
  if (phone) t.line(`Tel. ${phone}`);
  // VeriFactu: con factura, el ticket es la factura simplificada.
  const invoice = o.invoices.find((i) => i.invoiceType === "F2") ?? null;
  t.align("left").rule();
  if (invoice) {
    t.align("center").bold(true).line("FACTURA SIMPLIFICADA").bold(false).line(`Nº ${invoice.numSerie} · ${invoice.issueDate}`).align("left");
    t.line(`Emisor: ${invoice.issuerName} · NIF ${invoice.issuerNif}`);
    t.rule();
  }
  // Mesas: la cuenta antes de cobrar no es una factura.
  if (isTable(o) && o.paymentStatus !== "PAID") t.align("center").bold(true).size(1, 2).line("CUENTA").size(1, 1).line("No es una factura").bold(false).align("left").rule();
  t.bold(true).row(`${isTable(o) ? "Cuenta" : "Pedido"} nº ${o.orderNumber ?? "?"}`, `${dmy(o.createdAt, tz)} ${hhmm(o.createdAt, tz)}`).bold(false);
  t.line(o.table ? `Mesa ${o.table.name}${o.guests ? ` · ${o.guests} comensales` : ""}` : `${modeOf(o).charAt(0)}${modeOf(o).slice(1).toLowerCase()} · ${sourceOf(o)}`);
  if (o.customerName && !["Mostrador", "Teléfono"].includes(o.customerName) && !isTable(o)) t.line(`Cliente: ${o.customerName}`);
  if (o.channel === "DELIVERY" && o.customerAddress) t.wrap(o.customerAddress);
  t.rule();
  for (const l of o.items) {
    const gross = l.totalCents + (l.discountCents ?? 0);
    t.row(`${l.quantity}x ${l.productName}`, euros(gross));
    const mods = modifierLabels(l.modifiers);
    if (mods.length) t.wrap(mods.join(", "), { indent: 3 });
    if (l.note) t.wrap(l.note, { indent: 3 });
    if ((l.discountCents ?? 0) > 0) t.row(l.courtesy ? "Invita la casa" : "descuento", `-${euros(l.discountCents ?? 0)}`, { indent: 3 });
  }
  t.rule();
  const lines = o.items.reduce((a, l) => a + l.totalCents, 0);
  const hasExtras = o.feesCents > 0 || o.discountCents > 0 || o.tipCents > 0 || o.giftCardCents > 0;
  if (hasExtras) {
    t.row("Subtotal", euros(lines));
    if (o.feesCents > 0) t.row("Envío", euros(o.feesCents));
    if (o.discountCents > 0) t.row("Descuento", `-${euros(o.discountCents)}`);
    if (o.tipCents > 0) t.row("Propina", euros(o.tipCents));
    if (o.giftCardCents > 0) t.row("Tarjeta regalo", `-${euros(o.giftCardCents)}`);
  }
  t.bold(true).size(1, 2).row("TOTAL", euros(o.totalCents)).size(1, 1).bold(false);
  if (invoice) {
    t.row(`Base imponible (IVA ${invoice.taxRate}%)`, euros(invoice.baseCents));
    t.row(`Cuota IVA ${invoice.taxRate}%`, euros(invoice.taxCents));
    if (invoice.totalCents !== o.totalCents) t.row("Importe facturado", euros(invoice.totalCents));
  } else if (tax.showOnReceipt) t.row(`IVA ${tax.rate}% incluido`, euros(includedTax(o.totalCents, tax.rate)));
  if (o.paymentStatus === "PAID") {
    // Pago mixto: parte en efectivo y el resto con datáfono o Bizum.
    const cashPart = o.paymentMethod !== "CASH" && o.cashPartCents > 0 ? o.cashPartCents : 0;
    if (cashPart) {
      t.line("Pagado · mixto");
      t.row("Efectivo", euros(cashPart));
      t.row(PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod, euros(o.totalCents - cashPart));
    } else t.line(`Pagado · ${PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod}`);
    const cashDue = o.paymentMethod === "CASH" ? o.totalCents : cashPart;
    if (cashDue && o.cashTenderedCents != null && o.cashTenderedCents >= cashDue) {
      t.row("Entregado", euros(o.cashTenderedCents));
      t.row("Cambio", euros(o.cashTenderedCents - cashDue));
    }
  } else t.bold(true).line(isTable(o) ? "PENDIENTE DE PAGO" : `PENDIENTE DE PAGO · ${PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod}`).bold(false);
  t.rule();
  if (invoice && !(o.tenant.slug === "estafeten" && invoice.environment === "PRUEBAS")) {
    // QR de cotejo de la AEAT; con VERI*FACTU, la leyenda obligatoria.
    t.align("center").qr(invoice.qrUrl, p.width === 32 ? 4 : 6).feed(1);
    if (invoice.mode === "VERIFACTU") t.bold(true).line("VERI*FACTU").bold(false).line("Factura verificable en la sede");
    if (invoice.mode === "VERIFACTU") t.line("electrónica de la AEAT");
    t.rule();
  }
  t.align("center").line(isTable(o) ? "¡Gracias por tu visita!" : "¡Gracias por tu pedido!");
  const origin = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  if (origin) t.line("Pide online en:").wrap(`${origin.replace(/^https?:\/\//, "")}/pedir/${o.tenant.slug}`);
  // El cajón solo se abre al cobrar, nunca al reimprimir un ticket.
  if (opts.drawer !== false && p.drawer && (o.paymentMethod === "CASH" || o.cashPartCents > 0) && o.paymentStatus === "PAID") t.drawer();
  t.cut();
  return t.bytes();
}

// Datos del ticket del cliente, ordenados como el de Last.app (ver lib/receiptImage.tsx).
// Lo que pone el local (Configuración → Ticket): logo, datos de cabecera, mensaje y QR.
type TenantForTicket = { id: string; name: string; slug: string; settings: unknown };
async function ticketBrand(t: TenantForTicket, store: { address: string | null; phone: string | null } | null, forInvoice: boolean, ticket = readTicket(t.settings)) {
  const biz = readBusiness(t.settings);
  const addr = [store?.address || biz.street, [biz.postalCode, biz.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  // Con factura, razón social y NIF salen siempre (son obligatorios).
  const legalOn = ticket.showLegal || forInvoice;
  const taxIdOn = ticket.showTaxId || forInvoice;
  const phone = store?.phone || biz.phone;
  const legal = [
    legalOn && biz.legalName && biz.legalName !== t.name ? biz.legalName : null,
    taxIdOn && biz.taxId ? `NIF ${biz.taxId}` : null,
    (ticket.showAddress || forInvoice) && addr ? addr : null,
    ticket.showPhone && phone ? `Tel. ${phone}` : null,
  ].filter((x): x is string => !!x);
  const origin = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  return {
    logo: ticket.showLogo ? await receiptLogoUrl(t.id) : null,
    name: t.name,
    legal,
    footer: ticket.footer ? ticket.footer.split("\n").map((l) => l.trim()) : [],
    storeQr: ticket.qr && origin ? await QRCode.toDataURL(`${origin}/pedir/${t.slug}`, { margin: 0, errorCorrectionLevel: "M", width: 300 }) : null,
    showTax: ticket.showTax || forInvoice,
  };
}

// Ticket de ejemplo para la vista previa de Configuración → Ticket.
export async function sampleReceipt(t: TenantForTicket, ticket: TicketSettings, widthChars: 48 | 42 | 32 = 48): Promise<Raster> {
  const tz = tenantTimeZone(t.settings);
  const rate = readTax(t.settings).rate;
  const { showTax, ...brand } = await ticketBrand(t, null, false, ticket);
  const now = new Date();
  const tax = includedTax(1790, rate);
  return receiptImage(
    {
      ...brand,
      date: `${dmy(now, tz)} ${hhmm(now, tz)}`,
      docTitle: "Factura proforma",
      docNumber: null,
      info: [["Mesa", "6"], ["Comensales", "2"]],
      extraInfo: [],
      items: [
        { qty: 1, name: "Producto de ejemplo", price: euros(895), detail: ["+ Una opción"] },
        { qty: 1, name: "Otro producto", price: euros(895), detail: [] },
      ],
      extras: [],
      tax: showTax ? { label: `IVA (${rate}%):`, base: euros(1790 - tax), tax: euros(tax), total: euros(1790) } : null,
      total: euros(1790),
      payment: [],
      pending: "Pendiente de pago",
      qr: null,
      verifactu: false,
    },
    widthChars
  );
}

async function receiptModel(o: OrderForPrint): Promise<ReceiptModel> {
  const tz = tenantTimeZone(o.tenant.settings);
  const tax = readTax(o.tenant.settings);
  const invoice = o.invoices.find((i) => i.invoiceType === "F2") ?? null;
  const table = isTable(o);
  const { showTax, ...brand } = await ticketBrand({ id: o.tenantId, ...o.tenant }, o.store, !!invoice);
  const info: [string, string][] = table
    ? [["Mesa", o.table?.name ?? "—"], ...(o.guests ? ([["Comensales", String(o.guests)]] as [string, string][]) : [])]
    : [["Pedido", `nº ${o.orderNumber ?? "?"}`], ["", `${modeOf(o).charAt(0)}${modeOf(o).slice(1).toLowerCase()}`]];
  const extraInfo: string[] = [];
  if (!table && o.customerName && !["Mostrador", "Teléfono"].includes(o.customerName)) extraInfo.push(`Cliente: ${o.customerName}`);
  if (o.channel === "DELIVERY" && o.customerAddress) extraInfo.push(o.customerAddress);
  const extras: [string, string][] = [];
  if (o.feesCents > 0) extras.push(["Envío", euros(o.feesCents)]);
  if (o.discountCents > 0) extras.push(["Descuento", `-${euros(o.discountCents)}`]);
  if (o.tipCents > 0) extras.push(["Propina", euros(o.tipCents)]);
  if (o.giftCardCents > 0) extras.push(["Tarjeta regalo", `-${euros(o.giftCardCents)}`]);
  const rate = invoice ? invoice.taxRate : tax.rate;
  const taxCents = invoice ? invoice.taxCents : includedTax(o.totalCents, tax.rate);
  const baseCents = invoice ? invoice.baseCents : o.totalCents - taxCents;
  const payment: [string, string][] = [];
  if (o.paymentStatus === "PAID") {
    const cashPart = o.paymentMethod !== "CASH" && o.cashPartCents > 0 ? o.cashPartCents : 0;
    if (cashPart) payment.push(["Pagado en efectivo", euros(cashPart)], [`Pagado con ${PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod}`, euros(o.totalCents - cashPart)]);
    else payment.push([`Pagado con ${PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod}`, euros(o.totalCents)]);
    const cashDue = o.paymentMethod === "CASH" ? o.totalCents : cashPart;
    if (cashDue && o.cashTenderedCents != null && o.cashTenderedCents >= cashDue) payment.push(["Entregado", euros(o.cashTenderedCents)], ["Cambio", euros(o.cashTenderedCents - cashDue)]);
  }
  return {
    ...brand,
    date: `${dmy(invoice ? new Date(o.createdAt) : o.createdAt, tz)} ${hhmm(o.createdAt, tz)}`,
    // La cuenta de una mesa antes de cobrar no es una factura.
    docTitle: invoice ? "Factura simplificada" : table && o.paymentStatus !== "PAID" ? "Factura proforma" : "Ticket",
    docNumber: invoice ? invoice.numSerie : null,
    info,
    extraInfo,
    items: o.items.map((l) => ({
      qty: l.quantity,
      name: l.productName,
      price: euros(l.totalCents + (l.discountCents ?? 0)),
      detail: [...(modifierLabels(l.modifiers).length ? [modifierLabels(l.modifiers).join(", ")] : []), ...(l.note ? [l.note] : []), ...((l.discountCents ?? 0) > 0 ? [`${l.courtesy ? "Invita la casa" : "Descuento"} -${euros(l.discountCents ?? 0)}`] : [])],
    })),
    extras,
    tax: showTax ? { label: `IVA (${rate}%):`, base: euros(baseCents), tax: euros(taxCents), total: euros(o.totalCents) } : null,
    total: euros(o.totalCents),
    payment,
    pending: o.paymentStatus === "PAID" ? null : table ? "Pendiente de pago" : `Pendiente de pago · ${PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod}`,
    qr: invoice && !(o.tenant.slug === "estafeten" && invoice.environment === "PRUEBAS") ? await QRCode.toDataURL(invoice.qrUrl, { margin: 0, errorCorrectionLevel: "M", width: 440 }) : null,
    verifactu: invoice?.mode === "VERIFACTU" && !(o.tenant.slug === "estafeten" && invoice.environment === "PRUEBAS"),
    // Sin mensaje propio, una despedida corta.
    footer: brand.footer.length ? brand.footer : [table ? "¡Gracias por tu visita!" : "¡Gracias por tu pedido!"],
  };
}

// Ticket del cliente: dibujado como imagen (letra Inter, como Last.app). Si algo
// falla al dibujarlo, sale el de texto de siempre: el ticket no se queda sin imprimir.
export async function receiptBytes(o: OrderForPrint, p: ReceiptFormat, opts: { drawer?: boolean } = {}): Promise<Uint8Array> {
  try {
    const r = await receiptImage(await receiptModel(o), p.width);
    const t = new Escpos({ width: p.width, codepage: p.codepage }).align("center");
    // Por tiras: algunas impresoras no aceptan imágenes muy altas de una vez.
    const rowBytes = Math.ceil(r.width / 8);
    for (let y = 0; y < r.height; y += 240) {
      const h = Math.min(240, r.height - y);
      t.image({ width: r.width, height: h, data: r.data.slice(y * rowBytes, (y + h) * rowBytes) }, { newline: false });
    }
    if (opts.drawer !== false && p.drawer && (o.paymentMethod === "CASH" || o.cashPartCents > 0) && o.paymentStatus === "PAID") t.drawer();
    t.cut();
    return t.bytes();
  } catch (e) {
    console.error("[receiptBytes] ticket como imagen", e);
    return renderReceipt(o, p, { ...opts, logo: await receiptLogo(o.tenantId, p.width) });
  }
}

export function renderTest(p: Printer, tenantName: string): Uint8Array {
  const t = new Escpos({ width: p.width, codepage: p.codepage });
  t.align("center").bold(true).size(2, 2).line("PRUEBA").size(1, 1).bold(false);
  t.line(tenantName).line(`${p.name} · ${p.host}:${p.port}`).line(new Date().toLocaleString("es-ES", { timeZone: "Europe/Madrid" }));
  t.align("left").rule();
  t.line("Acentos: áéíóú ñ Ñ ü ¿¡ · € 1,50");
  t.line("Si ves símbolos raros arriba, cambia la");
  t.line("codificación de esta impresora a «Sin acentos».");
  t.rule();
  t.row("Ancho de línea", `${p.width}`);
  t.line("X".repeat(p.width));
  t.rule();
  t.line(`Imprime: ${p.roles.map((r) => (r === "kitchen" ? "comandas" : "tickets")).join(" y ") || "nada (sin uso asignado)"}`);
  if (p.drawer) t.line("Cajón: se abre al cobrar en efectivo").drawer();
  t.cut();
  return t.bytes();
}

async function loadOrder(orderId: string): Promise<OrderForPrint | null> {
  const o = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: { orderBy: { createdAt: "asc" } }, invoices: true, table: { select: { name: true } }, tenant: { select: { name: true, slug: true, settings: true } }, store: { select: { name: true, address: true, phone: true } } },
  });
  // Mesas juntas: en la comanda y el ticket sale «MESA 1 + 2».
  if (o?.table && o.joinedTableIds.length) {
    const rows = await prisma.diningTable.findMany({ where: { id: { in: o.joinedTableIds } }, select: { id: true, name: true } });
    const names = o.joinedTableIds.flatMap((id) => rows.filter((r) => r.id === id).map((r) => r.name));
    o.table = { name: [o.table.name, ...names].join(" + ") };
  }
  return o;
}

// Lo que sale de cada impresora para la comanda y/o el ticket de un pedido.
// Lo usan la cola (enqueueOrderPrints) y la vista previa, así que coinciden siempre.
type OrderPrint = { kind: "KITCHEN" | "RECEIPT"; printer: Printer; data: Uint8Array; copies: number };
async function orderPrints(orderId: string, kinds: ("KITCHEN" | "RECEIPT")[], opts: { reprint?: boolean; drawer?: boolean; issuedTicketId?: string | null; saleTicket?: boolean } = {}): Promise<{ order: OrderForPrint; prints: OrderPrint[] } | null> {
  const o = await loadOrder(orderId);
  if (!o) return null;
  if (opts.issuedTicketId) {
    const issued = o.invoices.find((invoice) => invoice.id === opts.issuedTicketId && invoice.invoiceType === "F2");
    if (!issued) return null;
  }
  if (opts.saleTicket || opts.issuedTicketId) {
    o.invoices = [];
  }
  const cfg = readPrinting(o.tenant.settings);
  if (!cfg.agentToken || !cfg.printers.length) return { order: o, prints: [] };
  const prints: OrderPrint[] = [];
  const cats = kinds.includes("KITCHEN") && cfg.printers.some((x) => x.roles.includes("kitchen") && (!x.storeId || x.storeId === o.storeId)) ? await lineCategories(o.tenantId, o.items) : null;
  if (cats) cats.covered = coverage(cfg.printers.filter((x) => x.roles.includes("kitchen") && (!x.storeId || x.storeId === o.storeId)));
  for (const kind of kinds) {
    const role: PrinterRole = kind === "KITCHEN" ? "kitchen" : "receipt";
    // Cada pedido, a las impresoras de su local (o a las que no tienen local).
    for (const p of cfg.printers.filter((x) => x.roles.includes(role) && (!x.storeId || x.storeId === o.storeId))) {
      // Comanda: solo lo de las categorías de esta impresora (si no le toca nada, no se imprime).
      const lines = kind === "KITCHEN" && cats ? linesForPrinter(o.items, p, cats) : null;
      if (lines && !lines.length) continue;
      const data = kind === "KITCHEN" ? renderKitchen(o, p, lines ? { lines } : {}) : await receiptBytes(o, p, { drawer: !opts.reprint && opts.drawer !== false });
      prints.push({ kind, printer: p, data, copies: kind === "KITCHEN" ? p.copies : 1 });
    }
  }
  return { order: o, prints };
}

// Encola la comanda y/o el ticket de un pedido en las impresoras con ese uso.
// Devuelve los ids de los trabajos (para seguir si ya se han impreso).
export async function enqueueOrderPrintJobs(orderId: string, kinds: ("KITCHEN" | "RECEIPT")[], opts: { reprint?: boolean; drawer?: boolean } = {}): Promise<string[]> {
  const r = await orderPrints(orderId, kinds, opts);
  if (!r?.prints.length) return [];
  const data: Prisma.PrintJobCreateManyInput[] = r.prints.flatMap((x) =>
    Array.from({ length: x.copies }, () => ({ tenantId: r.order.tenantId, orderId: r.order.id, kind: x.kind as PrintKind, printerId: x.printer.id, host: x.printer.host, port: x.printer.port, data: Buffer.from(x.data) }))
  );
  return (await prisma.printJob.createManyAndReturn({ data, select: { id: true } })).map((j) => j.id);
}
export async function enqueueOrderPrints(orderId: string, kinds: ("KITCHEN" | "RECEIPT")[], opts: { reprint?: boolean; drawer?: boolean } = {}): Promise<number> {
  return (await enqueueOrderPrintJobs(orderId, kinds, opts)).length;
}

// Vista previa de lo que saldría al reimprimir: una por impresora.
// El QR (factura VeriFactu) va ya dibujado en SVG para no cargar la librería en el navegador.
export type PrintPreviewItem = { printer: string | null; width: number; copies: number; preview: Preview };
export async function previewOrderPrint(orderId: string, kind: "KITCHEN" | "RECEIPT", options: { issuedTicketId?: string | null; saleTicket?: boolean } = {}): Promise<{ skipPreview: boolean; items: PrintPreviewItem[] } | null> {
  const r = await orderPrints(orderId, [kind], { reprint: true, issuedTicketId: options.issuedTicketId, saleTicket: options.saleTicket });
  if (!r) return null;
  const demo = r.order.tenant.slug === "demo";
  const issuedTicket = kind === "RECEIPT" && Boolean(options.issuedTicketId || options.saleTicket);
  const previews: (Omit<PrintPreviewItem, "preview"> & { data: Uint8Array })[] = r.prints.map(({ printer, copies, data }) => ({ printer: printer.name, width: printer.width, copies, data }));
  if ((demo || issuedTicket) && !previews.length) {
    const data = kind === "KITCHEN"
      ? renderKitchen(r.order, DEMO_PAPER)
      : await receiptBytes(r.order, DEMO_PAPER, { drawer: false });
    previews.push({ printer: null, width: DEMO_PAPER.width, copies: 1, data });
  }
  const items = await Promise.all(
    previews.map(async (x) => {
      const pv = previewEscpos(x.data);
      const lines = await Promise.all(
        pv.lines.map(async (l) => {
          if (l.type === "qr") return { ...l, svg: await QRCode.toString(l.data, { type: "svg", margin: 0, errorCorrectionLevel: "M" }) };
          if (l.type === "image" && l.bits) return { type: l.type, align: l.align, width: l.width, height: l.height, src: await rasterPng(l.width, l.height, l.bits) };
          return l;
        })
      );
      return { printer: x.printer, width: x.width, copies: x.copies, preview: { ...pv, lines } };
    })
  );
  return { skipPreview: !demo && !issuedTicket && readPrinting(r.order.tenant.settings).skipPreview, items };
}

// Al entrar un pedido (ya pagado si era online): comanda; y ticket si se cobró en la Caja.
export async function printOnNewOrder(orderId: string, drawer = true): Promise<void> {
  try {
    const o = await prisma.order.findUnique({ where: { id: orderId }, select: { status: true, source: true, paymentStatus: true, paymentMethod: true, cashPartCents: true, tenantId: true, storeId: true, kitchenAt: true, tenant: { select: { settings: true } } } });
    if (!o || o.status === "AWAITING_PAYMENT" || o.status === "CANCELLED") return;
    const cfg = readPrinting(o.tenant.settings);
    const kinds: ("KITCHEN" | "RECEIPT")[] = [];
    // Programado: la comanda sale más tarde, cuando toca empezar (releaseScheduledKitchen).
    const later = o.kitchenAt && o.kitchenAt.getTime() > Date.now();
    if (cfg.autoKitchen && !later) {
      kinds.push("KITCHEN");
      if (o.kitchenAt) await prisma.order.update({ where: { id: orderId }, data: { kitchenPrintedAt: new Date() } });
    }
    if (!isMarketplaceSource(o.source) && o.source !== "ONLINE" && o.paymentStatus === "PAID") {
      if (cfg.autoReceipt) kinds.push("RECEIPT");
      else if (drawer && o.storeId && (o.paymentMethod === "CASH" || o.cashPartCents > 0)) await enqueueCashDrawer(o.tenantId, o.storeId, prisma);
    }
    if (kinds.length) await enqueueOrderPrints(orderId, kinds, { drawer });
  } catch (err) {
    console.error("[printOnNewOrder]", err instanceof Error ? err.message : err);
  }
}

// Mesas: comanda de una ronda o de una anulación (impresoras de comandas) y la
// cuenta antes de cobrar (impresoras de tickets, sin abrir el cajón).
export async function enqueueTablePrint(orderId: string, what: { kind: "ROUND"; round: number } | { kind: "VOID"; lines: NonNullable<KitchenOpts["voided"]> } | { kind: "BILL" }): Promise<number> {
  try {
    const o = await loadOrder(orderId);
    if (!o) return 0;
    const cfg = readPrinting(o.tenant.settings);
    if (!cfg.agentToken || !cfg.printers.length) return 0;
    const role: PrinterRole = what.kind === "BILL" ? "receipt" : "kitchen";
    const jobs: Prisma.PrintJobCreateManyInput[] = [];
    const base = what.kind === "ROUND" ? o.items.filter((l) => l.round === what.round) : what.kind === "VOID" ? what.lines : [];
    const cats = what.kind !== "BILL" && cfg.printers.some((x) => x.roles.includes("kitchen") && (!x.storeId || x.storeId === o.storeId)) ? await lineCategories(o.tenantId, base, readPosGrouping(o.tenant.settings)) : null;
    const preparationLines = cats ? base.filter((line) => {
      const categoryId = cats.byProduct.get(line.productId);
      return !categoryId || !cats.drinks?.has(categoryId);
    }) : base;
    if (cats) cats.covered = coverage(cfg.printers.filter((x) => x.roles.includes("kitchen") && (!x.storeId || x.storeId === o.storeId)));
    for (const p of cfg.printers.filter((x) => x.roles.includes(role) && (!x.storeId || x.storeId === o.storeId))) {
      const lines = what.kind !== "BILL" && cats ? linesForPrinter(preparationLines, p, cats) : preparationLines;
      if (what.kind !== "BILL" && !lines.length) continue; // a esta impresora no le toca nada de la ronda
      const data = what.kind === "BILL" ? await receiptBytes(o, p, { drawer: false }) : renderKitchen(o, p, what.kind === "ROUND" ? { round: what.round, lines } : { voided: lines });
      const copies = what.kind === "BILL" ? 1 : p.copies;
      for (let i = 0; i < copies; i++) jobs.push({ tenantId: o.tenantId, orderId: o.id, kind: (what.kind === "BILL" ? "RECEIPT" : "KITCHEN") as PrintKind, printerId: p.id, host: p.host, port: p.port, data: Buffer.from(data) });
    }
    if (jobs.length) await prisma.printJob.createMany({ data: jobs });
    return jobs.length;
  } catch (err) {
    console.error("[enqueueTablePrint]", err instanceof Error ? err.message : err);
    return 0;
  }
}

// Mesas: al cobrar, el ticket (factura simplificada) si se imprime solo al cobrar.
export async function printTablePayment(orderId: string, drawer = true): Promise<void> {
  try {
    const o = await prisma.order.findUnique({ where: { id: orderId }, select: { tenantId: true, storeId: true, paymentMethod: true, cashPartCents: true, paymentStatus: true, tenant: { select: { settings: true } } } });
    if (!o || o.paymentStatus !== "PAID") return;
    if (readPrinting(o.tenant.settings).autoReceipt) await enqueueOrderPrints(orderId, ["RECEIPT"], { drawer });
    else if (drawer && o.storeId && (o.paymentMethod === "CASH" || o.cashPartCents > 0)) await enqueueCashDrawer(o.tenantId, o.storeId, prisma);
  } catch (err) {
    console.error("[printTablePayment]", err instanceof Error ? err.message : err);
  }
}

export async function enqueueTest(tenantId: string, tenantName: string, p: Printer): Promise<void> {
  await prisma.printJob.create({ data: { tenantId, kind: "TEST", printerId: p.id, host: p.host, port: p.port, data: Buffer.from(renderTest(p, tenantName)) } });
}

// Informes de caja en la impresora de tickets: el del turno (X) y el del día (Z).
// El Z «resumen» lleva cada turno en una línea (hora, quién, efectivo, si
// cuadró y su nota) y los totales del día; el «detallado», además, el desglose
// de cada turno (formas de pago, invitaciones y movimientos). Ver docs/CAJA.md
const PAY_NAME: Record<string, string> = { CASH: "Efectivo", CARD_TERMINAL: "Datáfono", BIZUM: "Bizum", CARD: "Tarjeta online", IN_STORE: "Al recoger" };

// Resumen guardado de un turno o del día (los cierres antiguos no llevan los campos opcionales).
export type ClosingSummary = {
  orders: number;
  byPayment: Record<string, number>;
  totalCents: number;
  inCents: number;
  outCents: number;
  tipsCents?: number;
  discountCents?: number;
  cancelled?: number;
  refundedCents?: number;
  cashRefundsCents?: number;
  taxRate?: number;
  baseCents?: number;
  taxCents?: number;
  invitations?: { name: string; quantity: number; valueCents: number; by: string | null }[];
  invitedCents?: number;
};
export type ShiftForPrint = {
  number: number;
  startedAt: Date;
  endedAt: Date;
  startedByName: string | null;
  closedByName: string | null;
  openingCashCents: number;
  expectedCashCents: number;
  countedCashCents: number;
  differenceCents: number;
  summary: ClosingSummary;
  notes: string | null;
};

const squareLabel = (d: number) => (d === 0 ? "Cuadra" : d > 0 ? `Sobran ${euros(d)}` : `Faltan ${euros(-d)}`);

function salesBlock(t: Escpos, sm: ClosingSummary, detail = true) {
  for (const [k, v] of Object.entries(sm.byPayment)) if (v) t.row(PAY_NAME[k] ?? k, euros(v));
  t.bold(true).row(`Total (${sm.orders} pedidos)`, euros(sm.totalCents)).bold(false);
  if (!detail) return;
  if (sm.orders > 0) t.row("Ticket medio", euros(Math.round(sm.totalCents / sm.orders)));
  if (sm.taxCents != null && sm.baseCents != null) {
    t.row("Base imponible", euros(sm.baseCents));
    t.row(`IVA ${sm.taxRate ?? ""} %`, euros(sm.taxCents));
  }
  if (sm.tipsCents) t.row("Propinas", euros(sm.tipsCents));
  if (sm.discountCents) t.row("Descuentos", euros(sm.discountCents));
  if (sm.invitedCents) t.row(`Invitaciones (${(sm.invitations ?? []).reduce((a, i) => a + i.quantity, 0)})`, euros(sm.invitedCents));
  if (sm.cancelled) t.row("Cancelados", String(sm.cancelled));
  if (sm.refundedCents) t.row("Devoluciones", euros(sm.refundedCents));
}

function invitationsBlock(t: Escpos, sm: ClosingSummary) {
  const inv = sm.invitations ?? [];
  if (!inv.length) return;
  t.line("Invitaciones:");
  for (const i of inv) t.row(`  ${i.quantity}x ${i.name}${i.by ? ` (${i.by})` : ""}`, euros(i.valueCents));
}

export function renderShift(sh: ShiftForPrint & { tenantName: string; storeName: string; tz: string }, p: PrintFormat): Uint8Array {
  const t = new Escpos({ width: p.width, codepage: p.codepage });
  t.align("center").bold(true).size(2, 2).line(`TURNO X${sh.number}`).size(1, 1).bold(false);
  t.line("Cierre de turno").line(sh.tenantName).line(sh.storeName);
  t.align("left").rule();
  t.row("Desde", `${dmy(sh.startedAt, sh.tz)} ${hhmm(sh.startedAt, sh.tz)}`);
  t.row("Hasta", `${dmy(sh.endedAt, sh.tz)} ${hhmm(sh.endedAt, sh.tz)}`);
  if (sh.startedByName) t.row("  empezó", sh.startedByName);
  if (sh.closedByName) t.row("  cerró", sh.closedByName);
  t.rule().bold(true).line("VENTAS DEL TURNO").bold(false);
  salesBlock(t, sh.summary);
  invitationsBlock(t, sh.summary);
  t.rule().bold(true).line("EFECTIVO EN EL CAJÓN").bold(false);
  t.row("Al empezar el turno", euros(sh.openingCashCents));
  t.row("+ Ventas en efectivo", euros(sh.summary.byPayment.CASH ?? 0));
  if (sh.summary.inCents) t.row("+ Entradas", euros(sh.summary.inCents));
  if (sh.summary.outCents) t.row("- Salidas", euros(sh.summary.outCents));
  if (sh.summary.cashRefundsCents) t.row("- Devoluciones en efectivo", euros(sh.summary.cashRefundsCents));
  t.bold(true).row("Debería haber", euros(sh.expectedCashCents)).bold(false);
  t.row("Contado", euros(sh.countedCashCents));
  t.bold(true).size(1, 2).row(sh.differenceCents === 0 ? "Cuadra" : sh.differenceCents > 0 ? "Sobra" : "Falta", euros(Math.abs(sh.differenceCents))).size(1, 1).bold(false);
  if (sh.notes) t.rule().wrap(`Nota: ${sh.notes}`);
  t.cut();
  return t.bytes();
}

export function renderClosing(
  c: {
    openedAt: Date;
    closedAt: Date;
    openedByName: string | null;
    closedByName: string | null;
    openingFloatCents: number;
    countedCashCents: number | null; // null en el cierre parcial (no se cuenta)
    expectedCashCents: number;
    differenceCents: number | null;
    summary: ClosingSummary;
    notes: string | null;
    shifts?: ShiftForPrint[];
    detailed?: boolean; // Z detallado: el desglose de cada turno
    partial?: boolean; // cierre parcial (informe X sin cerrar el turno)
    storeName: string;
    tenantName: string;
    tz: string;
  },
  p: PrintFormat
): Uint8Array {
  const t = new Escpos({ width: p.width, codepage: p.codepage });
  t.align("center").bold(true).size(2, 2).line(c.partial ? "INFORME X" : "CIERRE DEL DÍA").size(1, 1).bold(false);
  t.line(c.partial ? "La caja sigue abierta" : c.detailed ? "Informe Z detallado" : "Informe Z");
  t.line(c.tenantName).line(c.storeName);
  t.align("left").rule();
  t.row("Apertura", `${dmy(c.openedAt, c.tz)} ${hhmm(c.openedAt, c.tz)}`);
  if (c.openedByName) t.row("  por", c.openedByName);
  t.row(c.partial ? "Hasta" : "Cierre", `${dmy(c.closedAt, c.tz)} ${hhmm(c.closedAt, c.tz)}`);
  if (c.closedByName) t.row("  por", c.closedByName);
  t.row("Fondo de apertura", euros(c.openingFloatCents));

  // Cada turno (X) del día: hora, quién, efectivo y si cuadró, con su nota.
  if (c.shifts?.length) {
    t.rule().bold(true).line(`TURNOS (${c.shifts.length})`).bold(false);
    for (const sh of c.shifts) {
      t.bold(true).row(`X${sh.number} ${hhmm(sh.startedAt, c.tz)}-${hhmm(sh.endedAt, c.tz)}`, sh.closedByName ?? "").bold(false);
      t.row("  Efectivo contado", euros(sh.countedCashCents));
      t.row("  Ventas del turno", euros(sh.summary.totalCents));
      t.row("  Caja", squareLabel(sh.differenceCents));
      if (sh.notes) t.wrap(`Nota: ${sh.notes}`, { indent: 2 });
      if (c.detailed) {
        for (const [k, v] of Object.entries(sh.summary.byPayment)) if (v) t.row(`  Cobrado en ${(PAY_NAME[k] ?? k).toLowerCase()}`, euros(v));
        invitationsBlock(t, sh.summary);
        if (sh.summary.inCents) t.row("  + Entradas", euros(sh.summary.inCents));
        if (sh.summary.outCents) t.row("  - Salidas", euros(sh.summary.outCents));
      }
    }
  }

  t.rule().bold(true).line(c.partial ? "VENTAS HASTA AHORA" : "VENTAS DEL DÍA").bold(false);
  salesBlock(t, c.summary);
  if (c.detailed) invitationsBlock(t, c.summary);
  t.rule().bold(true).line("EFECTIVO").bold(false);
  t.row("Fondo de apertura", euros(c.openingFloatCents));
  t.row("+ Ventas en efectivo", euros(c.summary.byPayment.CASH ?? 0));
  if (c.summary.inCents) t.row("+ Entradas", euros(c.summary.inCents));
  if (c.summary.outCents) t.row("- Salidas", euros(c.summary.outCents));
  if (c.summary.cashRefundsCents) t.row("- Devoluciones en efectivo", euros(c.summary.cashRefundsCents));
  t.row("Debería haber", euros(c.expectedCashCents));
  if (c.countedCashCents != null) t.row("Contado al cerrar", euros(c.countedCashCents));

  if (c.differenceCents != null) {
    t.bold(true).size(1, 2).row(c.differenceCents === 0 ? "Cuadre perfecto" : c.differenceCents > 0 ? "Sobra en el día" : "Descuadre del día", c.differenceCents === 0 ? "" : euros(Math.abs(c.differenceCents))).size(1, 1).bold(false);
  }
  if (c.notes) t.rule().wrap(`Nota: ${c.notes}`);
  t.cut();
  return t.bytes();
}

async function receiptPrinters(tenantId: string, storeId: string) {
  const [tenant, store] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, slug: true, settings: true } }),
    prisma.store.findUnique({ where: { id: storeId }, select: { name: true } }),
  ]);
  if (!tenant) return null;
  const cfg = readPrinting(tenant.settings);
  const printers = cfg.agentToken ? cfg.printers.filter((x) => x.roles.includes("receipt") && (!x.storeId || x.storeId === storeId)) : [];
  return { printers, demo: tenant.slug === "demo", skipPreview: cfg.skipPreview, tenantName: tenant.name, storeName: store?.name ?? "", tz: tenantTimeZone(tenant.settings) };
}

export async function enqueueCashDrawer(tenantId: string, storeId: string, db: Prisma.TransactionClient, printerId?: string | null): Promise<string | null> {
  const config = await receiptPrinters(tenantId, storeId);
  const p = printerId
    ? config?.printers.find((printer) => printer.id === printerId && printer.drawer && printer.storeId === storeId)
    : config?.printers.find((printer) => printer.drawer && printer.storeId === storeId) ?? config?.printers.find((printer) => printer.drawer);
  if (!p) return null;
  const job = await db.printJob.create({
    data: { tenantId, kind: "RECEIPT", printerId: p.id, host: p.host, port: p.port, data: Buffer.from(new Escpos().drawer().bytes()) },
    select: { id: true },
  });
  return job.id;
}

const shiftForPrint = (sh: { number: number; startedAt: Date; endedAt: Date; startedByName: string | null; closedByName: string | null; openingCashCents: number; expectedCashCents: number; countedCashCents: number; differenceCents: number; summary: unknown; notes: string | null }): ShiftForPrint => ({ ...sh, summary: sh.summary as ClosingSummary });

// Un informe de caja ya guardado: el del día (Z, resumen o detallado) o el de un turno (X).
export type CashReport = { sessionId: string; detailed?: boolean } | { shiftId: string };

// Los bytes de un informe para cada impresora de tickets del local (lo mismo
// sirve para la vista previa y para imprimir).
async function cashReportPrints(rep: CashReport) {
  if ("shiftId" in rep) {
    const sh = await prisma.cashShift.findUnique({ where: { id: rep.shiftId }, include: { session: { select: { tenantId: true, storeId: true } } } });
    if (!sh) return null;
    const r = await receiptPrinters(sh.session.tenantId, sh.session.storeId);
    if (!r) return null;
    const data = { ...shiftForPrint(sh), tenantName: r.tenantName, storeName: r.storeName, tz: r.tz };
    return cashReportOutput(sh.session.tenantId, r, (paper) => renderShift(data, paper));
  }
  const s = await prisma.cashSession.findUnique({ where: { id: rep.sessionId }, include: { shifts: { orderBy: { number: "asc" } } } });
  if (!s || !s.closedAt || s.countedCashCents == null || s.expectedCashCents == null || s.differenceCents == null) return null;
  const r = await receiptPrinters(s.tenantId, s.storeId);
  if (!r) return null;
  const data = {
    openedAt: s.openedAt,
    closedAt: s.closedAt,
    openedByName: s.openedByName,
    closedByName: s.closedByName,
    openingFloatCents: s.openingFloatCents,
    countedCashCents: s.countedCashCents,
    expectedCashCents: s.expectedCashCents,
    differenceCents: s.differenceCents,
    summary: s.summary as unknown as ClosingSummary,
    notes: s.notes,
    shifts: s.shifts.map(shiftForPrint),
    detailed: !!rep.detailed,
    storeName: r.storeName,
    tenantName: r.tenantName,
    tz: r.tz,
  };
  return cashReportOutput(s.tenantId, r, (paper) => renderClosing(data, paper));
}

function cashReportOutput(tenantId: string, config: { demo: boolean; printers: Printer[]; skipPreview: boolean }, render: (paper: PrintFormat) => Uint8Array) {
  return {
    tenantId,
    demo: config.demo,
    skipPreview: config.skipPreview,
    render,
    prints: config.printers.map((printer) => ({ printer, data: render(printer) })),
  };
}

// Vista previa de un informe de caja: el papel tal como saldrá, por impresora.
export async function previewCashReport(rep: CashReport): Promise<{ skipPreview: boolean; items: PrintPreviewItem[] } | null> {
  const r = await cashReportPrints(rep);
  if (!r) return null;
  const items: PrintPreviewItem[] = r.prints.map((x) => ({ printer: x.printer.name, width: x.printer.width, copies: 1, preview: previewEscpos(x.data) }));
  if (r.demo && !items.length) {
    items.push({ printer: null, width: DEMO_PAPER.width, copies: 1, preview: previewEscpos(r.render(DEMO_PAPER)) });
  }
  return { skipPreview: !r.demo && r.skipPreview, items };
}

// Mandar un informe de caja a la impresora de tickets. Devuelve los trabajos.
export async function enqueueCashReport(rep: CashReport): Promise<string[]> {
  const r = await cashReportPrints(rep);
  if (!r || !r.prints.length) return [];
  const jobs = await prisma.printJob.createManyAndReturn({
    data: r.prints.map((x) => ({ tenantId: r.tenantId, kind: "CLOSING" as PrintKind, printerId: x.printer.id, host: x.printer.host, port: x.printer.port, data: Buffer.from(x.data) })),
    select: { id: true },
  });
  return jobs.map((j) => j.id);
}

// Al cerrar: el día (Z) o el turno (X). Devuelven en cuántas impresoras sale.
export async function enqueueClosing(sessionId: string, detailed = false): Promise<number> {
  return (await enqueueCashReport({ sessionId, detailed })).length;
}
export async function enqueueShift(shiftId: string): Promise<number> {
  return (await enqueueCashReport({ shiftId })).length;
}

// Informe X sin cerrar el turno: las ventas y el efectivo esperado hasta ahora.
export async function enqueuePartialClosing(
  s: { tenantId: string; storeId: string; openedAt: Date; openedByName: string | null; openingFloatCents: number },
  fig: ClosingSummary & { expectedCashCents: number },
  byName: string | null
): Promise<number> {
  const r = await receiptPrinters(s.tenantId, s.storeId);
  if (!r || !r.printers.length) return 0;
  const data = {
    openedAt: s.openedAt,
    closedAt: new Date(),
    openedByName: s.openedByName,
    closedByName: byName,
    openingFloatCents: s.openingFloatCents,
    countedCashCents: null,
    expectedCashCents: fig.expectedCashCents,
    differenceCents: null,
    summary: fig,
    notes: null,
    partial: true,
    storeName: r.storeName,
    tenantName: r.tenantName,
    tz: r.tz,
  };
  await prisma.printJob.createMany({ data: r.printers.map((p) => ({ tenantId: s.tenantId, kind: "CLOSING" as PrintKind, printerId: p.id, host: p.host, port: p.port, data: Buffer.from(renderClosing(data, p)) })) });
  return r.printers.length;
}

// Pedidos programados que ya tienen que empezar a prepararse: su comanda sale
// ahora. Se llama cada vez que el agente de impresión, la pantalla de cocina o
// el panel preguntan (cada pocos segundos), así que no hace falta un cron.
// Cada pedido se marca antes de imprimir: dos llamadas a la vez no lo duplican.
export async function releaseScheduledKitchen(tenantId: string): Promise<number> {
  try {
    const due = await prisma.order.findMany({
      where: { tenantId, kitchenAt: { lte: new Date() }, kitchenPrintedAt: null, status: { in: ["CREATED", "ACCEPTED", "PREPARING"] } },
      select: { id: true, tenant: { select: { settings: true } } },
      take: 20,
    });
    let n = 0;
    for (const o of due) {
      const r = await prisma.order.updateMany({ where: { id: o.id, kitchenPrintedAt: null }, data: { kitchenPrintedAt: new Date() } });
      if (!r.count) continue;
      if (readPrinting(o.tenant.settings).autoKitchen) n += await enqueueOrderPrints(o.id, ["KITCHEN"]);
    }
    return n;
  } catch (err) {
    console.error("[releaseScheduledKitchen]", err instanceof Error ? err.message : err);
    return 0;
  }
}
