import { notFound } from "next/navigation";
import { requireManagerPage } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";
import { readStorefrontMarketing } from "@/app/lib/storefrontMarketing";
import MarketingWeb from "./MarketingWeb";

export default async function MarketingWebPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  await requireManagerPage(tenant);
  const data = await prisma.tenant.findUnique({ where: { slug: tenant }, select: { branding: true, settings: true } });
  if (!data) notFound();
  const url = (data.branding as Record<string, unknown> | null)?.welcomePromoImageUrl;
  return <MarketingWeb tenant={tenant} initial={readStorefrontMarketing(data.settings)} promoImage={typeof url === "string" ? url : null} />;
}
