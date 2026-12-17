import { describe, expect, it } from "vitest";
import { getTenantSettings, SYSTEM_DEFAULT_SETTINGS } from "./tenantConfig";

describe("ajustes públicos de la carta", () => {
  it("proyecta solo campos públicos; no serializa ajustes privados o desconocidos", () => {
    const settings = getTenantSettings({
      deliveryEnabled: false, takeawayEnabled: true, deliveryFeeCents: 0, phone: "600 000 000",
      printing: { agentToken: "fixture-private", printers: [{ host: "fixture-private-lan" }] },
      costs: { fixedCosts: [] }, verifactu: { enabled: false }, future: { credentials: "fixture-private" },
    });

    expect(settings).toStrictEqual({
      ...SYSTEM_DEFAULT_SETTINGS, deliveryEnabled: false, takeawayEnabled: true,
      deliveryFeeCents: 0, phone: "600 000 000",
    });
    expect(JSON.stringify(settings)).not.toContain("fixture-private");
  });

  it("descarta valores estructurados o inválidos dentro de un campo público", () => {
    expect(getTenantSettings({ phone: { secret: "fixture-private" }, deliveryFeeCents: "250",
      deliveryEnabled: null, takeawayEnabled: "false", estimatedPickupMinutes: Infinity, currency: [] }))
      .toStrictEqual(SYSTEM_DEFAULT_SETTINGS);
    expect(getTenantSettings(null)).toStrictEqual(SYSTEM_DEFAULT_SETTINGS);
  });
});
