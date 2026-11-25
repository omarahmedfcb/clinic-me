// INVENTORY-DESIGN §2, §6: items, clinic-wide, with their stock per branch the caller reads. On-hand is the sum of the branch's movements,
// shortfalls included, so a shortfall reads negative until a purchase or an adjustment covers it; the reorder level falls back to 10%.
import { uuidv7 } from "uuidv7";
import { readBranches } from "../../common/branch-read.ts";
import { todayInClinic } from "../../common/clinic-time.ts";
import { injected } from "../../prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../prisma/with-tenant.ts";
import { batchWarning, isLow, reorderLevel } from "./domain/stock.ts";
import { dateOnly, guardedInventory, ok, refused, type InventoryCaller, type InventoryResult } from "./inventory-shared.ts";

export interface ItemInput { name?: string; unit?: string; brand?: string | null; barcode?: string | null; reorderLevel?: number | null; expiryWarningDays?: number; active?: boolean }
export interface BranchStock { branchId: string; branchName: string; onHand: number; reorderLevel: number | null; reorderSource: "SET" | "DEFAULT" | "NONE"; low: boolean;
  nearestExpiry: string | null; expiring: number; expired: number }

const clean = (text: string | null | undefined) => (text == null || text.trim() === "" ? null : text.trim());

export async function stockByBranch(tx: TransactionClient, itemIds: string[], timeZone: string, now: Date) {
  const readable = readBranches();
  const branches = await tx.branch.findMany({ where: readable === null ? {} : { id: { in: [...readable] } }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } });
  const ids = branches.map((b) => b.id);
  const sums = await tx.stockMovement.groupBy({ by: ["itemId", "branchId"], where: { itemId: { in: itemIds }, branchId: { in: ids } }, _sum: { quantity: true } });
  const purchases = await tx.stockMovement.findMany({ where: { itemId: { in: itemIds }, branchId: { in: ids }, kind: "PURCHASE", invoice: { void: { is: null } } },
    orderBy: { createdAt: "desc" }, select: { itemId: true, branchId: true, quantity: true } });
  const batches = await tx.stockBatch.findMany({ where: { itemId: { in: itemIds }, branchId: { in: ids }, remaining: { gt: 0 } }, select: { itemId: true, branchId: true, expiryDate: true, remaining: true } });
  const items = await tx.inventoryItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, reorderLevel: true, expiryWarningDays: true } });
  const today = todayInClinic(timeZone, now);
  const result = new Map<string, BranchStock[]>();
  for (const item of items) {
    result.set(item.id, branches.map((branch) => {
      const onHand = sums.find((s) => s.itemId === item.id && s.branchId === branch.id)?._sum.quantity ?? 0;
      const last = purchases.find((p) => p.itemId === item.id && p.branchId === branch.id)?.quantity ?? null;
      const reorder = reorderLevel(item.reorderLevel, last);
      const held = batches.filter((b) => b.itemId === item.id && b.branchId === branch.id);
      const warnings = held.map((b) => batchWarning(b.expiryDate === null ? null : dateOnly(b.expiryDate), b.remaining, item.expiryWarningDays, today));
      const dated = held.filter((b) => b.expiryDate !== null).map((b) => dateOnly(b.expiryDate!)).sort();
      return { branchId: branch.id, branchName: branch.name, onHand, reorderLevel: reorder.level, reorderSource: reorder.source, low: isLow(onHand, reorder.level),
        nearestExpiry: dated[0] ?? null, expiring: warnings.filter((w) => w === "EXPIRING").length, expired: warnings.filter((w) => w === "EXPIRED").length };
    }));
  }
  return result;
}

