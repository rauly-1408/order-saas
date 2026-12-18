import { describe, expect, it } from "vitest";
import { publicStorefrontUrl } from "../publicStorefrontUrl";

describe("enlaces públicos por establecimiento", () => {
  it("mantiene la dirección canónica de EstáFetén", () => {
    expect(publicStorefrontUrl("estafeten")).toBe("https://estafeten.com/pedir");
    expect(publicStorefrontUrl("estafeten", true)).toBe("https://estafeten.com/pedir?modo=carta");
  });

  it("abre Montecristo por la plataforma, con modo carta solo cuando se solicita", () => {
    expect(publicStorefrontUrl("montecristo")).toBe("https://order-saas-delta.vercel.app/pedir/montecristo");
    expect(publicStorefrontUrl("montecristo", true)).toBe("https://order-saas-delta.vercel.app/pedir/montecristo?modo=carta");
  });

  it("no filtra el dominio de EstáFetén a otros restaurantes", () => {
    expect(publicStorefrontUrl("otro-restaurante")).toBe("https://order-saas-delta.vercel.app/pedir/otro-restaurante");
  });
});
