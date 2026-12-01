import { notFound } from "next/navigation";
import { requireManagerPage } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";
import { getTenantTheme, themeToCssVars } from "@/app/lib/tenantConfig";
import { readStorefrontMarketing, resolvePromoPoster } from "@/app/lib/storefrontMarketing";
import MarketingWeb from "./MarketingWeb";

export default async function MarketingWebPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  await requireManagerPage(tenant);
  const data = await prisma.tenant.findUnique({ where: { slug: tenant }, select: { branding: true, settings: true, name: true } });
  if (!data) notFound();
  const theme = getTenantTheme((data.branding as Record<string, unknown> | null) ?? {});
  const initial = readStorefrontMarketing(data.settings, theme.welcomePromoImageUrl);
  return (
    <MarketingWeb tenant={tenant} initial={initial} initialPoster={resolvePromoPoster(initial, theme.welcomePromoImageUrl, "Lo quiero ya")}
      theme={themeToCssVars(theme)} name={data.name} fallbackImage={theme.heroImageUrl} />
  );
}
