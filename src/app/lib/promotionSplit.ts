// Reparte el descuento de una cuenta sin crear ni perder céntimos.
export function splitPromotion(subtotal: number, discount: number, paidSubtotal: number) {
  if (![subtotal, discount, paidSubtotal].every(Number.isSafeInteger) || subtotal < 0 || discount < 0 || discount > subtotal || paidSubtotal < 0 || paidSubtotal > subtotal) {
    throw new RangeError("Importes de promoción no válidos");
  }
  const paidDiscount = subtotal === 0 ? 0 : Number((BigInt(2) * BigInt(discount) * BigInt(paidSubtotal) + BigInt(subtotal)) / (BigInt(2) * BigInt(subtotal)));
  return { paidDiscount, remainingDiscount: discount - paidDiscount, paidTotal: paidSubtotal - paidDiscount, remainingTotal: subtotal - paidSubtotal - (discount - paidDiscount) };
}
