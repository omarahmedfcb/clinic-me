// Ruled 2026-11-26: a receipt's income by service type follows its bill's lines, shared out in proportion to each line's amount, largest
// remainder first so the shares sum to the receipt exactly. Signed adjustment lines and discounts fall pro rata; a line with no service is OTHER.
export interface IncomeLine { source: string; unitPriceMinor: number; quantity: number; service: { type: string } | null }

export function shareByType(amountMinor: number, lines: IncomeLine[]): Map<string, number> | null {
  const weights = new Map<string, number>();
  for (const line of lines) {
    if (line.source === "ADJUSTMENT") continue;
    const type = line.service?.type ?? "OTHER";
    weights.set(type, (weights.get(type) ?? 0) + line.unitPriceMinor * line.quantity);
  }
  const positive = [...weights].filter(([, weight]) => weight > 0);
  const total = positive.reduce((sum, [, weight]) => sum + weight, 0);
  if (total === 0) return null;
  const shares = positive.map(([type, weight]) => {
    const exact = (amountMinor * weight) / total;
    return { type, minor: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let left = amountMinor - shares.reduce((sum, share) => sum + share.minor, 0);
  for (const share of [...shares].sort((a, b) => b.remainder - a.remainder)) {
    if (left <= 0) break;
    share.minor += 1;
    left -= 1;
  }
  return new Map(shares.map((share) => [share.type, share.minor]));
}
