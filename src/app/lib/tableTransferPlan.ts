export type TransferLine = { id: string; quantity: number; totalCents: number; discountCents: number };
export type TransferPick = { lineId: string; qty: number };

// Pure validation and allocation. Persistence and stock attribution must occur
// in the same transaction before this plan can be exposed as an operation.
export function planTableTransfer(lines: TransferLine[], picks: TransferPick[]) {
  if (!picks.length) throw new Error("Selecciona productos");
  const byId = new Map(lines.map(line => [line.id, line]));
  const seen = new Set<string>();
  return picks.map(({ lineId, qty }) => {
    const line = byId.get(lineId);
    if (!line || seen.has(lineId) || !Number.isSafeInteger(qty) || qty < 1 || qty > line.quantity)
      throw new Error("La selección ha cambiado o no es válida");
    seen.add(lineId);
    const allocate = (amount: number) => Number((BigInt(amount) * BigInt(qty) * BigInt(2) + BigInt(line.quantity)) / (BigInt(2) * BigInt(line.quantity)));
    const total = allocate(line.totalCents);
    const discount = allocate(line.discountCents);
    return {
      lineId,
      moved: { quantity: qty, totalCents: total, discountCents: discount },
      remaining: { quantity: line.quantity - qty, totalCents: line.totalCents - total, discountCents: line.discountCents - discount },
    };
  });
}
