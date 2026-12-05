import { describe, expect, it } from "vitest";
import { attributedDrinkCents, readDrinkRule, wantsDrink, type DrinkRule } from "../drinkSuggestion";

const rule: DrinkRule = { enabled: true, eligibleCategoryId: "molletes", drinkCategoryId: "bebidas", productId: "refresco", channels: ["TAKEAWAY"] };

describe("Sugerencia de bebida", () => {
  it("solo se ofrece con un mollete disponible y sin bebidas", () => {
    expect(wantsDrink(rule, ["molletes"], true)).toBe(true);
    expect(wantsDrink(rule, ["molletes", "bebidas"], true)).toBe(false);
    expect(wantsDrink(rule, ["molletes"], false)).toBe(false);
    expect(wantsDrink({ ...rule, enabled: false }, ["molletes"], true)).toBe(false);
  });

  it("valida los canales y evita registrar la misma categoría como elegible y bebida", () => {
    expect(readDrinkRule({ ...rule, channels: ["TAKEAWAY", "TAKEAWAY"] })).toEqual(rule);
    expect(readDrinkRule({ ...rule, channels: ["TABLE"] })).toBeNull();
    expect(readDrinkRule({ ...rule, eligibleCategoryId: rule.drinkCategoryId })).toBeNull();
  });

  it("acepta varias categorías para el carrusel sin perder la principal", () => {
    const carousel = { ...rule, productIds: ["refresco"], eligibleCategoryIds: ["molletes", "veganos", "veganos"] };
    expect(readDrinkRule(carousel)?.eligibleCategoryIds).toEqual(["molletes", "veganos"]);
    expect(readDrinkRule({ ...carousel, eligibleCategoryIds: ["veganos"] })).toBeNull();
    expect(readDrinkRule({ ...rule, eligibleCategoryIds: ["molletes", "veganos"] })).toBeNull();
  });

  it("atribuye una unidad con su parte del descuento y usa céntimos", () => {
    expect(attributedDrinkCents(660, 2, 100, 1030)).toBe(298);
    expect(attributedDrinkCents(280, 1, 0, 1080)).toBe(280);
    expect(attributedDrinkCents(280, 1, 1080, 1080)).toBe(0);
  });
});
