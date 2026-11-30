import { describe, expect, it } from "vitest";
import { CASH_PIN, EXISTING_CASH_PIN, canUseCashPin } from "../cashTerminal";
import { accessOf, canCancelOrder, parseEmployeePermissions } from "../roles";

describe("employee access", () => {
  const cashier = { role: "STORE_MANAGER", position: "CAJA", seesTakings: true };

  it("preserves legacy access and lets explicit denials override a role or a loan", () => {
    expect(canCancelOrder(cashier)).toBe(true);
    const employee = {
      ...cashier,
      cajaUntil: new Date(Date.now() + 60_000),
      employeePermissions: { caja: false, cobrar: false, anular: false, drawer: false, takings: false },
    };
    expect(accessOf(employee)).toMatchObject({ caja: false, cobrar: false, takings: false, drawer: false, manager: false, home: "mesas" });
    expect(canCancelOrder(employee)).toBe(false);
  });

  it("grants only the selected permissions and never grants manager privileges", () => {
    const cook = { role: "STORE_MANAGER", position: "COCINA", employeePermissions: { reports: true, facturas: true } };
    expect(accessOf(cook)).toMatchObject({ reports: true, facturas: true, caja: false, manager: false, station: "COCINA" });
    expect(parseEmployeePermissions({ manager: true })).toBeNull();
    expect(parseEmployeePermissions({ caja: "true" })).toBeNull();
    expect(parseEmployeePermissions(JSON.parse('{"__proto__":true}'))).toBeNull();
    expect(accessOf({ role: "TENANT_ADMIN", employeePermissions: { caja: false } }).caja).toBe(true);
  });

  it("requires four digits on assignment and supports six digits on existing accounts", () => {
    expect(CASH_PIN.test("0042")).toBe(true);
    expect(CASH_PIN.test("123456")).toBe(false);
    expect(EXISTING_CASH_PIN.test("123456")).toBe(true);
    expect(EXISTING_CASH_PIN.test("12345")).toBe(false);
    const employee = { ...cashier, active: true, storeId: "centro", cashPinHash: "hash" };
    expect(canUseCashPin(employee, "centro")).toBe(true);
    expect(canUseCashPin(employee, "norte")).toBe(false);
    expect(canUseCashPin({ ...employee, role: "TENANT_ADMIN" }, "centro")).toBe(false);
  });
});
