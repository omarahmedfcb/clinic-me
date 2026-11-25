// INVENTORY-DESIGN §6, ruling §9 Q4: an adjustment by the admin names a batch, a signed quantity and a required reason; down never below
// zero (the database's CHECK), up into the batch, or into a new batch valued at the item's last price. A move between branches is two.
import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { asDate, guardedInventory, ok, outOfReach, refused, type InventoryCaller, type InventoryResult } from "./inventory-shared.ts";
import { writeBranches } from "../../common/branch-read.ts";

export interface AdjustmentInput {
  itemId: string; branchId: string; quantity: number; reason: string;
  batchId?: string | null; newBatchExpiry?: string | null;
}

export async function adjustStock(caller: InventoryCaller, input: AdjustmentInput): Promise<InventoryResult<{ batchId: string }>> {
  if (input.quantity === 0) return refused("INVALID_FIELD", { field: "quantity" });
  return guardedInventory(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    let batchId: string;
    if (input.batchId != null) {
      const batch = await tx.stockBatch.findFirst({ where: { id: input.batchId, itemId: input.itemId }, select: { id: true, branchId: true } });
      const out = await outOfReach(tx, caller, "stock_batches", batch, "stockBatch");
      if (out !== null || batch === null) return out ?? refused("NOT_FOUND", { resource: "stockBatch" });
      batchId = batch.id;
    } else {
      if (input.quantity < 0) return refused("NOT_FOUND", { resource: "stockBatch" });
      if (!(writeBranches()?.includes(input.branchId) ?? true)) return refused("NOT_FOUND", { resource: "branch" });
      if ((await tx.inventoryItem.findFirst({ where: { id: input.itemId }, select: { id: true } })) === null) return refused("NOT_FOUND", { resource: "inventoryItem" });
      const last = await tx.stockBatch.findFirst({ where: { itemId: input.itemId, invoiceId: { not: null } }, orderBy: { createdAt: "desc" }, select: { unitPriceMinor: true } });
      batchId = uuidv7();
      await tx.stockBatch.create({ data: injected({ id: batchId, itemId: input.itemId, branchId: input.branchId, quantity: input.quantity,
        unitPriceMinor: last?.unitPriceMinor ?? 0, expiryDate: input.newBatchExpiry ? asDate(input.newBatchExpiry) : null }) });
    }
    const branchId = (await tx.stockBatch.findFirstOrThrow({ where: { id: batchId }, select: { branchId: true } })).branchId;
    await tx.stockMovement.create({ data: injected({ id: uuidv7(), batchId, itemId: input.itemId, branchId, kind: "ADJUSTMENT", quantity: input.quantity,
      reason: input.reason.trim(), createdByUserId: caller.actor.userId }) });
    return ok({ batchId });
  }));
}
