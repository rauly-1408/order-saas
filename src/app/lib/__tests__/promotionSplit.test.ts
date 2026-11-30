import { describe, expect, it } from "vitest";
import { splitPromotion } from "../promotionSplit";

describe("splitPromotion", () => {
  it("reparte el descuento del segundo mollete sin perder céntimos", () => {
    expect(splitPromotion(2190, 498, 1195)).toEqual({ paidDiscount: 272, remainingDiscount: 226, paidTotal: 923, remainingTotal: 769 });
  });
  it("conserva los importes al dividir sucesivamente", () => {
    const first = splitPromotion(3000, 1001, 1000);
    const second = splitPromotion(2000, first.remainingDiscount, 1000);
    expect(first.paidDiscount + second.paidDiscount + second.remainingDiscount).toBe(1001);
    expect(first.paidTotal + second.paidTotal + second.remainingTotal).toBe(1999);
  });
  it("conserva los totales y evita negativos para todos los importes pequeños", () => {
    for (let subtotal = 0; subtotal <= 30; subtotal++) {
      for (let discount = 0; discount <= subtotal; discount++) {
        for (let paid = 0; paid <= subtotal; paid++) {
          const s = splitPromotion(subtotal, discount, paid);
          expect(s.paidDiscount + s.remainingDiscount).toBe(discount);
          expect(s.paidTotal + s.remainingTotal).toBe(subtotal - discount);
          expect(Math.min(s.paidTotal, s.remainingTotal)).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
  it("rechaza importes inválidos", () => {
    expect(() => splitPromotion(100, 101, 50)).toThrow();
    expect(() => splitPromotion(100, 10, 101)).toThrow();
    expect(() => splitPromotion(100, 10, 1.5)).toThrow();
  });
});
