type LastCustomerSummary = {
  orders: number;
  spentCents: number | null;
  avgTicketCents: number | null;
  lastOrderDate: string | null;
};

function nonnegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function lastCustomerSummary(value: unknown): LastCustomerSummary | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const summary = value as Record<string, unknown>;
  if (summary.source !== "Last.app" || !nonnegativeInteger(summary.orders)) return null;
  return {
    orders: summary.orders,
    spentCents: nonnegativeInteger(summary.spentCents) ? summary.spentCents : null,
    avgTicketCents: nonnegativeInteger(summary.avgTicketCents) ? summary.avgTicketCents : null,
    lastOrderDate: typeof summary.lastOrderDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(summary.lastOrderDate)
      ? summary.lastOrderDate
      : null,
  };
}

export function combinedCustomerTotals(
  current: { ordersCount: number; totalSpentCents: number; lastOrderAt: Date | null },
  legacy: LastCustomerSummary | null,
) {
  const historicalDate = legacy?.lastOrderDate
    ? new Date(`${legacy.lastOrderDate}T12:00:00Z`)
    : null;
  const lastOrderAt = historicalDate && historicalDate.getTime() > (current.lastOrderAt?.getTime() ?? -Infinity)
    ? historicalDate
    : current.lastOrderAt;
  return {
    ordersCount: current.ordersCount + (legacy?.orders ?? 0),
    totalSpentCents: current.totalSpentCents + (legacy?.spentCents ?? 0),
    lastOrderAt,
  };
}
