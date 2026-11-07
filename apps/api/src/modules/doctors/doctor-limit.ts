// G1a: room for one more active doctor under the clinic's allowance, checked under the clinic's row lock before the write.
// Any active doctor record counts (ruled 2026-11-03); the trigger doctors_within_max_doctors refuses it if this is skipped.
import type { TransactionClient } from "../../prisma/with-tenant.ts";

export type DoctorLimitRefusal = { ok: false; code: "DOCTOR_LIMIT_REACHED"; params: { limit: number } };

export async function refuseIfNoRoomForDoctor(tx: TransactionClient, tenantId: string): Promise<DoctorLimitRefusal | null> {
  const locked = await tx.$queryRaw<{ max_doctors: number }[]>`SELECT max_doctors FROM tenants WHERE id = ${tenantId}::uuid FOR UPDATE`;
  const limit = locked[0]?.max_doctors ?? 1;
  const active = await tx.doctor.count({ where: { isActive: true } });
  return active >= limit ? { ok: false, code: "DOCTOR_LIMIT_REACHED", params: { limit } } : null;
}
