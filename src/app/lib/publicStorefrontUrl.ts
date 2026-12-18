import { ESTAFETEN_CANONICAL, ESTAFETEN_SEO } from "./estafetenSeo";

// Compartir la carta no debe depender del dominio utilizado para entrar al panel.
const NORAPP_STOREFRONT_ORIGIN = "https://order-saas-delta.vercel.app";

export function publicStorefrontUrl(slug: string, localMenu = false): string {
  const url = new URL(slug === ESTAFETEN_SEO.slug
    ? ESTAFETEN_CANONICAL
    : `/pedir/${encodeURIComponent(slug)}`, NORAPP_STOREFRONT_ORIGIN);
  if (localMenu) url.searchParams.set("modo", "carta");
  return url.href;
}
