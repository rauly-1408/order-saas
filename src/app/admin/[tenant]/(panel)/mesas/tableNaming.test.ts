import { describe, expect, it } from "vitest";
import { nextTableName } from "./tableNaming";

describe("nextTableName", () => {
  it("sugiere T12 después de T11 y no trata mesas de salón como taburetes", () => {
    expect(nextTableName(["2", "13", "PRESIDENCIA", "T10", "t11"], true)).toBe("T12");
  });
  it("las series de mesas y taburetes no se mezclan", () => {
    expect(nextTableName(["2", "13", "T15"], false)).toBe("14");
    expect(nextTableName(["2", "SILLONES"], true)).toBe("T1");
    expect(nextTableName([], false)).toBe("1");
  });
});
