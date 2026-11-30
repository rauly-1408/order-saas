export const CASH_DENOMINATIONS = [50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];
export const MAX_CASH_CENTS = 10_000_000;

export function cashDenominations(value: unknown, expected: number): Record<string, number> | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Revisa las denominaciones");
  let sum = 0;
  const counts: Record<string, number> = {};
  for (const [key, count] of Object.entries(value)) {
    if (!CASH_DENOMINATIONS.some((denomination) => String(denomination) === key) || !Number.isInteger(count) || count < 0 || count > 9999) throw new Error("Revisa las denominaciones");
    if (count) counts[key] = count;
    sum += Number(key) * count;
  }
  if (sum !== expected) throw new Error("La suma por denominaciones no coincide con el total");
  return counts;
}
