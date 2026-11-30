import { describe, expect, it } from "vitest";
import { planTableTransfer } from "../tableTransferPlan";

const line = { id: "a", quantity: 3, totalCents: 1000, discountCents: 101 };
describe("planTableTransfer", () => {
  it("conserves quantity, cents and discounts", () => {
    const [p] = planTableTransfer([line], [{ lineId: "a", qty: 2 }]);
    expect(p.moved).toEqual({ quantity: 2, totalCents: 667, discountCents: 67 });
    expect(p.remaining).toEqual({ quantity: 1, totalCents: 333, discountCents: 34 });
  });
  it("moves an entire line without rounding", () => {
    const [p] = planTableTransfer([line], [{ lineId: "a", qty: 3 }]);
    expect(p.remaining).toEqual({ quantity: 0, totalCents: 0, discountCents: 0 });
  });
  it.each([0, -1, 4, 1.5, NaN])("rejects invalid quantity %s", qty => {
    expect(() => planTableTransfer([line], [{ lineId: "a", qty }])).toThrow();
  });
  it("rejects duplicate or missing lines and empty selections", () => {
    expect(() => planTableTransfer([line], [{ lineId: "a", qty: 1 }, { lineId: "a", qty: 1 }])).toThrow();
    expect(() => planTableTransfer([line], [{ lineId: "b", qty: 1 }])).toThrow();
    expect(() => planTableTransfer([line], [])).toThrow();
  });
});
