// INVENTORY-DESIGN §2-3, §6, rulings §9 Q2-Q3: which batches a consumption draws from (earliest expiry first, expired skipped, undated
// last, the rest a shortfall), the default reorder level, and the warnings; pure, the clinic's today a parameter.

export interface BatchStock { id: string; expiryDate: string | null; remaining: number; createdAt: Date }
export interface Draw { batchId: string; quantity: number }
export interface Plan { draws: Draw[]; shortfall: number }

export const isExpired = (expiryDate: string | null, today: string): boolean => expiryDate !== null && expiryDate < today;

export function planConsumption(batches: readonly BatchStock[], quantity: number, today: string): Plan {
  const usable = batches
    .filter((b) => b.remaining > 0 && !isExpired(b.expiryDate, today))
    .sort((a, b) => (a.expiryDate ?? "9999-12-31").localeCompare(b.expiryDate ?? "9999-12-31") || a.createdAt.getTime() - b.createdAt.getTime());
  const draws: Draw[] = [];
  let left = quantity;
  for (const batch of usable) {
    if (left === 0) break;
    const take = Math.min(left, batch.remaining);
    draws.push({ batchId: batch.id, quantity: take });
    left -= take;
  }
  return { draws, shortfall: left };
}

export const defaultReorderLevel = (lastPurchasedQuantity: number | null): number | null =>
  lastPurchasedQuantity === null ? null : Math.ceil(lastPurchasedQuantity * 0.1);

export function reorderLevel(explicit: number | null, lastPurchasedQuantity: number | null): { level: number | null; source: "SET" | "DEFAULT" | "NONE" } {
  if (explicit !== null) return { level: explicit, source: "SET" };
  const fallback = defaultReorderLevel(lastPurchasedQuantity);
  return fallback === null ? { level: null, source: "NONE" } : { level: fallback, source: "DEFAULT" };
}

export const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export type BatchWarning = "EXPIRED" | "EXPIRING" | null;
export function batchWarning(expiryDate: string | null, remaining: number, warningDays: number, today: string): BatchWarning {
  if (expiryDate === null || remaining <= 0) return null;
  if (isExpired(expiryDate, today)) return "EXPIRED";
  return expiryDate <= addDays(today, warningDays) ? "EXPIRING" : null;
}

export const isLow = (onHand: number, level: number | null): boolean => onHand < 0 || (level !== null && onHand <= level);
