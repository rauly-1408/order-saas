import { describe, expect, it } from "vitest";
import { logoAlignmentClass, parseBrand } from "../brand";
import { getTenantTheme } from "../tenantConfig";

const body = {
  name: "Montecristo",
  colors: { primaryColor: "#172417", backgroundColor: "#f7f3e7" },
  headingFontName: "Anton",
  bodyFontName: "Inter",
  borderRadius: 8,
};

describe("alineación del logotipo público", () => {
  it.each([
    ["left", "justify-self-start"],
    ["center", "justify-self-center"],
    ["right", "justify-self-end"],
  ] as const)("acepta y representa %s", (value, css) => {
    const saved = parseBrand({ ...body, logoAlignment: value });
    expect(saved).toMatchObject({ logoAlignment: value });
    expect(logoAlignmentClass(getTenantTheme({ logoAlignment: value }).logoAlignment)).toBe(css);
  });

  it("mantiene la izquierda para marcas antiguas y no sobreescribe desde clientes antiguos", () => {
    expect(getTenantTheme().logoAlignment).toBe("left");
    expect(parseBrand(body)).not.toHaveProperty("logoAlignment");
  });

  it("rechaza opciones no permitidas y normaliza datos antiguos inválidos", () => {
    expect(parseBrand({ ...body, logoAlignment: "middle" })).toBe("Alineación del logo no válida");
    expect(getTenantTheme({ logoAlignment: null }).logoAlignment).toBe("left");
  });
});

describe("tamaño del logotipo público", () => {
  it.each(["compact", "regular", "large", "extraLarge"])("permite el tamaño %s", logoSize => {
    expect(parseBrand({ ...body, logoSize })).toMatchObject({ logoSize });
    expect(getTenantTheme({ logoSize }).logoSize).toBe(logoSize);
  });
  it("preserva el tamaño anterior y rechaza valores inválidos", () => {
    expect(getTenantTheme().logoSize).toBe("compact");
    expect(parseBrand(body)).not.toHaveProperty("logoSize");
    expect(parseBrand({ ...body, logoSize: "xxl" })).toBe("Tamaño del logo no válido");
    expect(getTenantTheme({ logoSize: "xxl" }).logoSize).toBe("compact");
  });
});
