import { getSession, requireAreaPage } from "@/app/lib/auth";
import { canManageTenant } from "@/app/lib/roles";
import { cookies } from "next/headers";
import { CASH_TERMINAL_COOKIE, terminalTokenHash } from "@/app/lib/cashTerminal";
import { prisma } from "@/app/lib/prisma";
import { listStores } from "@/app/lib/stores";
import CajaPanel from "./CajaPanel";
import CashTerminalControls from "./CashTerminalControls";

// Caja: el dinero (abrir, cerrar, entradas y salidas, lo vendido hoy). Los
// pedidos se toman con «＋ Nuevo pedido» (aquí o en Pedidos). La usan el
// gerente, el encargado y la caja (lib/roles.ts). Ver docs/CAJA.md
export default async function CajaPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const access = await requireAreaPage(tenant, "caja");
  const [session, jar] = await Promise.all([getSession(), cookies()]);
  const seesTakings = Boolean(session?.seesTakings);
  const managerTenant = session?.role === "TENANT_ADMIN" ? session.tenantId : null;
  const token = jar.get(CASH_TERMINAL_COOKIE)?.value;
  const [operator, stores, registered] = await Promise.all([
    session?.terminalId ? prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } }) : null,
    managerTenant ? listStores(managerTenant, { activeOnly: true }) : [],
    managerTenant && token ? prisma.cashTerminal.findFirst({ where: { tenantId: managerTenant, tokenHash: terminalTokenHash(token), expiresAt: { gt: new Date() } }, select: { id: true } }) : null,
  ]);
  return (
    <>
      <CashTerminalControls tenant={tenant} operator={session?.terminalId ? operator?.name || session.email.split("@")[0] : undefined} stores={stores} registered={Boolean(registered)} />
      <CajaPanel tenant={tenant} canSeeTakings={seesTakings} newOrder={{ canSeeTakings: seesTakings, canDiscount: canManageTenant(session?.role ?? ""), canCounter: true, canPhone: access.pedidos }} />
    </>
  );
}
