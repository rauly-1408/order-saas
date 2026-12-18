export function mergeCategoryProducts<T extends { id: string; name: string; sortOrder: number }>(
  primary: T[],
  additional: { sortOrder: number; product: T }[],
): T[] {
  const products = new Map(additional.map(({ product, sortOrder }) => [product.id, { ...product, sortOrder }]));
  for (const product of primary) products.set(product.id, product);
  return [...products.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "es"));
}

export function uniqueProducts<T extends { id: string }>(products: T[]): T[] {
  return [...new Map(products.map(product => [product.id, product])).values()];
}
