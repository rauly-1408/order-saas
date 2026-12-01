import type { Prisma } from "@prisma/client";
import { prisma } from "@/app/lib/prisma";
import { emailConfigured } from "@/app/lib/email";

export type ReservationEmailEvent = "created" | "confirmed" | "cancelled";
type Scope = { tenantId: string; storeId: string; id: string };
type Job = { tenantId: string; storeId: string; reservationId: string; event: string; version: Date; language: string };
type Outcome = "ACCEPTED" | "SKIPPED" | "FAILED";

const RETRY_DELAY = 5 * 60_000;
const LEASE = 2 * 60_000;
const MAX_ATTEMPTS = 3;
const MAX_AGE = 36 * 3_600_000;

export async function enqueueReservationEmail(tx: Prisma.TransactionClient, r: Scope, event: ReservationEmailEvent, version: Date, language: "es" | "en" = "es") {
  if (!emailConfigured()) return;
  await tx.reservationEmailJob.createMany({
    data: { tenantId: r.tenantId, storeId: r.storeId, reservationId: r.id, event, version, language },
    skipDuplicates: true,
  });
}

export async function drainReservationEmailJobs(deliver: (job: Job) => Promise<Outcome>, filter?: { reservationId: string; event: ReservationEmailEvent }) {
  if (!emailConfigured()) return 0;
  const now = new Date();
  const after = new Date(now.getTime() - MAX_AGE);
  const due = { status: { in: ["PENDING", "CLAIMED"] }, nextAttemptAt: { lte: now } };
  if (!filter) {
    await prisma.reservationEmailJob.updateMany({
      where: { ...due, OR: [{ createdAt: { lt: after } }, { attempts: { gte: MAX_ATTEMPTS } }] },
      data: { status: "EXPIRED" },
    });
  }
  const eligible = { ...due, ...filter, createdAt: { gte: after }, attempts: { lt: MAX_ATTEMPTS } };
  const jobs = await prisma.reservationEmailJob.findMany({
    where: eligible,
    orderBy: { nextAttemptAt: "asc" },
    take: filter ? 2 : 4,
  });

  let count = 0;
  for (const job of jobs) {
    const leaseUntil = new Date(Date.now() + LEASE);
    const claim = await prisma.reservationEmailJob.updateMany({
      where: { ...eligible, id: job.id, attempts: job.attempts },
      data: { status: "CLAIMED", nextAttemptAt: leaseUntil, attempts: { increment: 1 } },
    });
    if (!claim.count) continue;

    const outcome = await deliver(job).catch((err: unknown) => {
      console.error("[reservation email outbox]", err instanceof Error ? err.name : "UnknownError");
      return "FAILED" as const;
    });
    const retry = outcome === "FAILED" && job.attempts + 1 < MAX_ATTEMPTS;
    await prisma.reservationEmailJob.updateMany({
      where: { id: job.id, status: "CLAIMED", nextAttemptAt: leaseUntil, attempts: job.attempts + 1 },
      data: { status: retry ? "PENDING" : outcome, nextAttemptAt: new Date(Date.now() + RETRY_DELAY) },
    });
    if (outcome === "ACCEPTED") count++;
  }
  return count;
}
