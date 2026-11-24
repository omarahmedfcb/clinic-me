// ATTENDANCE-DESIGN v2 §4: requests from the staff page, decided once by the admin or the owner. Approval writes its mark in the same
// transaction (V for a leave day, excused lateness for a late arrival); rejection carries a note.
import { uuidv7 } from "uuidv7";
import { readBranches, readBranchWhere } from "../../common/branch-read.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { resolveBoundary } from "../appointments/domain/zoned-time.ts";
import { clinicTimeZone, dateOnly, guarded, ok, outOfReach, refused, type AttendanceCaller, type AttendanceResult } from "./attendance-shared.ts";

export async function listRequests(caller: AttendanceCaller, pendingOnly: boolean) {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const rows = await tx.attendanceRequest.findMany({
      where: { ...readBranchWhere("createdAt"), ...(pendingOnly ? { decision: { is: null } } : {}) }, orderBy: { createdAt: "desc" }, take: 200,
      include: { staffMember: { select: { fullName: true } }, branch: { select: { name: true } },
        decision: { include: { decidedBy: { select: { fullName: true } } } } },
    });
    return rows.map((r) => ({ id: r.id, staffMemberId: r.staffMemberId, fullName: r.staffMember.fullName, branchName: r.branch.name, kind: r.kind,
      clinicDate: dateOnly(r.clinicDate), expectedTime: r.expectedTime?.toISOString().slice(11, 16) ?? null, note: r.note, createdAt: r.createdAt.toISOString(),
      status: r.decision?.decision ?? "PENDING", decisionNote: r.decision?.note ?? null, decidedBy: r.decision?.decidedBy.fullName ?? null }));
  });
}

export async function pendingCount(caller: AttendanceCaller): Promise<{ pending: number }> {
  const readable = readBranches();
  return withTenant(caller.tenantId, caller.actor, async (tx) => ({
    pending: await tx.attendanceRequest.count({ where: { decision: { is: null }, ...(readable === null ? {} : { branchId: { in: [...readable] } }) } }),
  }));
}

export async function decideRequest(caller: AttendanceCaller, requestId: string, input: { decision: "APPROVED" | "REJECTED"; note?: string }):
  Promise<AttendanceResult<{ decided: true }>> {
  const note = input.note?.trim() ? input.note.trim() : null;
  if (input.decision === "REJECTED" && note === null) return refused("INVALID_FIELD", { field: "notes" });
  return guarded(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    const request = await tx.attendanceRequest.findFirst({ where: { id: requestId }, select: { id: true, branchId: true, staffMemberId: true, kind: true, clinicDate: true,
      expectedTime: true, decision: { select: { id: true } } } });
    const out = await outOfReach(tx, caller, "attendance_requests", request, "attendanceRequest");
    if (out !== null || request === null) return out ?? refused("NOT_FOUND", { resource: "attendanceRequest" });
    if (request.decision !== null) return refused("ALREADY_IN_THAT_STATE");
    let markId: string | null = null;
    if (input.decision === "APPROVED") {
      markId = uuidv7();
      const until = request.expectedTime === null ? null : resolveBoundary(dateOnly(request.clinicDate),
        request.expectedTime.getUTCHours() * 60 + request.expectedTime.getUTCMinutes(), await clinicTimeZone(tx), "start");
      await tx.attendanceMark.create({ data: injected({ id: markId, staffMemberId: request.staffMemberId, branchId: request.branchId, clinicDate: request.clinicDate,
        kind: request.kind === "LEAVE" ? "STATE" : "EXCUSE_LATENESS", dayState: request.kind === "LEAVE" ? "LEAVE" : null, at: until, requestId: request.id, note,
        markedByUserId: caller.actor.userId }) });
    }
    await tx.attendanceRequestDecision.create({ data: injected({ id: uuidv7(), requestId: request.id, decision: input.decision, note, markId, decidedByUserId: caller.actor.userId }) });
    return ok({ decided: true as const });
  }));
}
