// INVENTORY-DESIGN §6: the admin's warnings, the stock report and the monthly movement report, values at each batch's own purchase price
// so they are exact; a shortfall has no batch and so no price, and is counted in quantity only. Only the branches the caller reads.
import { readBranches } from "../../common/branch-read.ts";
import { todayInClinic } from "../../common/clinic-time.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { batchWarning } from "./domain/stock.ts";
import { dateOnly } from "./inventory-shared.ts";
import { stockByBranch } from "./items.ts";
import type { InventoryCaller } from "./inventory-shared.ts";

const branchFilter = (branchId: string | undefined) => {
  const readable = readBranches();
  if (branchId !== undefined) return readable === null || readable.includes(branchId) ? { branchId } : { branchId: "00000000-0000-0000-0000-000000000000" };
  return readable === null ? {} : { branchId: { in: [...readable] } };
};

export async function warnings(caller: InventoryCaller, now: Date) {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const { timezone } = await tx.tenant.findFirstOrThrow({ select: { timezone: true } });
    const today = todayInClinic(timezone, now);
    const items = await tx.inventoryItem.findMany({ where: { active: true }, select: { id: true, name: true, unit: true, expiryWarningDays: true } });
    const stock = await stockByBranch(tx, items.map((i) => i.id), timezone, now);
    const low = items.flatMap((item) => (stock.get(item.id) ?? []).filter((s) => s.low).map((s) => ({ itemId: item.id, name: item.name, unit: item.unit, branchName: s.branchName,
      onHand: s.onHand, reorderLevel: s.reorderLevel })))
      .sort((a, b) => Number(b.onHand < 0) - Number(a.onHand < 0) || a.onHand - b.onHand);
    const batches = await tx.stockBatch.findMany({ where: { remaining: { gt: 0 }, expiryDate: { not: null }, ...branchFilter(undefined) },
      include: { item: { select: { name: true, unit: true, expiryWarningDays: true } }, branch: { select: { name: true } } }, orderBy: { expiryDate: "asc" } });
    const dated = batches.map((b) => ({ batchId: b.id, itemId: b.itemId, name: b.item.name, unit: b.item.unit, branchName: b.branch.name, remaining: b.remaining,
      expiryDate: dateOnly(b.expiryDate!), warning: batchWarning(dateOnly(b.expiryDate!), b.remaining, b.item.expiryWarningDays, today) }));
    return { low, expiring: dated.filter((b) => b.warning === "EXPIRING"), expired: dated.filter((b) => b.warning === "EXPIRED") };
  });
}

export async function stockReport(caller: InventoryCaller, branchId: string | undefined) {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const where = branchFilter(branchId);
    const items = await tx.inventoryItem.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, unit: true } });
    const sums = await tx.stockMovement.groupBy({ by: ["itemId"], where, _sum: { quantity: true } });
    const batches = await tx.stockBatch.findMany({ where: { ...where, remaining: { gt: 0 } }, select: { itemId: true, remaining: true, unitPriceMinor: true, expiryDate: true } });
    const { currency } = await tx.tenant.findFirstOrThrow({ select: { currency: true } });
    return { currency, rows: items.map((item) => {
      const held = batches.filter((b) => b.itemId === item.id);
      const dated = held.filter((b) => b.expiryDate !== null).map((b) => dateOnly(b.expiryDate!)).sort();
      return { itemId: item.id, name: item.name, unit: item.unit, onHand: sums.find((s) => s.itemId === item.id)?._sum.quantity ?? 0,
        valueMinor: held.reduce((sum, b) => sum + b.remaining * b.unitPriceMinor, 0), nearestExpiry: dated[0] ?? null };
    }).filter((r) => r.onHand !== 0 || r.valueMinor !== 0) };
  });
}

export interface MovementRow {
  itemId: string; name: string; unit: string; branchId: string; branchName: string;
  opening: number; purchased: number; consumed: number; adjustedIn: number; adjustedOut: number; shortfall: number; closing: number;
  openingMinor: number; purchasedMinor: number; consumedMinor: number; adjustedInMinor: number; adjustedOutMinor: number; closingMinor: number;
}

export async function movementReport(caller: InventoryCaller, month: string, branchId: string | undefined) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const { timezone, currency } = await tx.tenant.findFirstOrThrow({ select: { timezone: true, currency: true } });
    const moves = await tx.stockMovement.findMany({ where: { ...branchFilter(branchId), createdAt: { lt: new Date(Date.parse(`${next}T00:00:00Z`) + 86_400_000) } },
      include: { batch: { select: { unitPriceMinor: true } }, item: { select: { name: true, unit: true } }, branch: { select: { name: true } } } });
    const rows = new Map<string, MovementRow>();
    for (const move of moves) {
      const key = `${move.itemId}:${move.branchId}`;
      const row = rows.get(key) ?? { itemId: move.itemId, name: move.item.name, unit: move.item.unit, branchId: move.branchId, branchName: move.branch.name, opening: 0, purchased: 0,
        consumed: 0, adjustedIn: 0, adjustedOut: 0, shortfall: 0, closing: 0, openingMinor: 0, purchasedMinor: 0, consumedMinor: 0, adjustedInMinor: 0, adjustedOutMinor: 0, closingMinor: 0 };
      const day = todayInClinic(timezone, move.createdAt);
      if (day >= next) continue;
      const value = move.quantity * (move.batch?.unitPriceMinor ?? 0);
      const inMonth = day >= `${month}-01`;
      row.closing += move.quantity;
      row.closingMinor += value;
      if (!inMonth) { row.opening += move.quantity; row.openingMinor += value; }
      else if (move.kind === "PURCHASE" || move.kind === "VOID") { row.purchased += move.quantity; row.purchasedMinor += value; }
      else if (move.kind === "CONSUMPTION") { row.consumed -= move.quantity; row.consumedMinor -= value; }
      else if (move.kind === "SHORTFALL") row.shortfall -= move.quantity;
      else if (move.quantity > 0) { row.adjustedIn += move.quantity; row.adjustedInMinor += value; }
      else { row.adjustedOut -= move.quantity; row.adjustedOutMinor -= value; }
      rows.set(key, row);
    }
    return { currency, month, rows: [...rows.values()].filter((r) => r.closing !== 0 || r.opening !== 0 || r.purchased !== 0 || r.consumed !== 0 || r.shortfall !== 0
      || r.adjustedIn !== 0 || r.adjustedOut !== 0).sort((a, b) => a.name.localeCompare(b.name) || a.branchName.localeCompare(b.branchName)) };
  });
}
