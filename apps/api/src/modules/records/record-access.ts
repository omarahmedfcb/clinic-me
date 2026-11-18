// CHARTS-DESIGN §11.0 (2026-11-18): every specialty record route asks here first. The caller reaches a record only through their own doctor
// record holding its specialty (an admin or owner too), for any patient. Never the role, never the request.
import type { RefusalParams } from "../../common/refusals.ts";
import type { TransactionClient } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { mayUse, type RecordKind } from "./record-rules.ts";

export type RecordRefusal = { code: "RECORD_NOT_YOUR_SPECIALTY"; params: RefusalParams };

export async function recordAccess(tx: TransactionClient, caller: CallerContext, kind: RecordKind): Promise<RecordRefusal | null> {
  const doctor = await tx.doctor.findFirst({ where: { membershipId: caller.membershipId }, select: { specialties: { select: { code: true } } } });
  return doctor !== null && mayUse(kind, doctor.specialties.map((specialty) => specialty.code)) ? null : { code: "RECORD_NOT_YOUR_SPECIALTY", params: {} };
}
