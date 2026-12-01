import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/app/lib/prisma";
import { sendEmail } from "@/app/lib/email";
import { sendPendingReservationEmails } from "@/app/lib/reservationsDb";
import { drainReservationEmailJobs, enqueueReservationEmail } from "@/app/lib/reservationEmailOutbox";

vi.mock("@/app/lib/email", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/app/lib/email")>(),
  emailConfigured: () => true,
  sendEmail: vi.fn(async () => true),
}));

const url = process.env.DATABASE_URL ?? "";
const enabled = process.env.CONNECT_TEST_DATABASE === "1" && URL.canParse(url) &&
  new URL(url).hostname === "127.0.0.1" &&
  new URL(url).searchParams.get("schema") === "connect_local";

describe.skipIf(!enabled)("Reservation email outbox", () => {
  const scope = { tenantId: randomUUID(), storeId: randomUUID(), id: randomUUID() };
  const filter = { reservationId: scope.id, event: "created" as const };
  const where = { tenantId: scope.tenantId, reservationId: scope.id };

  afterEach(async () => {
    await prisma.reservationEmailJob.deleteMany({ where });
  });

  it("rolls back the job with the originating transaction", async () => {
    await expect(prisma.$transaction(async (tx) => {
      await enqueueReservationEmail(tx, scope, "created", new Date());
      throw new Error("rollback");
    })).rejects.toThrow("rollback");
    expect(await prisma.reservationEmailJob.count({ where })).toBe(0);
  });

  it("deduplicates inserts and claims under concurrent delivery", async () => {
    const version = new Date();
    await Promise.all(Array.from({ length: 4 }, () =>
      prisma.$transaction(tx => enqueueReservationEmail(tx, scope, "created", version, "en"))));
    expect(await prisma.reservationEmailJob.count({ where })).toBe(1);
    const deliver = vi.fn(async () => "ACCEPTED" as const);
    await Promise.all(Array.from({ length: 4 }, () => drainReservationEmailJobs(deliver, filter)));
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledWith(expect.objectContaining({ language: "en", tenantId: scope.tenantId, storeId: scope.storeId }));
    const saved = await prisma.reservationEmailJob.findFirstOrThrow({ where });
    expect(saved).toMatchObject({ status: "ACCEPTED", attempts: 1 });
  });

  it("retries at the next due time and stops after the attempt limit", async () => {
    await prisma.$transaction(tx => enqueueReservationEmail(tx, scope, "created", new Date()));
    const deliver = vi.fn(async () => "FAILED" as const);
    await drainReservationEmailJobs(deliver, filter);
    await drainReservationEmailJobs(deliver, filter);
    expect(deliver).toHaveBeenCalledTimes(1);
    for (let index = 0; index < 3; index++) {
      await prisma.reservationEmailJob.updateMany({ where, data: { nextAttemptAt: new Date(0) } });
      await drainReservationEmailJobs(deliver, filter);
    }
    expect(deliver).toHaveBeenCalledTimes(3);
    const saved = await prisma.reservationEmailJob.findFirstOrThrow({ where });
    expect(saved).toMatchObject({ status: "FAILED", attempts: 3 });
  });

  it("rechecks the reservation and suppresses a superseded cancellation", async () => {
    const tenant = await prisma.tenant.create({ data: { slug: randomUUID(), name: "Prueba de Connect" } });
    try {
      const store = await prisma.store.create({ data: { tenantId: tenant.id, name: "Local ficticio" } });
      const version = new Date();
      const reservation = await prisma.reservation.create({ data: {
        tenantId: tenant.id, storeId: store.id, code: randomUUID(), startsAt: new Date(Date.now() + 3_600_000),
        guests: 2, name: "Cliente ficticio", phone: "", email: "reservation@example.invalid",
        status: "CONFIRMED",
      } });
      await prisma.$transaction(tx => enqueueReservationEmail(tx, reservation, "cancelled", version));
      await sendPendingReservationEmails({ reservationId: reservation.id, event: "cancelled" });
      expect(sendEmail).not.toHaveBeenCalled();
      expect(await prisma.reservationEmailJob.findFirstOrThrow({ where: { reservationId: reservation.id } })).toMatchObject({ status: "SKIPPED" });

      await prisma.$transaction(tx => enqueueReservationEmail(tx, reservation, "confirmed", version));
      await sendPendingReservationEmails({ reservationId: reservation.id, event: "confirmed" });
      expect(sendEmail).toHaveBeenCalledOnce();
      expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: reservation.email }), expect.any(String));
    } finally {
      await prisma.reservationCommunication.deleteMany({ where: { tenantId: tenant.id } });
      await prisma.reservationEmailJob.deleteMany({ where: { tenantId: tenant.id } });
      await prisma.store.deleteMany({ where: { tenantId: tenant.id } });
      await prisma.tenant.delete({ where: { id: tenant.id } });
    }
  });

});
