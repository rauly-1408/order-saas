import { describe, expect, it } from "vitest";
import { activePosGroup, readPosGrouping, resolvePosGroup, posGroupNameKey } from "./posCategoryGroups";

const food = { id: "food-cat", name: "Para compartir", products: ["Bravas"] };
const drinks = { id: "drink-cat", name: "Café & infusiones", products: ["Café"] };
const copas = { id: "copas-cat", name: "Copas", products: ["Ballantines"] };

describe("grupos del TPV", () => {
  it("clasifica la carta existente sin duplicar ni perder categorías", () => {
    const categories = [food, drinks, copas];
    expect(activePosGroup(categories, "").groups.map((g) => g.name)).toEqual(["Bebidas", "Comida"]);
    expect(activePosGroup(categories, "").activeId).toBe("drinks");
    expect(activePosGroup([food], "drinks").activeId).toBe("food");
    expect(activePosGroup(categories, "").visible).toEqual([drinks, copas]);
    expect(activePosGroup(categories, "food").visible).toEqual([food]);
  });
  it("las asignaciones manuales prevalecen frente al nombre y al orden de la categoría", () => {
    const id = "group-00000000-0000-4000-8000-000000000001";
    const config = readPosGrouping({ posCategoryGroups: { groups: [{ id, name: "Grupo especial" }], assignments: { [drinks.id]: id, [food.id]: "drinks" } } });
    expect(resolvePosGroup(drinks, config)).toEqual({ id, name: "Grupo especial" });
    expect(resolvePosGroup({ ...food, name: "Otra categoría" }, config).id).toBe("drinks");
    expect(activePosGroup([{ ...drinks, posGroup: resolvePosGroup(drinks, config) }, copas], id).visible.map((c) => c.id)).toEqual([drinks.id]);
  });
  it("aplica el nuevo nombre de un grupo predeterminado sin cambiar sus categorías", () => {
    const groups = [{ id: "drinks", name: "Barra" }];
    const cfg = readPosGrouping({ posCategoryGroups: { groups, assignments: { [food.id]: "drinks" } } });
    expect(resolvePosGroup(drinks, cfg)).toEqual({ id: "drinks", name: "Barra" });
    expect(resolvePosGroup(food, cfg)).toEqual({ id: "drinks", name: "Barra" });
    expect(resolvePosGroup(drinks).name).toBe("Bebidas");
  });
  it("ignora asignaciones obsoletas sin ocultar productos", () => {
    const cfg = readPosGrouping({ posCategoryGroups: { assignments: { [copas.id]: "missing" } } });
    expect(resolvePosGroup(copas, cfg).id).toBe("drinks");
    expect(resolvePosGroup({ id: "ron", name: "RON" }).id).toBe("drinks");
    expect(posGroupNameKey("CóMIda")).toBe("comida");
  });
});