export async function listItems(caller: InventoryCaller, now: Date) {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const items = await tx.inventoryItem.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] });
    const { timezone } = await tx.tenant.findFirstOrThrow({ select: { timezone: true } });
    const stock = await stockByBranch(tx, items.map((i) => i.id), timezone, now);
    return items.map((item) => ({ id: item.id, name: item.name, unit: item.unit, brand: item.brand, barcode: item.barcode, reorderLevel: item.reorderLevel,
      expiryWarningDays: item.expiryWarningDays, active: item.active, stock: stock.get(item.id) ?? [] }));
  });
}

export async function itemByBarcode(caller: InventoryCaller, barcode: string): Promise<InventoryResult<{ id: string; name: string; unit: string }>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const item = await tx.inventoryItem.findFirst({ where: { barcode: barcode.trim() }, select: { id: true, name: true, unit: true } });
    return item === null ? refused("NOT_FOUND", { resource: "inventoryItem" }) : ok(item);
  });
}

export async function createItem(caller: InventoryCaller, input: Required<Pick<ItemInput, "name" | "unit">> & ItemInput): Promise<InventoryResult<{ id: string }>> {
  return guardedInventory(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    const id = uuidv7();
    await tx.inventoryItem.create({ data: injected({ id, name: input.name.trim(), unit: input.unit.trim(), brand: clean(input.brand), barcode: clean(input.barcode),
      reorderLevel: input.reorderLevel ?? null, expiryWarningDays: input.expiryWarningDays ?? 60 }) });
    return ok({ id });
  }));
}

export async function updateItem(caller: InventoryCaller, id: string, input: ItemInput): Promise<InventoryResult<{ id: string }>> {
  return guardedInventory(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    if ((await tx.inventoryItem.findFirst({ where: { id }, select: { id: true } })) === null) return refused("NOT_FOUND", { resource: "inventoryItem" });
    await tx.inventoryItem.update({ where: { id }, data: {
      ...(input.name === undefined ? {} : { name: input.name.trim() }),
      ...(input.unit === undefined ? {} : { unit: input.unit.trim() }),
      ...(input.brand === undefined ? {} : { brand: clean(input.brand) }),
      ...(input.barcode === undefined ? {} : { barcode: clean(input.barcode) }),
      ...(input.reorderLevel === undefined ? {} : { reorderLevel: input.reorderLevel }),
      ...(input.expiryWarningDays === undefined ? {} : { expiryWarningDays: input.expiryWarningDays }),
      ...(input.active === undefined ? {} : { active: input.active }),
    } });
    return ok({ id });
  }));
}

export async function itemHistory(caller: InventoryCaller, id: string) {
  const readable = readBranches();
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const item = await tx.inventoryItem.findFirst({ where: { id }, select: { id: true, name: true, unit: true } });
    if (item === null) return refused("NOT_FOUND", { resource: "inventoryItem" });
    const inBranches = readable === null ? {} : { branchId: { in: [...readable] } };
    const batches = await tx.stockBatch.findMany({ where: { itemId: id, ...inBranches }, orderBy: { createdAt: "desc" },
      include: { branch: { select: { name: true } }, invoice: { select: { supplierName: true, purchasedOn: true } } } });
    const movements = await tx.stockMovement.findMany({ where: { itemId: id, ...inBranches }, orderBy: { createdAt: "desc" }, take: 300,
      include: { createdBy: { select: { fullName: true } }, branch: { select: { name: true } } } });
    return ok({
      item,
      batches: batches.map((b) => ({ id: b.id, branchId: b.branchId, branchName: b.branch.name, quantity: b.quantity, remaining: b.remaining, unitPriceMinor: b.unitPriceMinor,
        expiryDate: b.expiryDate === null ? null : dateOnly(b.expiryDate), supplierName: b.invoice?.supplierName ?? null, purchasedOn: b.invoice === null ? null : dateOnly(b.invoice.purchasedOn) })),
      movements: movements.map((m) => ({ id: m.id, kind: m.kind, quantity: m.quantity, batchId: m.batchId, branchName: m.branch.name, reason: m.reason, by: m.createdBy.fullName,
        at: m.createdAt.toISOString() })),
    });
  });
}
