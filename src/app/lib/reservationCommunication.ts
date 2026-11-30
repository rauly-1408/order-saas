import { createHash } from "node:crypto";
import { prisma } from "@/app/lib/prisma";
import { sendEmail } from "@/app/lib/email";

type Scope = { tenantId: string; storeId: string; id: string; startsAt: Date; cancelledAt?: Date | null };
type Event = "created" | "confirmed" | "cancelled" | "waitlist_joined" | "waitlist_available" | "reminder" | "staff_created" | "staff_cancelled";

const CLAIM_TIMEOUT_MS = 60_000;
// Resend retains idempotency keys for 24 hours. Never retry beyond that window.
const RETRY_WINDOW_MS = 20 * 60 * 60_000;
const MAX_ATTEMPTS = 3;

export async function sendReservationEmail(r: Scope, event: Event, msg: Parameters<typeof sendEmail>[0]): Promise<boolean> {
  const scheduledEvent = event === "reminder" || event === "waitlist_available";
  const cancellation = event === "cancelled" || event === "staff_cancelled";
  const version = scheduledEvent ? r.startsAt : cancellation ? r.cancelledAt : null;
  const identity = [r.tenantId, r.storeId, r.id, event, version?.toISOString() ?? null];
  const dispatchKey = createHash("sha256").update(JSON.stringify(identity)).digest("hex");
  const scope = { tenantId: r.tenantId, storeId: r.storeId, reservationId: r.id, event };
  await prisma.reservationCommunication.createMany({
    data: { ...scope, dispatchKey, status: "PENDING" },
    skipDuplicates: true,
  });

  const claimedAt = new Date();
  const now = claimedAt.getTime();
  const claim = await prisma.reservationCommunication.updateMany({
    where: {
      ...scope,
      dispatchKey,
      attempts: { lt: MAX_ATTEMPTS },
      OR: [
        { status: "PENDING" },
        {
          status: { in: ["ATTEMPTING", "FAILED_OR_UNKNOWN"] },
          createdAt: { gt: new Date(now - RETRY_WINDOW_MS) },
          updatedAt: { lt: new Date(now - CLAIM_TIMEOUT_MS) },
        },
      ],
    },
    data: { status: "ATTEMPTING", attempts: { increment: 1 }, updatedAt: claimedAt },
  });
  if (!claim.count) {
    const existing = await prisma.reservationCommunication.findUnique({
      where: { dispatchKey },
      select: { status: true },
    });
    return existing?.status === "ACCEPTED";
  }

  const accepted = await sendEmail(msg, dispatchKey);
  await prisma.reservationCommunication.updateMany({
    where: { dispatchKey, status: "ATTEMPTING", updatedAt: claimedAt },
    data: { status: accepted ? "ACCEPTED" : "FAILED_OR_UNKNOWN" },
  });
  return accepted;
}
