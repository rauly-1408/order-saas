import { describe, expect, it } from "vitest";
import { storefrontMode } from "../storefrontMode";

describe("carta en el local", () => {
  it("abre en modo consulta con recogida y reparto apagados", () => {
    expect(storefrontMode({ takeawayEnabled: false, deliveryEnabled: false })).toEqual({
      menuOnly: true, hasPickup: false, hasDelivery: false,
    });
  });
  it("mantiene el QR de solo lectura al activar pedidos o plataformas", () => {
    expect(storefrontMode({ takeawayEnabled: true, deliveryEnabled: true }, 3, true)).toEqual({
      menuOnly: true, hasPickup: false, hasDelivery: false,
    });
  });
  it("mantiene los canales online fuera del enlace QR", () => {
    expect(storefrontMode({ takeawayEnabled: true, deliveryEnabled: false })).toEqual({
      menuOnly: false, hasPickup: true, hasDelivery: false,
    });
    expect(storefrontMode({ takeawayEnabled: false, deliveryEnabled: false }, 1)).toEqual({
      menuOnly: false, hasPickup: false, hasDelivery: true,
    });
  });
});
