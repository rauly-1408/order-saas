const DRINK_CATEGORY = /(?:^|[^\p{L}])(?:bebid|refresc|cervez|vino|caf[eé]|copa|licor|zumo|agua|drink|c[oó]ctel|infusi|batid|t[eé]s?(?!\p{L}))/iu;
const BAR_PRINTER = /(?:^|[^\p{L}])(?:barra|bar|bebidas?)(?!\p{L})/iu;

export function isDrinkCategory(name: string) {
  return DRINK_CATEGORY.test(name);
}

export function isBarPrinter(name: string) {
  return BAR_PRINTER.test(name);
}

export function receivesCategory(
  printer: { name: string; categories: string[] | null },
  category: string,
  drink: boolean,
  unassigned = false,
) {
  const bar = isBarPrinter(printer.name);
  if (drink) return bar && (!printer.categories || printer.categories.includes(category));
  if (!printer.categories) return !bar;
  return printer.categories.includes(category) || (!bar && unassigned);
}
