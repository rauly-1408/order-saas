import { describe, expect, it, vi } from "vitest";
import { createEmployeeInvitation, employeeInvitationWhere } from "../employeeInvitation";

describe("invitaciones de empleados", () => {
  it("limita el canje a un empleado activo y sin cuenta del restaurante correcto", () => {
    const invitation = createEmployeeInvitation();
    expect(invitation.employeeInviteHash).not.toContain(invitation.token);
    expect(employeeInvitationWhere("estafeten", invitation.token)).toMatchObject({
      tenant: { slug: "estafeten" },
      employeeInviteHash: invitation.employeeInviteHash,
      employeeInviteExpiresAt: { gt: expect.any(Date) },
      active: true,
      role: "STORE_MANAGER",
      email: null,
    });
    expect(employeeInvitationWhere("estafeten", "1234")).toBeNull();
  });

  it("genera enlaces distintos y los hace caducar a las 48 horas", () => {
    vi.useFakeTimers();
    try {
      const now = new Date("2026-12-11T09:00:00Z");
      vi.setSystemTime(now);
      const first = createEmployeeInvitation();
      const second = createEmployeeInvitation();
      expect(first.employeeInviteHash).not.toBe(second.employeeInviteHash);
      expect(first.employeeInviteExpiresAt.toISOString()).toBe("2026-12-13T09:00:00.000Z");
    } finally {
      vi.useRealTimers();
    }
  });
});
