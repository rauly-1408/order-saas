import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { getSessionFromRequest } from "@/app/lib/auth";
import { hashPassword, verifyPassword } from "@/app/lib/password";
import { CASH_PIN, pinSecret } from "@/app/lib/cashTerminal";
import { rateLimit } from "@/app/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PUT { current, next } → cambiar mi contraseña (cualquier usuario del panel).
export async function PUT(req: NextRequest) {
  const limited = await rateLimit(req, "password-change", 5, 15 * 60);
  if (limited) return limited;
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { current, next, pin } = (await req.json().catch(() => ({}))) as { current?: string; next?: string; pin?: string };
  if (pin === undefined && (typeof next !== "string" || next.length < 10)) return NextResponse.json({ error: "La nueva contraseña necesita al menos 10 caracteres" }, { status: 400 });
  const user = await prisma.user.findUnique({ where: { id: session.userId } });
  if (!user || typeof current !== "string" || !(await verifyPassword(current, user.password))) {
    return NextResponse.json({ error: "La contraseña actual no es correcta" }, { status: 400 });
  }
  if (pin !== undefined) {
    if (user.role !== "STORE_MANAGER" || typeof pin !== "string" || !CASH_PIN.test(pin)) {
      return NextResponse.json({ error: "El PIN debe tener cuatro cifras." }, { status: 400 });
    }
    const cashPinHash = await hashPassword(pinSecret(user.id, pin));
    const updated = await prisma.user.updateMany({
      where: { id: user.id, role: "STORE_MANAGER", active: true, password: user.password },
      data: { cashPinHash, cashPinChangedAt: new Date(), cashPinAttempts: 0, cashPinRetryAt: null },
    });
    if (!updated.count) return NextResponse.json({ error: "La cuenta se ha actualizado. Inténtalo de nuevo." }, { status: 409 });
  } else if (typeof next === "string") {
    await prisma.user.update({ where: { id: user.id }, data: { password: await hashPassword(next) } });
  }
  return NextResponse.json({ ok: true });
}
