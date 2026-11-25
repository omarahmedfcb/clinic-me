// INVENTORY-DESIGN §3, §5, rulings §9 Q2-Q3: inside the completion transaction, each consumable draws from the visit's branch earliest
// expiry first, expired skipped, and what stock cannot cover is a SHORTFALL; completion is never refused, and the unique key draws once.
import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import type { TransactionClient } from "../../prisma/with-tenant.ts";
import { planConsumption } from "./domain/stock.ts";
import { dateOnly } from "./inventory-shared.ts";

export async function consumeForVisit(tx: TransactionClient, input: { visitId: string; branchId: string; userId: string; today: string }): Promise<{ shortfalls: number }> {
  const lines = await tx.visitConsumable.findMany({ where: { visitId: input.visitId }, select: { itemId: true, quantity: true } });
  let shortfalls = 0;
  for (const line of lines) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${input.branchId}:${line.itemId}`}, 0))`;
    const batches = await tx.stockBatch.findMany({ where: { itemId: line.itemId, branchId: input.branchId, remaining: { gt: 0 } },
      select: { id: true, expiryDate: true, remaining: true, createdAt: true } });
    const plan = planConsumption(batches.map((b) => ({ id: b.id, expiryDate: b.expiryDate === null ? null : dateOnly(b.expiryDate), remaining: b.remaining, createdAt: b.createdAt })),
      line.quantity, input.today);
    for (const draw of plan.draws) {
      await tx.stockMovement.create({ data: injected({ id: uuidv7(), batchId: draw.batchId, itemId: line.itemId, branchId: input.branchId, kind: "CONSUMPTION",
        quantity: -draw.quantity, visitId: input.visitId, createdByUserId: input.userId }) });
    }
    if (plan.shortfall > 0) {
      shortfalls += 1;      await tx.stockMovement.create({ data: injected({ id: uuidv7(), itemId: line.itemId, branchId: input.branchId, kind: "SHORTFALL", quantity: -plan.shortfall,
        visitId: input.visitId, createdByUserId: input.userId }) });
    }
  }
  return { shortfalls };
}
