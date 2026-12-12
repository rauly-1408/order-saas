export const ESTAFETEN_SEO = {
  slug: "estafeten",
  origin: "https://estafeten.com",
  path: "/pedir",
  name: "EstáFetén",
  title: "EstáFetén | Molletes y bocadillos a domicilio en Granada",
  description: "Pedí online en EstáFetén, Calle Arabial 92, Granada. Consultá la carta de molletes y bocadillos y elegí recogida o entrega a domicilio.",
  favicon: "/estafeten-favicon-circular.svg",
  appleTouchIcon: "/estafeten-favicon.png",
} as const;

export const ESTAFETEN_CANONICAL = ESTAFETEN_SEO.origin + ESTAFETEN_SEO.path;

export const ESTAFETEN_CATEGORIES: Readonly<Record<string, { slug: string; title: string }>> = {
  "molletes-veganos": { slug: "molletes-veganos", title: "Molletes veganos" },
  "molletes-del-mar": { slug: "molletes-del-mar", title: "Molletes del mar" },
  "molletes-de-carne": { slug: "molletes-de-carne", title: "Molletes de carne" },
  "special-burguer": { slug: "special-burguer", title: "Special Burguer" },
  complementos: { slug: "entrantes-complementos", title: "Complementos" },
  bebidas: { slug: "bebidas", title: "Bebidas" },
  postres: { slug: "postres", title: "Postres" },
};

export function estafetenCategory(segment: string) {
  return Object.hasOwn(ESTAFETEN_CATEGORIES, segment) ? ESTAFETEN_CATEGORIES[segment] : undefined;
}
