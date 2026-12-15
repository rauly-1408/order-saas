import { storefrontMode } from "./storefrontMode";
import { storefrontMediaVersions } from "@/app/lib/storefrontMedia";
import { prisma } from "@/app/lib/prisma";
import { parseDietTags } from "./diet";
import { cachedMenuCategories } from "@/app/lib/menuCache";
import { cachedUnitsSold, cachedWeeklyUnitsSold, pickBestSellers } from "@/app/lib/bestSellers";
import { isWeeklyFavoriteFoodCategory, previousFavoriteWeek, rankWeeklyFavorites, WEEKLY_FAVORITES_TENANT } from "@/app/lib/weeklyFavorites";
import { getTenantTheme, getTenantSettings } from "@/app/lib/tenantConfig";
import type { MenuModifierGroup } from "@/app/lib/menuOptions";
import { ALLERGENS } from "@/app/lib/costs";
import { getStoreOps, publicStoreInfo } from "@/app/lib/storeOps";
import { listStores } from "@/app/lib/stores";
import { loadPerks, publicPerks } from "@/app/lib/perks";
import { parseOnline } from "@/app/lib/brand";
import { activePartners, parsePartners } from "@/app/lib/deliveryPartners";
import { readBusiness } from "@/app/lib/business";
import { allergenName, enabledLangs, tr, type Lang } from "@/app/lib/i18n";

