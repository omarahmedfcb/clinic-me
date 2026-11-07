// G1a: a clinic asks the operator to raise its doctor limit, branch-requests.ts' shape. One request may be pending at a
// time (a partial unique index); the clinic may withdraw it. The admin's button is G1c.
import { uuidv7 } from "uuidv7";
import type { RefusalCode, RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";

export interface LimitRequestCaller {
  tenantId: string;
  actor: ActorContext;
}

export interface DoctorLimitRequestView {
  id: string;
  requestedLimit: number;
  note: string | null;
  status: string;
  createdAt: Date;
  decidedAt: Date | null;
  decisionReason: string | null;
}

export type LimitRequestResult<T> = { ok: true; value: T } | { ok: false; code: RefusalCode; params: RefusalParams };

const VIEW = { id: true, requestedLimit: true, note: true, status: true, createdAt: true, decidedAt: true, decisionReason: true } as const;

export async function requestDoctorLimit(caller: LimitRequestCaller, input: { requestedLimit: number; note?: string }): Promise<LimitRequestResult<DoctorLimitRequestView>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const locked = await tx.$queryRaw<{ max_doctors: number }[]>`SELECT max_doctors FROM tenants WHERE id = ${caller.tenantId}::uuid FOR UPDATE`;
    const current = locked[0]?.max_doctors ?? 1;
    if (input.requestedLimit <= current) return { ok: false as const, code: "INVALID_FIELD" as const, params: { field: "requestedLimit" as const } };
    if ((await tx.doctorLimitRequest.count({ where: { status: "PENDING" } })) > 0) {
      return { ok: false as const, code: "ALREADY_IN_THAT_STATE" as const, params: { status: "PENDING" } };
    }
    const note = input.note?.trim() || null;
    const created = await tx.doctorLimitRequest.create({
      data: injected({ id: uuidv7(), requestedLimit: input.requestedLimit, note, requestedBy: caller.actor.userId }),
      select: VIEW,
    });
    return { ok: true as const, value: created };
  });
}

export async function listDoctorLimitRequests(caller: LimitRequestCaller): Promise<{ maxDoctors: number; requests: DoctorLimitRequestView[] }> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { maxDoctors: true } });
    const requests = await tx.doctorLimitRequest.findMany({ select: VIEW, orderBy: { createdAt: "desc" } });
    return { maxDoctors: tenant.maxDoctors, requests };
  });
}

export async function withdrawDoctorLimitRequest(caller: LimitRequestCaller, requestId: string): Promise<LimitRequestResult<DoctorLimitRequestView>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const found = await tx.doctorLimitRequest.findFirst({ where: { id: requestId }, select: { status: true } });
    if (found === null) return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "doctorLimitRequest" as const } };
    if (found.status !== "PENDING") return { ok: false as const, code: "ALREADY_DECIDED" as const, params: { status: found.status } };
    const withdrawn = await tx.doctorLimitRequest.update({
      where: { id: requestId },
      data: { status: "WITHDRAWN", decidedBy: caller.actor.userId, decidedAt: new Date() },
      select: VIEW,
    });
    return { ok: true as const, value: withdrawn };
  });
}
