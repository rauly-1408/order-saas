// Los nombres son únicos por local, incluso entre zonas distintas.
export function nextTableName(names: string[], stool: boolean): string {
  const numbers = names.map((name) => {
    const match = (stool ? /^T(\d+)$/i : /^(\d+)$/).exec(name.trim());
    return match ? Number(match[1]) : 0;
  });
  const last = numbers.reduce((max, number) => Number.isSafeInteger(number) ? Math.max(max, number) : max, 0);
  const prefix = stool ? "T" : "";
  if (last < Number.MAX_SAFE_INTEGER) return `${prefix}${last + 1}`;
  const used = new Set(names.map((name) => name.trim().toUpperCase()));
  let number = 1;
  while (used.has(`${prefix}${number}`)) number++;
  return `${prefix}${number}`;
}
