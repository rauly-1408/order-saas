import type { Prisma } from "@prisma/client";
import { readPosGrouping, type PosGrouping } from "./posCategoryGroups";

// Bloquea la fila mientras se crea un grupo o cambia una asignación. Solo se
// actualiza nuestra clave de settings: no reescribir impresoras, pagos, etc.
export async function lockPosGrouping(tx: Prisma.TransactionClient, tenantId: string): Promise<PosGrouping> {
  const rows = await tx.$queryRaw<{ settings: unknown }[]>`SELECT "settings" FROM "Tenant" WHERE "id" = ${tenantId} FOR UPDATE`;
  return readPosGrouping(rows[0]?.settings);
}

export async function savePosGrouping(tx: Prisma.TransactionClient, tenantId: string, grouping: PosGrouping) {
  const value = JSON.stringify({ ...grouping, groups: grouping.groups.filter((g) => g.id !== "food" && g.id !== "drinks") });
  await tx.$executeRaw`UPDATE "Tenant" SET "settings" = jsonb_set("settings"::jsonb, '{posCategoryGroups}', ${value}::jsonb, true), "updatedAt" = NOW() WHERE "id" = ${tenantId}`;
}
