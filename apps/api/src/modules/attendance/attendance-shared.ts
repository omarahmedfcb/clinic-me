// ATTENDANCE-DESIGN: what every attendance service shares. The database refuses a locked month, a second open session and a bad link by
// trigger and index; refusalFromDatabase() turns those into the same refusals the services return, so a race reads like the rule.
import { refusedOutOfBranch } from "../../common/branch-refusal.ts";
import type { RefusalCode, RefusalParams, ResourceName } from "../../common/refusals.ts";
import type { MembershipRole } from "../../generated/prisma/enums.ts";
import type { TransactionClient } from "../../prisma/with-tenant.ts";
import type { ActorContext } from "../../prisma/with-tenant.ts";

export interface AttendanceCaller { tenantId: string; actor: ActorContext; role: MembershipRole; membershipId: string }
export type AttendanceResult<T> = { ok: true; value: T } | { ok: false; code: RefusalCode; params: RefusalParams };
export const refused = (code: RefusalCode, params: RefusalParams = {}) => ({ ok: false as const, code, params });
export const ok = <T>(value: T) => ({ ok: true as const, value });

export async function outOfReach(tx: TransactionClient, caller: AttendanceCaller, table: string, row: { id: string; branchId: string } | null, resource: ResourceName): Promise<AttendanceResult<never> | null> {
  if (row === null || (await refusedOutOfBranch(tx, caller, { table, id: row.id, branchId: row.branchId }))) return refused("NOT_FOUND", { resource });
  return null;
}

const BY_CONSTRAINT: Record<string, RefusalCode> = { attendance_month_locked: "MONTH_LOCKED" };
const BY_UNIQUE_FIELD: Record<string, RefusalCode> = { staff_member_id: "ALREADY_IN_THAT_STATE", request_id: "ALREADY_IN_THAT_STATE" };

export function refusalFromDatabase(error: unknown): AttendanceResult<never> | null {
  const meta = JSON.stringify((error as { meta?: unknown }).meta ?? null);
  if ((error as { code?: unknown }).code === "P2002") {
    const field = Object.keys(BY_UNIQUE_FIELD).find((name) => meta.includes(name));
    return field === undefined ? null : refused(BY_UNIQUE_FIELD[field]!);
  }
  const text = `${(error as Error | null)?.message ?? ""} ${meta}`;
  const hit = Object.keys(BY_CONSTRAINT).find((name) => text.includes(name));
  return hit === undefined ? null : refused(BY_CONSTRAINT[hit]!);
}

export async function guarded<T>(work: () => Promise<AttendanceResult<T>>): Promise<AttendanceResult<T>> {
  try {
    return await work();
  } catch (error) {
    const known = refusalFromDatabase(error);
    if (known !== null) return known;
    throw error;
  }
}

export const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const MONTH = /^\d{4}-\d{2}$/;
export const dateOnly = (value: Date) => value.toISOString().slice(0, 10);
export const asDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

export async function clinicTimeZone(tx: TransactionClient): Promise<string> {
  return (await tx.tenant.findFirstOrThrow({ select: { timezone: true } })).timezone;
}
