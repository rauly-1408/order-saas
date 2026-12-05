export type DrinkChannel = "TAKEAWAY" | "DELIVERY";

export type DrinkRule = {
  enabled: boolean;
  eligibleCategoryId: string;
  eligibleCategoryIds?: string[];
  drinkCategoryId: string;
  productId: string;
  productIds?: string[];
  channels: DrinkChannel[];
};

export function readDrinkRule(value: unknown): DrinkRule | null {
  if (!value || typeof value !== "object") return null;
  const { enabled, eligibleCategoryId, eligibleCategoryIds, drinkCategoryId, productId, productIds, channels } = value as Partial<DrinkRule>;
  if (typeof enabled !== "boolean" || typeof eligibleCategoryId !== "string" || !eligibleCategoryId
    || !Array.isArray(channels) || !channels.length
    || channels.some(channel => channel !== "TAKEAWAY" && channel !== "DELIVERY")) return null;
  if (eligibleCategoryIds !== undefined && (!productIds || !Array.isArray(eligibleCategoryIds) ||
    !eligibleCategoryIds.length || eligibleCategoryIds.length > 100 ||
    eligibleCategoryIds.some(id => typeof id !== "string" || !id || id.length > 100) ||
    !eligibleCategoryIds.includes(eligibleCategoryId))) return null;
  if (productIds !== undefined) {
    if (!Array.isArray(productIds) || !productIds.length || productIds.length > 8
      || productIds.some(id => typeof id !== "string" || !id || id.length > 100)) return null;
    return { enabled, eligibleCategoryId, drinkCategoryId: "", productId: "", productIds: [...new Set(productIds)], ...(eligibleCategoryIds && { eligibleCategoryIds: [...new Set(eligibleCategoryIds)] }), channels: [...new Set(channels)] };
  }
  if (typeof drinkCategoryId !== "string" || !drinkCategoryId || drinkCategoryId === eligibleCategoryId
    || typeof productId !== "string" || !productId) return null;
  return { enabled, eligibleCategoryId, drinkCategoryId, productId, channels: [...new Set(channels)] };
}

export function wantsDrink(rule: DrinkRule, cartCategories: string[], eligibleAvailable: boolean) {
  return rule.enabled && eligibleAvailable && !cartCategories.includes(rule.drinkCategoryId);
}


// Valor de una unidad con su parte proporcional del descuento del pedido.
// Los pagos con tarjeta regalo son un medio de pago y no reducen esta cifra.
export function attributedDrinkCents(lineCents: number, quantity: number, discountCents: number, discountBaseCents: number) {
  const netFactor = discountBaseCents > 0 ? Math.max(0, 1 - discountCents / discountBaseCents) : 1;
  return Math.round((lineCents / quantity) * netFactor);
}
