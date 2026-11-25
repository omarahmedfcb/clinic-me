// INVENTORY-DESIGN: what the inventory services share: the result shape, the branch refusal recorded as attendance records it, and the
// database's own constraints turned into the refusals the services return, so a race reads like the rule.
import { HttpException } from "@nestjs/common";
import { refusal, type RefusalCode } from "../../common/refusals.ts";
import { STATUS } from "../attendance/attendance.controller.ts";
export { ok, outOfReach, refused, type AttendanceCaller as InventoryCaller, type AttendanceResult as InventoryResult } from "../attendance/attendance-shared.ts";
import { refused, type AttendanceResult } from "../attendance/attendance-shared.ts";

const BY_CONSTRAINT: Record<string, RefusalCode> = {
  purchase_invoice_voids_unused: "INVOICE_ALREADY_USED",
  stock_batches_remaining_never_negative: "ADJUSTMENT_EXCEEDS_BATCH",
  visit_consumables_frozen: "ALREADY_COMPLETED",
};

export function inventoryRefusal(error: unknown): AttendanceResult<never> | null {
  const meta = JSON.stringify((error as { meta?: unknown }).meta ?? null);
  if ((error as { code?: unknown }).code === "P2002") {
    if (meta.includes("barcode")) return refused("BARCODE_TAKEN");
    if (meta.includes("invoice_id")) return refused("ALREADY_IN_THAT_STATE");
    return null;
  }
  const text = `${(error as Error | null)?.message ?? ""} ${meta}`;
  const hit = Object.keys(BY_CONSTRAINT).find((name) => text.includes(name));
  return hit === undefined ? null : refused(BY_CONSTRAINT[hit]!);
}

export async function guardedInventory<T>(work: () => Promise<AttendanceResult<T>>): Promise<AttendanceResult<T>> {
  try {
    return await work();
  } catch (error) {
    const known = inventoryRefusal(error);
    if (known !== null) return known;
    throw error;
  }
}

const HTTP_STATUS: Record<string, number> = { ...STATUS, BARCODE_TAKEN: 409, INVOICE_ALREADY_USED: 409 };
export function unwrap<T>(result: AttendanceResult<T>): T {
  if (result.ok) return result.value;
  throw new HttpException(refusal(result.code, result.params), HTTP_STATUS[result.code] ?? 422);
}

export const dateOnly =(value: Date): string => value.toISOString().slice(0, 10);
export const asDate = (day: string): Date => new Date(`${day}T00:00:00.000Z`);
