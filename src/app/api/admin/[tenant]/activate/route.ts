import { employeeInvitationWhere } from "@/app/lib/employeeInvitation";
import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { CASH_PIN, pinSecret } from "@/app/lib/cashTerminal";
import { hashPassword } from "@/app/lib/password";
import { prisma } from "@/app/lib/prisma";
import { rateLimit } from "@/app/lib/rateLimit";

const unavailable = () => NextResponse.json({ error: "El enlace ha caducado o ya se usó. Pide otra invitación si todavía no tienes cuenta." }, { status: 410 });

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const limited = await rateLimit(req, "employee-activation", 10, 15 * 60);
  if (limited) return limited;
  const { tenant } = await params;
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const { token, password, pin } = body ?? {};
  const where = employeeInvitationWhere(tenant, token);
  if (!where) return unavailable();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ||
      typeof password !== "string" || password.length < 10 || password.length > 128 ||
      typeof pin !== "string" || !CASH_PIN.test(pin)) {
    return NextResponse.json({ error: "Revisa el correo, la contraseña (10 a 128 caracteres) y el PIN de cuatro cifras." }, { status: 400 });
  }

  const employee = await prisma.user.findFirst({ where, select: { id: true } });
  if (!employee) return unavailable();

  try {
    const [passwordHash, cashPinHash] = await Promise.all([hashPassword(password), hashPassword(pinSecret(employee.id, pin))]);
    const now = new Date();
    const result = await prisma.user.updateMany({
      where: { ...where, id: employee.id, employeeInviteExpiresAt: { gt: now } },
      data: {
        email,
        password: passwordHash,
        passwordChangedAt: now,
        cashPinHash,
        cashPinChangedAt: now,
        cashPinAttempts: 0,
        cashPinRetryAt: null,
        employeeInviteHash: null,
        employeeInviteExpiresAt: null,
      },
    });
    if (!result.count) return unavailable();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Ese correo ya tiene una cuenta. Usa otro correo o consulta con tu responsable." }, { status: 409 });
    }
    throw error;
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
