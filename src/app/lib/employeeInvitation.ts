import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";

export function createEmployeeInvitation() {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    employeeInviteHash: hashToken(token),
    employeeInviteExpiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
  };
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function employeeInvitationWhere(tenant: string, token: unknown): Prisma.UserWhereInput | null {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return {
    employeeInviteHash: hashToken(token),
    employeeInviteExpiresAt: { gt: new Date() },
    active: true,
    role: "STORE_MANAGER",
    email: null,
    tenant: { slug: tenant },
  };
}