// Carga la carta pública de un tenant (tema, ajustes, categorías y productos
// con sus opciones). La usan la API /api/menu/[tenant] y las páginas de
// /pedir directamente — las páginas NO deben llamarse a sí mismas por HTTP
// (en Vercel esa auto-llamada fallaba en producción).
// storeId: el local elegido por el cliente (sucursales); si no vale, el primero abierto al público.
// online: carta de la tienda (precio web si lo hay); sin él, la de Caja y Mesas (precio del local).
export async function loadMenu(tenantSlug: string, lang: Lang = "es", storeId?: string | null, opts: { online?: boolean; delivery?: boolean; localMenu?: boolean } = {}) {
  const tenant = await prisma.tenant.findUnique({
    where: { slug: tenantSlug },
    select: { id: true, slug: true, name: true, branding: true, settings: true, addons: true },
  });
  if (!tenant) return null;

  // getTenantTheme combina los valores del tenant con los defaults del sistema
  const theme = getTenantTheme(tenant.branding as Record<string, unknown>);
  const stores = await listStores(tenant.id, { activeOnly: true });
  const currentStoreId = stores.find((st) => st.id === storeId)?.id ?? stores[0]?.id ?? null;
  const ops = await getStoreOps(tenant.id, tenant.settings, new Date(), currentStoreId);
  // Lo operativo (canales, envío, mínimo, tiempos) sale del local: es lo que cobran los pedidos.
  const settings = {
    ...getTenantSettings(tenant.settings as Record<string, unknown>),
    ...(ops && {
      deliveryEnabled: ops.deliveryEnabled,
      takeawayEnabled: ops.takeawayEnabled,
      deliveryFeeCents: ops.deliveryFeeCents,
      minimumOrderCents: ops.minimumOrderCents,
      estimatedDeliveryMinutes: ops.estimatedDeliveryMinutes + ops.prepExtraMinutes,
      estimatedPickupMinutes: ops.estimatedPickupMinutes + ops.prepExtraMinutes,
    }),
  };
  const deliveryPartners = activePartners(parsePartners((tenant.settings as Record<string, unknown> | null)?.deliveryPartners));
  const { menuOnly: localMenu } = storefrontMode(settings, deliveryPartners.length, opts.localMenu);
  const store = ops ? publicStoreInfo(ops) : null;
  // Promociones en vigor y tarjeta de fidelidad (motor de retención).
  const perks = publicPerks(await loadPerks(tenant.id, tenant.settings, tenant.addons), lang);

  // Carta asignada a la web propia: solo se aplica al canal DELIVERY.
  const deliveryList = opts.delivery
    ? await prisma.priceList.findFirst({ where: { tenantId: tenant.id, channels: { has: "web" } } })
    : null;
  const deliveryPrices = (deliveryList?.prices ?? {}) as Record<string, unknown>;
  const deliveryDescriptions = (deliveryList?.descriptions ?? {}) as Record<string, unknown>;
  const deliveryImages = (deliveryList?.images ?? {}) as Record<string, unknown>;

  // Categorías, productos y opciones: en caché por restaurante (ver menuCache.ts).
  const favoriteWeek = opts.online && tenant.slug === WEEKLY_FAVORITES_TENANT ? previousFavoriteWeek() : null;
  const [categories, unitsSold, mediaVersions, weeklyUnits] = await Promise.all([
    cachedMenuCategories(tenant.id),
    cachedUnitsSold(tenant.id).catch(() => ({})),
    opts.online ? storefrontMediaVersions(tenant.id, tenant.slug) : null,
    favoriteWeek
      ? cachedWeeklyUnitsSold(tenant.id, favoriteWeek.start, favoriteWeek.end).catch((err) => {
        console.warn("[menu] no se pudo calcular el ranking semanal", err instanceof Error ? err.name : "query error");
        return {};
      })
      : {},
  ]);
  const bestSellers = pickBestSellers(categories, unitsSold);
  const weeklyFavorites = favoriteWeek
    ? rankWeeklyFavorites(
      categories.filter(isWeeklyFavoriteFoodCategory).flatMap((c) => c.products).filter((p) => !deliveryList?.hidden.includes(p.id)),
      new Map(Object.entries(weeklyUnits)),
    )
    : null;
  const versionImage = (url: string | null) => url && mediaVersions && Object.hasOwn(mediaVersions, url) ? `${url}?v=${mediaVersions[url]}` : url;

  // Aplana ProductModifierGroup -> MenuModifierGroup (con la opción por defecto del
  // producto) y pone cada texto en el idioma del cliente (o el original si falta).
  const allergens = (lines: { ingredient: { allergens: string[] } }[]) => allergensOf(lines).map((a) => allergenName(a, lang));
  const menuCategories = categories.map(({ translations: catTr, ...cat }) => ({
    ...cat,
    name: tr(catTr, lang, "name", cat.name),
    description: tr(catTr, lang, "description", cat.description),
    products: cat.products.filter((p) => !deliveryList?.hidden.includes(p.id)).map(({ modifierGroups, recipeLines, translations: pTr, comboSlots, allergens: declared, onlinePriceCents, ...product }) => ({
      ...product,
      // En delivery propio, la lista asignada tiene prioridad absoluta. Si un
      // producto no tiene precio explícito, usa el precio local, nunca el online.
      basePriceCents: opts.delivery
        ? Number.isInteger(deliveryPrices[product.id]) ? deliveryPrices[product.id] as number : product.basePriceCents
        : opts.online && !localMenu && onlinePriceCents != null ? onlinePriceCents : product.basePriceCents,
      imageUrl: versionImage(opts.delivery && typeof deliveryImages[product.id] === "string" ? deliveryImages[product.id] as string : product.imageUrl),
      name: tr(pTr, lang, "name", product.name),
      description: opts.delivery && typeof deliveryDescriptions[product.id] === "string" ? deliveryDescriptions[product.id] as string : tr(pTr, lang, "description", product.description ?? ""),
      // Los del escandallo más los declarados en Carta; las claves (en español) son para los iconos.
      allergens: productAllergens(recipeLines, declared).map((a) => allergenName(a, lang)),
      allergenKeys: productAllergens(recipeLines, declared),
      dietTags: parseDietTags(product.dietTags),
      bestSeller: bestSellers.has(product.id),
      weeklyFavoriteRank: weeklyFavorites?.get(product.id),
      comboSlots: comboSlots.map(({ translations: sTr, ...s }) => ({ ...s, name: tr(sTr, lang, "name", s.name) })),
      modifierGroups: modifierGroups.map(
        ({ group: { translations: gTr, options, ...group }, defaultOptionId }): MenuModifierGroup => ({
          ...group,
          name: tr(gTr, lang, "name", group.name),
          defaultOptionId,
          options: options.map(({ recipeLines: optLines, translations: oTr, ...o }) => ({ ...o, name: tr(oTr, lang, "name", o.name), allergens: allergens(optLines) })),
        })
      ),
    })),
  }));

  return {
    tenant: { id: tenant.id, slug: tenant.slug, name: tenant.name },
    lang,
    languages: enabledLangs(tenant.settings),
    theme,
    settings,
    store,
    perks,
    online: parseOnline((tenant.branding as Record<string, unknown> | null)?.online),
    // Plataformas de reparto configuradas (Configuración → Envío y entrega).
    // Datos del negocio para el pie (obligatorios en una tienda online) y horario.
    business: readBusiness(tenant.settings),
    hours: ops?.hours ?? null,
    // Sucursales: el cliente elige local si hay más de uno.
    stores: stores.map((st) => ({ id: st.id, name: st.name, address: st.address })),
    storeId: currentStoreId,
    deliveryPartners,
    categories: menuCategories,
    // Permite al cliente distinguir una carta delivery asignada de un fallback.
    deliveryPriceListAssigned: opts.delivery ? !!deliveryList : null,
    deliveryPriceListName: opts.delivery ? deliveryList?.name ?? null : null,
  };
}

// Alérgenos de un producto: escandallo + declarados a mano, en el orden oficial.
function productAllergens(lines: { ingredient: { allergens: string[] } }[], declared: string[]): string[] {
  const found = new Set([...allergensOf(lines), ...declared]);
  return ALLERGENS.filter((a) => found.has(a));
}

// Unión de alérgenos de las líneas de un escandallo, en el orden oficial.
function allergensOf(lines: { ingredient: { allergens: string[] } }[]): string[] {
  const found = new Set(lines.flatMap((l) => l.ingredient.allergens));
  return ALLERGENS.filter((a) => found.has(a));
}

export type LoadedMenu = NonNullable<Awaited<ReturnType<typeof loadMenu>>>;
