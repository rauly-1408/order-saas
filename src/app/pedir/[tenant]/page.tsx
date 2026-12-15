import { cache } from "react";
import { storefrontMode } from "@/app/lib/storefrontMode";
import type { Metadata } from "next";
import { estafetenCategory, ESTAFETEN_CANONICAL, ESTAFETEN_SEO } from "@/app/lib/estafetenSeo";
import { notFound } from "next/navigation";
import MenuClient from "./MenuClient";
import { loadMenu } from "@/app/lib/menu";
import { prisma } from "@/app/lib/prisma";
import { shopStoreId, storeLang } from "@/app/lib/storeLang";
import { readReservationSettings } from "@/app/lib/reservations";
import { headers } from "next/headers";
import { readStorefrontMarketing } from "@/app/lib/storefrontMarketing";
import { restaurantJsonLd } from "@/app/lib/seo";

export const dynamic = "force-dynamic";

const storefront = cache(async (tenant: string, localMenu: boolean) => {
  const t = await prisma.tenant.findUnique({ where: { slug: tenant }, select: { settings: true } });
  const menu = await loadMenu(tenant, await storeLang(t?.settings), await shopStoreId(), { online: true, localMenu });
  return { t, menu };
});

type StorefrontPageProps = {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<{ modo?: string | string[] }>;
};

export async function generateMetadata({ params, searchParams }: StorefrontPageProps): Promise<Metadata> {
  const { tenant } = await params;
  const localMenu = (await searchParams).modo === "carta";
  const { menu } = await storefront(tenant, localMenu);
  if (menu && storefrontMode(menu.settings, menu.deliveryPartners.length, localMenu).menuOnly) {
    const title = `${menu.tenant.name} · Carta en el local`;
    const description = "Consulta la carta, los precios y las descripciones de los productos. Los pedidos se hacen al personal.";
    const image = menu.online.shareImageUrl ?? menu.theme.heroImageUrl;
    return {
      title: { absolute: title },
      description,
      openGraph: { title, description, type: "website", siteName: menu.tenant.name, ...(image && { images: [image] }) },
      twitter: { title, description, card: image ? "summary_large_image" : "summary", ...(image && { images: [image] }) },
      ...(localMenu && { robots: { index: false, follow: true } }),
    };
  }
  if (tenant !== ESTAFETEN_SEO.slug) return {};
  const request = await headers();
  const segment = request.get("x-estafeten-category") ?? "";
  const category = request.get("host") === new URL(ESTAFETEN_SEO.origin).host ? estafetenCategory(segment) : undefined;
  return category
    ? { title: `${category.title} | EstáFetén Granada`, alternates: { canonical: `${ESTAFETEN_CANONICAL}/${segment}` } }
    : { alternates: { canonical: ESTAFETEN_CANONICAL } };
}

export default async function PedirPage({
  params,
  searchParams,
}: StorefrontPageProps) {
  const { tenant } = await params;
  const localMenu = (await searchParams).modo === "carta";
  const { t, menu } = await storefront(tenant, localMenu);
  if (!menu) notFound();
  const marketing = readStorefrontMarketing(t?.settings, menu.theme.welcomePromoImageUrl);
  // Ficha de restaurante para Google (datos estructurados schema.org).
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host") ?? ""}`;
  const useCategoryPaths = tenant === ESTAFETEN_SEO.slug && h.get("host") === new URL(ESTAFETEN_SEO.origin).host;
  const category = useCategoryPaths ? estafetenCategory(h.get("x-estafeten-category") ?? "") : undefined;
  if (category && !menu.categories.some((item) => item.slug === category.slug)) notFound();
  const seo = tenant === ESTAFETEN_SEO.slug ? ESTAFETEN_SEO : null;
  const image = menu.online.shareImageUrl ?? marketing.banners[0]?.url ?? menu.theme.heroImageUrl ?? null;
  const ld = restaurantJsonLd({
    name: seo?.name ?? menu.tenant.name,
    url: seo ? ESTAFETEN_CANONICAL : `${origin}/pedir/${tenant}`,
    business: menu.business,
    online: seo ? {
      ...menu.online,
      seoDescription: seo.description,
      shareImageUrl: image ? new URL(image, seo.origin).href : null,
    } : menu.online,
    image,
    reservations: readReservationSettings(t?.settings).enabled,
  });

  return (
    <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />
    <MenuClient
      tenant={tenant}
      localMenu={localMenu}
      tenantName={menu.tenant.name}
      categories={menu.categories}
      categoryPageSlug={category?.slug}
      useCategoryPaths={useCategoryPaths}
      theme={menu.theme}
      marketing={marketing}
      settings={menu.settings}
      store={menu.store}
      perks={menu.perks}
      online={menu.online}
      deliveryPartners={menu.deliveryPartners}
      business={menu.business}
      hours={menu.hours}
      lang={menu.lang}
      languages={menu.languages}
      stores={menu.stores}
      storeId={menu.storeId}
      reservations={readReservationSettings(t?.settings).enabled}
    />
    </>
  );
}
