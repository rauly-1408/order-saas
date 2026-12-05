import { expect, it, vi } from "vitest";
import { promotionLiveAt } from "../promotions";
import { parsePromotion } from "../retentionApi";

it("activa una oferta flash al guardar y deja de aplicarla al vencer", () => {
  vi.useFakeTimers();
  try {
    const start = new Date("2026-12-05T22:45:00Z");
    vi.setSystemTime(start);
    const input = { name: "Oferta flash", kind: "ORDER_PERCENT", value: 10, flashMinutes: 30 };
    const result = parsePromotion(input);
    if (typeof result === "string") throw new Error(result);
    const end = new Date("2026-12-05T23:15:00Z");
    expect(result.startsAt).toEqual(start);
    expect(result.endsAt).toEqual(end);
    const rule = { ...result, id: "flash", active: true };
    const clock = { isoWeekday: 6, minutes: 0 };
    expect(promotionLiveAt(rule, new Date(end.getTime() - 1), clock)).toBe(true);
    expect(promotionLiveAt(rule, end, clock)).toBe(false);
    expect(parsePromotion({ ...input, flashMinutes: -1 })).toEqual(expect.any(String));
  } finally {
    vi.useRealTimers();
  }
});
