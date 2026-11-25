// INVENTORY-DESIGN §5: the doctor's «المستلزمات» on a visit, under visits.write: saved with the draft and rewritten freely until completion,
// frozen after it by the database's trigger; the picker says whether the visit's branch holds stock, never a price or a patient's count.
import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { resolveAccess } from "../clinical/clinical.access.ts";
import { claimDraft, type ProcedureRefusal } from "../clinical/visit-procedures.ts";
import { visitScope } from "../clinical/visit-scope.ts";

type Result<T> = { ok: true; value: T } | { ok: false; refusal: ProcedureRefusal };
export interface ConsumablesView {
  status: string; lines: { itemId: string; name: string; unit: string; quantity: number }[];
  items: { id: string; name: string; unit: string; barcode: string | null; inStock: boolean }[];
}

export async function getConsumables(caller: CallerContext, appointmentId: string, visitId: string, now: Date): Promise<Result<ConsumablesView>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const resolved = await resolveAccess(tx, caller, appointmentId, now);
    if (!resolved.ok) return { ok: false as const, refusal: resolved.refusal };
    if (resolved.access.callerDoctorId === null) return { ok: false as const, refusal: { code: "NOT_A_DOCTOR" as const, params: {} } };
    const visit = await tx.visit.findFirst({ where: { id: visitId, appointmentId, ...visitScope(caller) }, select: { status: true, branchId: true } });
    if (visit === null) return { ok: false as const, refusal: { code: "NOT_FOUND" as const, params: { resource: "visit" as const } } };
    const lines = await tx.visitConsumable.findMany({ where: { visitId }, orderBy: { createdAt: "asc" }, include: { item: { select: { name: true, unit: true } } } });
    const items = await tx.inventoryItem.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, unit: true, barcode: true } });
    const stocked = await tx.stockBatch.groupBy({ by: ["itemId"], where: { branchId: visit.branchId, remaining: { gt: 0 } }, _sum: { remaining: true } });
    const inStock = new Set(stocked.map((s) => s.itemId));
    return { ok: true as const, value: {
      status: visit.status,
      lines: lines.map((l) => ({ itemId: l.itemId, name: l.item.name, unit: l.item.unit, quantity: l.quantity })),
      items: items.map((i) => ({ ...i, inStock: inStock.has(i.id) })),
    } };
  });
}

export async function setConsumables(caller: CallerContext, appointmentId: string, visitId: string, lines: { itemId: string; quantity: number }[], now: Date):
  Promise<Result<{ saved: number }>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const claimed = await claimDraft(tx, caller, appointmentId, visitId, now);
    if (!claimed.ok) return { ok: false as const, refusal: claimed.refusal };
    const itemIds = [...new Set(lines.map((l) => l.itemId))];
    if ((await tx.inventoryItem.count({ where: { id: { in: itemIds }, active: true } })) !== itemIds.length) {
      return { ok: false as const, refusal: { code: "NOT_FOUND" as const, params: { resource: "inventoryItem" as const } } };
    }
    await tx.visitConsumable.deleteMany({ where: { visitId } });
    const merged = new Map<string, number>();
    for (const line of lines) merged.set(line.itemId, (merged.get(line.itemId) ?? 0) + line.quantity);
    for (const [itemId, quantity] of merged) await tx.visitConsumable.create({ data: injected({ id: uuidv7(), visitId, itemId, quantity }) });
    return { ok: true as const, value: { saved: merged.size } };
  });
}
