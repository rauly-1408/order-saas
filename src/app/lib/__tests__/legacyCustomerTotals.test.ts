import { describe, expect, it } from "vitest";
import { combinedCustomerTotals, lastCustomerSummary } from "../legacyCustomerTotals";

describe("histórico del cliente", () => {
  const current = { ordersCount: 1, totalSpentCents: 1500, lastOrderAt: new Date("2026-12-01T18:00:00Z") };
  const last = lastCustomerSummary({ source: "Last.app", orders: 3, spentCents: 4200, lastOrderDate: "2026-11-25" });

  it("suma pedidos e importes de ambas plataformas y conserva la fecha más reciente", () => {
    expect(combinedCustomerTotals(current, last)).toEqual({
      ordersCount: 4, totalSpentCents: 5700, lastOrderAt: current.lastOrderAt,
    });
  });

  it("cuenta el historial en fichas que aún no tienen pedidos de Norapp", () => {
    expect(combinedCustomerTotals({ ordersCount: 0, totalSpentCents: 0, lastOrderAt: null }, last)).toEqual({
      ordersCount: 3, totalSpentCents: 4200, lastOrderAt: new Date("2026-11-25T12:00:00Z"),
    });
  });

  it("conserva los totales si el resumen no pertenece a Last.app", () => {
    expect(combinedCustomerTotals(current, lastCustomerSummary({ orders: 3 }))).toEqual(current);
  });
});
