import { notFound } from "next/navigation";
import { requireManagerPage } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";
import { getTenantTheme, themeToCssVars } from "@/app/lib/tenantConfig";
import { readStorefrontMarketing, resolvePromoPoster } from "@/app/lib/storefrontMarketing";
import { readDrinkRule } from "@/app/lib/drinkSuggestion";
import DrinkSuggestionSettings from "./DrinkSuggestionSettings";
import MarketingWeb from "./MarketingWeb";

export default async function MarketingWebPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  await requireManagerPage(tenant);
  const data = await prisma.tenant.findUnique({ where: { slug: tenant }, select: { id: true, branding: true, settings: true, name: true } });
  if (!data) notFound();
  const theme = getTenantTheme((data.branding as Record<string, unknown> | null) ?? {});
  const initial = readStorefrontMarketing(data.settings, theme.welcomePromoImageUrl);
  const [stores, categories] = await Promise.all([
    prisma.store.findMany({ where: { tenantId: data.id, active: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, name: true, drinkSuggestion: true } }),
    prisma.category.findMany({ where: { tenantId: data.id, isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, products: { where: { tenantId: data.id, isActive: true, isCombo: false }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } } } }),
  ]);
  return (
    <MarketingWeb tenant={tenant} initial={initial} initialPoster={resolvePromoPoster(initial, theme.welcomePromoImageUrl, "Lo quiero ya")}
      theme={themeToCssVars(theme)} name={data.name} fallbackImage={theme.heroImageUrl}
      drinkSettings={<DrinkSuggestionSettings tenant={tenant} stores={stores.map(({ id, name, drinkSuggestion }) => ({ id, name, rule: readDrinkRule(drinkSuggestion) }))} categories={categories} />}
    />
  );
}
