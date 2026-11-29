import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, getSessionFromRequest } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const session = await getSessionFromRequest(request);
  if (session?.terminalId && session.terminalNonce) {
    await prisma.cashTerminal.updateMany({
      where: { id: session.terminalId, sessionNonce: session.terminalNonce },
      data: { currentUserId: null, sessionNonce: null, idleUntil: null },
    });
  }
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
