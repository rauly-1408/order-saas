import type { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import type { SessionPayload } from "@/app/lib/session";

export function employeeOperation(session: SessionPayload, tenantId: string, storeId: string | null, action: string, targetId?: string | null, db: Pick<Prisma.TransactionClient, "employeeOperation"> = prisma) {
  return db.employeeOperation.create({
    data: { employeeId: session.userId, tenantId, storeId, action, targetId },
  });
}
