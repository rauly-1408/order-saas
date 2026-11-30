import { prisma } from "@/app/lib/prisma";
import { sendEmail } from "@/app/lib/email";

type Scope = { tenantId: string; storeId: string; id: string };
type Event = "created" | "confirmed" | "cancelled" | "waitlist_joined" | "waitlist_available" | "reminder" | "staff_created" | "staff_cancelled";

export async function sendReservationEmail(r: Scope, event: Event, msg: Parameters<typeof sendEmail>[0]): Promise<boolean> {
  // History is best effort; a database logging failure must not suppress existing operational emails.
  const attempt = await prisma.reservationCommunication.create({
    data: { tenantId: r.tenantId, storeId: r.storeId, reservationId: r.id, event, status: "ATTEMPTING" },
    select: { id: true },
  }).catch(() => { console.error("[connect] could not record attempt"); return null; });
  const accepted = await sendEmail(msg);
  if (attempt) {
    await prisma.reservationCommunication.update({
      where: { id: attempt.id },
      data: { status: accepted ? "ACCEPTED" : "FAILED_OR_UNKNOWN" },
    }).catch(() => console.error("[connect] could not record outcome"));
  }
  return accepted;
}
