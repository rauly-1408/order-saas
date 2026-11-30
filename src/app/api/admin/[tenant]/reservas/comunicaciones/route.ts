import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { reservationsAuth } from "@/app/lib/reservationsApi";
import { canManageTenant } from "@/app/lib/roles";
import { emailConfigured } from "@/app/lib/email";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const a = await reservationsAuth(req, (await params).tenant);
  if ("error" in a) return a.error;
  if (!canManageTenant(a.session.role) || a.session.terminalId) {
    return NextResponse.json({ error: "Prohibido" }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  }
  const rows = await prisma.reservationCommunication.findMany({
    where: { tenantId: a.tenant.id, ...(a.session.storeId ? { storeId: a.session.storeId } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
    select: { id: true, event: true, channel: true, status: true, createdAt: true },
  });
  return NextResponse.json({ rows, emailConfigured: emailConfigured() }, { headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
