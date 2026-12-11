import { describe, expect, it } from "vitest";
import { isWeeklyFavoriteFoodCategory, previousFavoriteWeek, rankWeeklyFavorites } from "./weeklyFavorites";

describe("favoritos de EstáFetén", () => {
  it("cambia de semana a medianoche del lunes en Granada", () => {
    const before = previousFavoriteWeek(new Date("2026-12-13T22:59:59.999Z"));
    expect(before.start.toISOString()).toBe("2026-11-29T23:00:00.000Z");
    expect(before.end.toISOString()).toBe("2026-12-06T23:00:00.000Z");
    const after = previousFavoriteWeek(new Date("2026-12-13T23:00:00.000Z"));
    expect(after.start.toISOString()).toBe("2026-12-06T23:00:00.000Z");
    expect(after.end.toISOString()).toBe("2026-12-13T23:00:00.000Z");
  });

  it("respeta el cambio de hora sin sumar 168 horas fijas", () => {
    const range = previousFavoriteWeek(new Date("2026-03-30T09:00:00Z"));
    expect(range.start.toISOString()).toBe("2026-03-22T23:00:00.000Z");
    expect(range.end.toISOString()).toBe("2026-03-29T22:00:00.000Z");
  });

  it("ordena por unidades, resuelve empates y excluye combos y productos ausentes de la carta", () => {
    const products = ["d", "b", "c", "a", "e", "zero", "menu", "a"].map((id) => ({ id, isCombo: id === "menu" }));
    const sold = new Map([["d", 3], ["b", 6], ["c", 30], ["a", 6], ["e", 2], ["menu", 100], ["hidden", 200]]);
    expect([...rankWeeklyFavorites(products, sold)]).toEqual([["c", 1], ["a", 2], ["b", 3], ["d", 4]]);
  });

  it("excluye las bebidas antes de elegir cuatro, pero mantiene complementos y postres", () => {
    const categories = [
      { name: "Bebidas", slug: "bebidas", products: [{ id: "beer" }, { id: "soda" }] },
      { name: "Cafés e infusiones", slug: "cafes-e-infusiones", products: [{ id: "coffee" }] },
      { name: "Molletes de carne", slug: "molletes-de-carne", products: [{ id: "mollete1" }, { id: "mollete2" }] },
      { name: "Complementos", slug: "entrantes-complementos", products: [{ id: "side" }] },
      { name: "Postres", slug: "postres", products: [{ id: "dessert" }] },
    ];
    const sold = new Map([["beer", 100], ["soda", 90], ["coffee", 80], ["mollete1", 15], ["mollete2", 12], ["side", 10], ["dessert", 9]]);
    const eligible = categories.filter(isWeeklyFavoriteFoodCategory).flatMap((c) => c.products);
    expect([...rankWeeklyFavorites(eligible, sold)]).toEqual([["mollete1", 1], ["mollete2", 2], ["side", 3], ["dessert", 4]]);
    expect(isWeeklyFavoriteFoodCategory({ name: "Molletes al vino", slug: "molletes-al-vino" })).toBe(true);
    expect(isWeeklyFavoriteFoodCategory({ name: "La barra", slug: "bebidas-frias" })).toBe(false);
  });

  it("no rellena con destacados sin ventas", () => {
    expect([...rankWeeklyFavorites([{ id: "a" }, { id: "b" }], new Map([["b", 1]]))]).toEqual([["b", 1]]);
    expect(rankWeeklyFavorites([{ id: "a" }], new Map()).size).toBe(0);
  });
});
