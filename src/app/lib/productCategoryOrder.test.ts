import { expect, it } from "vitest";
import { mergeCategoryProducts, uniqueProducts } from "./productCategoryOrder";

it("conserva un único producto por categoría y respeta el orden de cada vínculo", () => {
  const beer = { id: "beer", name: "Cerveza", sortOrder: 3 };
  const water = { id: "water", name: "Agua", sortOrder: 2 };
  const linked = { product: beer, sortOrder: 0 };

  expect(mergeCategoryProducts([water], [linked])).toEqual([{ ...beer, sortOrder: 0 }, water]);
  expect(mergeCategoryProducts([beer, water], [linked])).toEqual([water, beer]);
  expect(uniqueProducts([beer, water, linked.product])).toEqual([beer, water]);
});
