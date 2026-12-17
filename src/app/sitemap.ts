import { ESTAFETEN_CANONICAL, ESTAFETEN_SEO } from "@/app/lib/estafetenSeo";
import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { prisma } from "@/app/lib/prisma";

// sitemap.xml: la tienda de cada restaurante (y sus páginas legales), para que
// Google las encuentre antes. Ver docs/MARCA-NORAPP.md
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
  const host = (await headers()).get("host")?.split(":")[0].toLowerCase();
  const estafetenHost = new URL(ESTAFETEN_SEO.origin).hostname;
  const isEstafetenHost = host === estafetenHost || host === `www.${estafetenHost}`;
  // La carta pública de EstáFetén tiene una URL fija. El sitemap sigue disponible si falla la base de datos.
  if (isEstafetenHost) return [{ url: ESTAFETEN_CANONICAL }];

  // Sin el restaurante de demostración: es para enseñar NorApp, no para Google.
  const tenants = await prisma.tenant.findMany({ where: { slug: { not: "demo" } }, select: { slug: true, updatedAt: true } });
  return tenants.map((t) => ({ url: t.slug === ESTAFETEN_SEO.slug ? ESTAFETEN_CANONICAL : `${origin}/pedir/${t.slug}`, lastModified: t.updatedAt, changeFrequency: "daily" as const, priority: 1 }));
}
