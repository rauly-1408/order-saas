import { describe, expect, it } from "vitest";
import { readReservationSettings } from "../reservations";

describe("NORA Connect reservation preferences", () => {
  it("preserves existing email behavior for legacy settings", () => {
    expect(readReservationSettings({})).toMatchObject({
      confirmationEmail: true, cancellationEmail: true, waitlistEmail: true,
      remindEmail: true, notifyEmail: true,
    });
  });
  it("keeps customer and staff preferences independent", () => {
    expect(readReservationSettings({ reservations: {
      confirmationEmail: false, cancellationEmail: false, waitlistEmail: false,
      remindEmail: false, notifyEmail: true, waitlist: true,
    }})).toMatchObject({
      confirmationEmail: false, cancellationEmail: false, waitlistEmail: false,
      remindEmail: false, notifyEmail: true, waitlist: true,
    });
  });
});
