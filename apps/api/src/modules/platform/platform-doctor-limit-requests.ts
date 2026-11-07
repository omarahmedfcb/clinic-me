// G1a: the operator's queue of requests to raise a clinic's doctor limit, platform-branch-requests.ts' shape. Read across
// clinics through platform_doctor_limit_requests(); an approval raises the limit through changeDoctorLimit and names it.
import type { RefusalParams } from "../../common/refusals.ts";
import { withPlatformActor, withTenant, type ActorContext } from "../../prisma/with-tenant.ts";
import { changeDoctorLimit } from "./platform-doctor-limit.ts";

export interface QueuedDoctorLimitRequest {
  id: string;
  tenantId: string;
  clinicName: string;
  status: string;
  requestedLimit: number;
  currentLimit: number;
  activeDoctors: number;
  note: string | null;
  requestedByName: string;
  createdAt: Date;
  decidedAt: Date | null;
  decisionReason: string | null;
}

export type DoctorLimitDecision =
  | { ok: true; value: { id: string; tenantId: string; status: "APPROVED" | "REJECTED"; maxDoctors: number } }
  | { ok: false; code: "NOT_FOUND" | "ALREADY_DECIDED" | "REASON_REQUIRED" | "ALREADY_IN_THAT_STATE"; params: RefusalParams };

export async function listDoctorLimitRequestQueue(actor: ActorContext): Promise<QueuedDoctorLimitRequest[]> {
  return withPlatformActor(actor, (tx) =>
    tx.$queryRaw<QueuedDoctorLimitRequest[]>`
      SELECT id, tenant_id AS "tenantId", clinic_name AS "clinicName", status::text AS status, requested_limit AS "requestedLimit",
             current_limit AS "currentLimit", active_doctors AS "activeDoctors", note, requested_by_name AS "requestedByName",
             created_at AS "createdAt", decided_at AS "decidedAt", decision_reason AS "decisionReason"
        FROM platform_doctor_limit_requests()`,
  );
}

export async function decideDoctorLimitRequest(actor: ActorContext, requestId: string, input: { approve: boolean; reason?: string }): Promise<DoctorLimitDecision> {
  const reason = input.reason?.trim() ?? "";
  if (!input.approve && reason === "") return { ok: false, code: "REASON_REQUIRED", params: {} };
  const queued = (await listDoctorLimitRequestQueue(actor)).find((request) => request.id === requestId);
  if (queued === undefined) return { ok: false, code: "NOT_FOUND", params: { resource: "doctorLimitRequest" } };

  return withTenant<DoctorLimitDecision>(queued.tenantId, actor, async (tx) => {
    const rows = await tx.$queryRaw<{ status: string; requested_limit: number }[]>`
      SELECT status::text AS status, requested_limit FROM doctor_limit_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
    const request = rows[0];
    if (request === undefined) return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "doctorLimitRequest" as const } };
    if (request.status !== "PENDING") return { ok: false as const, code: "ALREADY_DECIDED" as const, params: { status: request.status } };
    const decided = { decidedBy: actor.userId, decidedAt: new Date(), decisionReason: reason === "" ? null : reason };

    if (!input.approve) {
      await tx.doctorLimitRequest.update({ where: { id: requestId }, data: { status: "REJECTED", ...decided } });
      return { ok: true as const, value: { id: requestId, tenantId: queued.tenantId, status: "REJECTED" as const, maxDoctors: queued.currentLimit } };
    }
    const current = (await tx.$queryRaw<{ max_doctors: number }[]>`SELECT max_doctors FROM tenants WHERE id = ${queued.tenantId}::uuid FOR UPDATE`)[0]?.max_doctors;
    if (current !== undefined && request.requested_limit <= current) {
      return { ok: false as const, code: "ALREADY_IN_THAT_STATE" as const, params: { status: String(current) } };
    }
    const changed = await changeDoctorLimit(tx, queued.tenantId, actor, request.requested_limit, reason === "" ? `doctor limit request ${requestId}` : reason);
    if (!changed.ok) {
      return changed.code === "NOT_FOUND"
        ? { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "clinic" as const } }
        : { ok: false as const, code: "ALREADY_IN_THAT_STATE" as const, params: { status: String(changed.previousLimit) } };
    }
    await tx.doctorLimitRequest.update({ where: { id: requestId }, data: { status: "APPROVED", limitChangeId: changed.value.changeId, ...decided } });
    return { ok: true as const, value: { id: requestId, tenantId: queued.tenantId, status: "APPROVED" as const, maxDoctors: changed.value.maxDoctors } };
  });
}
