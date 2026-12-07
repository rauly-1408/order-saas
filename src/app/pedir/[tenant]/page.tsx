import type { Metadata } from "next";
import { ESTAFETEN_CANONICAL, ESTAFETEN_SEO } from "@/app/lib/estafetenSeo";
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

export async function generateMetadata({ params }: { params: Promise<{ tenant: string }> }): Promise<Metadata> {
  const { tenant } = await params;
  return tenant === ESTAFETEN_SEO.slug ? { alternates: { canonical: ESTAFETEN_CANONICAL } } : {};
}

export default async function PedirPage({
  params,
}: {
  params: Promise<{ tenant: string }>;
}) {
  const { tenant } = await params;
  const t = await prisma.tenant.findUnique({ where: { slug: tenant }, select: { settings: true } });
  const menu = await loadMenu(tenant, await storeLang(t?.settings), await shopStoreId(), { online: true });
  if (!menu) notFound();
  const marketing = readStorefrontMarketing(t?.settings, menu.theme.welcomePromoImageUrl);
  // Ficha de restaurante para Google (datos estructurados schema.org).
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host") ?? ""}`;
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
      tenantName={menu.tenant.name}
      categories={menu.categories}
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
