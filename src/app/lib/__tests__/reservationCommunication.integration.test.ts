import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/app/lib/prisma";
import { sendEmail } from "@/app/lib/email";
import { sendReservationEmail } from "@/app/lib/reservationCommunication";

vi.mock("@/app/lib/email", () => ({ sendEmail: vi.fn() }));

const enabled = process.env.CONNECT_TEST_DATABASE === "1" &&
  URL.canParse(process.env.DATABASE_URL ?? "") &&
  new URL(process.env.DATABASE_URL!).hostname === "127.0.0.1" &&
  new URL(process.env.DATABASE_URL!).searchParams.get("schema") === "connect_local";

describe.skipIf(!enabled)("Connect email dispatch", () => {
  const tenantId = randomUUID();
  const scope = { tenantId, storeId: "test-store", id: "test-reservation", startsAt: new Date("2026-12-01T10:00:00Z") };
  const msg = { to: "test@example.invalid", subject: "Prueba", html: "", text: "" };

  afterEach(async () => {
    await prisma.reservationCommunication.deleteMany({ where: { tenantId } });
    vi.resetAllMocks();
  });

  it("only calls the provider once for concurrent requests and subsequent repeats", async () => {
    vi.mocked(sendEmail).mockResolvedValue(true);
    await Promise.all(Array.from({ length: 8 }, () => sendReservationEmail(scope, "created", msg)));
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(await sendReservationEmail(scope, "created", msg)).toBe(true);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("reuses the provider key for an eligible retry", async () => {
    vi.mocked(sendEmail).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await sendReservationEmail(scope, "reminder", msg)).toBe(false);
    expect(await sendReservationEmail(scope, "reminder", msg)).toBe(false);
    await prisma.reservationCommunication.updateMany({
      where: { tenantId },
      data: { updatedAt: new Date(Date.now() - 61_000) },
    });
    expect(await sendReservationEmail(scope, "reminder", msg)).toBe(true);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(vi.mocked(sendEmail).mock.calls[0][1]).toBe(vi.mocked(sendEmail).mock.calls[1][1]);
  });
  it("uses separate keys per location and cancellation", async () => {
    vi.mocked(sendEmail).mockResolvedValue(true);
    const first = { ...scope, cancelledAt: new Date("2026-11-29T10:00:00Z") };
    const second = { ...scope, cancelledAt: new Date("2026-11-30T10:00:00Z") };
    await sendReservationEmail(first, "cancelled", msg);
    await sendReservationEmail(second, "cancelled", msg);
    await sendReservationEmail({ ...second, storeId: "another-store" }, "cancelled", msg);
    const keys = vi.mocked(sendEmail).mock.calls.map(([, key]) => key);
    expect(new Set(keys).size).toBe(3);
  });

});
