import { createHash, createHmac } from "node:crypto";
import { prisma } from "@/app/lib/prisma";
import { accessOf, canManageTenant } from "@/app/lib/roles";

export const CASH_TERMINAL_COOKIE = "cash_terminal";
export const CASH_TERMINAL_DAYS = 30;
export const CASH_IDLE_MS = 5 * 60_000;
export const CASH_PIN = /^\d{4}$/;
export const EXISTING_CASH_PIN = /^(?:\d{4}|\d{6})$/;

export function terminalTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function pinSecret(userId: string, pin: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) throw new Error("SESSION_SECRET no configurado");
  return createHmac("sha256", secret).update(`cash-pin:${userId}:${pin}`).digest("hex");
}

export async function terminalEnabled(terminal: { tenantId: string; storeId: string; managerId: string }) {
  const [manager, store] = await Promise.all([
    prisma.user.findFirst({ where: { id: terminal.managerId, tenantId: terminal.tenantId, active: true }, select: { role: true } }),
    prisma.store.findFirst({ where: { id: terminal.storeId, tenantId: terminal.tenantId, active: true }, select: { id: true } }),
  ]);
  return Boolean(store && manager && canManageTenant(manager.role));
}

export function canUseCashPin(user: Parameters<typeof accessOf>[0] & { active: boolean; storeId: string | null; cashPinHash: string | null }, storeId: string) {
  return user.active && user.role === "STORE_MANAGER" && Boolean(user.cashPinHash) &&
    (!user.storeId || user.storeId === storeId) ;
}
