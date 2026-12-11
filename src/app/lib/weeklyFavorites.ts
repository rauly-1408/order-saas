import { addDays, DEFAULT_TIMEZONE, localParts, startOfDayIn } from "./time";

export const WEEKLY_FAVORITES_TENANT = "estafeten";

// Semana cerrada de lunes a domingo según la hora de Granada.
export function previousFavoriteWeek(now = new Date()) {
  const { ymd, isoWeekday } = localParts(now, DEFAULT_TIMEZONE);
  const monday = addDays(ymd, 1 - isoWeekday);
  return {
    start: startOfDayIn(DEFAULT_TIMEZONE, addDays(monday, -7)),
    end: startOfDayIn(DEFAULT_TIMEZONE, monday),
  };
}

// Usa la categoría de la carta, no el nombre del plato («mollete con vino»).
const DRINK_CATEGORY = /^(?:carta de )?(?:bebidas?|refrescos?|cervezas?|vinos?|cafes?|tes?|infusiones?|zumos?|aguas?|cocteles?|batidos?|licores?|copas?|drinks?|beverages?|sodas?|beers?|wines?|coffees?|juices?|cocktails?)(?: |$)/;

export function isWeeklyFavoriteFoodCategory(category: { name: string; slug: string }): boolean {
  return ![category.slug, category.name].some((value) =>
    DRINK_CATEGORY.test(value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()),
  );
}

export function rankWeeklyFavorites(
  products: { id: string; isCombo?: boolean }[],
  units: ReadonlyMap<string, number>,
): Map<string, number> {
  const eligibleIds = [...new Set(products.filter((p) => !p.isCombo).map((p) => p.id))];
  return new Map(
    eligibleIds
      .map((id) => ({ id, units: units.get(id) ?? 0 }))
      .filter((p) => p.units > 0)
      .sort((a, b) => b.units - a.units || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(0, 4)
      .map((p, index) => [p.id, index + 1]),
  );
}
