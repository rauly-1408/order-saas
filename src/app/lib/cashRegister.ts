import type { Prisma } from "@prisma/client";

export async function lockCashStore(tx: Prisma.TransactionClient, storeId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"caja:" + storeId}))`;
}

export const cashScope = (tenantId: string, storeId: string, registerId: string | null) => ({ tenantId, storeId, registerId });

export async function cashSessionForPayment(tx: Prisma.TransactionClient, tenantId: string, storeId: string, registerId: string | null = null) {
  await lockCashStore(tx, storeId);
  return tx.cashSession.findFirst({ where: { ...cashScope(tenantId, storeId, registerId), closedAt: null }, orderBy: { openedAt: "desc" }, select: { id: true } });
}

export class CashClosedError extends Error {
  constructor() { super("Abre la caja seleccionada antes de cobrar."); }
}
