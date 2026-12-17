import { Prisma } from "@prisma/client";
import { addDays, startOfDayIn } from "./time";

type HistoryInput = {
  tenantId: string;
  storeId: string | null;
  timeZone: string;
  date: string | null;
  search: string;
  page: number;
  pageSize: number;
};

type DocumentRow = {
  id: string;
  orderId: string;
  invoiceType: string;
  saleTicket: boolean;
  numSerie: string;
  issueDate: string | null;
  totalCents: number;
  aeatStatus: string | null;
  recipientName: string | null;
  recipientNif: string | null;
  orderNumber: number | null;
  sortedAt: Date;
};

export function allInvoiceHistoryQuery({ tenantId, storeId, timeZone, date, search, page, pageSize }: HistoryInput) {
  const validDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && addDays(date, 0) === date ? date : null;
  const amount = search.replace(/\s|€/g, "").replace(",", ".");
  const cents = /^-?\d{1,7}(\.\d{1,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : null;
  const orderNumber = /^#?\d{1,9}$/.test(search) ? Number(search.replace(/^#/, "")) : null;
  const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
  const orderSearch = orderNumber == null ? Prisma.empty : Prisma.sql`OR o."orderNumber" = ${orderNumber}`;
  const saleAmount = cents == null ? Prisma.empty : Prisma.sql`OR o."totalCents" = ${cents}`;
  const invoiceAmount = cents == null ? Prisma.empty : Prisma.sql`OR i."totalCents" = ${cents}`;
  const saleDate = validDate
    ? Prisma.sql`AND COALESCE(o."paidAt", o."createdAt") >= ${startOfDayIn(timeZone, validDate)} AND COALESCE(o."paidAt", o."createdAt") < ${startOfDayIn(timeZone, addDays(validDate, 1))}`
    : Prisma.empty;
  const invoiceDate = validDate ? Prisma.sql`AND i."issueDate" = ${validDate.split("-").reverse().join("-")}` : Prisma.empty;

  // Un ticket de venta sin F2 propio se lista junto a los documentos emitidos.
  // Paginamos la unión, no cada origen por separado. El total se devuelve incluso fuera de rango.
  return Prisma.sql`
    WITH documents AS (
      SELECT i.id, i."orderId", i."invoiceType", false AS "saleTicket", i."numSerie", i."issueDate",
             i."totalCents", i."aeatStatus", i."recipientName", i."recipientNif", o."orderNumber",
             i."createdAt" AS "sortedAt"
      FROM "Invoice" i
      JOIN "Order" o ON o.id = i."orderId" AND o."tenantId" = i."tenantId"
      WHERE i."tenantId" = ${tenantId}
        ${storeId ? Prisma.sql`AND i."storeId" = ${storeId} AND o."storeId" = ${storeId}` : Prisma.empty}
        ${invoiceDate}
        ${search ? Prisma.sql`AND (
          i."numSerie" ILIKE ${pattern} OR i."recipientName" ILIKE ${pattern} OR i."recipientNif" ILIKE ${pattern}
          OR o."customerName" ILIKE ${pattern} ${orderSearch} ${invoiceAmount}
        )` : Prisma.empty}
      UNION ALL
      SELECT o.id, o.id AS "orderId", 'F2', true,
             COALESCE('#' || o."orderNumber"::text, 'Ticket de venta'), NULL,
             o."totalCents", NULL, NULL, NULL, o."orderNumber",
             COALESCE(o."paidAt", o."createdAt")
      FROM "Order" o
      WHERE o."tenantId" = ${tenantId}
        ${storeId ? Prisma.sql`AND o."storeId" = ${storeId}` : Prisma.empty}
        AND (o."paidAt" IS NOT NULL OR o."paymentStatus" = 'PAID')
        AND NOT EXISTS (
          SELECT 1 FROM "Invoice" original
          WHERE original."tenantId" = o."tenantId" AND original."orderId" = o.id
            AND original."storeId" = o."storeId" AND original."invoiceType" = 'F2'
        )
        ${saleDate}
        ${search ? Prisma.sql`AND (o."customerName" ILIKE ${pattern} ${orderSearch} ${saleAmount})` : Prisma.empty}
    )
    SELECT counts.total, results.*
    FROM (SELECT COUNT(*)::int AS total FROM documents) counts
    LEFT JOIN (
      SELECT * FROM documents ORDER BY "sortedAt" DESC, id DESC
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    ) results ON TRUE
    ORDER BY results."sortedAt" DESC NULLS LAST, results.id DESC
  `;
}

export type RawInvoiceHistoryRow = { total: number } & (DocumentRow | { id: null });

export function formatAllInvoiceHistory(rows: RawInvoiceHistoryRow[], timeZone: string) {
  const dateLabel = new Intl.DateTimeFormat("es-ES", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" });
  return {
    total: rows[0]?.total ?? 0,
    recent: rows.flatMap(row => {
      if (row.id === null) return [];
      const { total: _total, sortedAt, orderNumber, issueDate, ...details } = row;
      return [{ ...details, issueDate: issueDate ?? dateLabel.format(sortedAt), order: { orderNumber } }];
    }),
  };
}
