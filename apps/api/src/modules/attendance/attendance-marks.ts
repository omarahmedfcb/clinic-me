// ATTENDANCE-DESIGN v2 §5: the grid is edited freely and every change is a new row with who and when; nothing is edited or deleted.
// The admin sets any state, marks a branch holiday, corrects a time, withdraws a mark, and adds a check-in and check-out to an empty day.
import { uuidv7 } from "uuidv7";
import { readBranchWhere, writeBranches } from "../../common/branch-read.ts";
import type { AttendanceDayState, AttendanceMarkKind } from "../../generated/prisma/enums.ts";
import { injected } from "../../prisma/injected.ts";
import { resolveBoundary } from "../appointments/domain/zoned-time.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { asDate, clinicTimeZone, guarded, ok, outOfReach, refused, type AttendanceCaller, type AttendanceResult } from "./attendance-shared.ts";
import type { Facts } from "./staff-link.ts";

export interface MarkInput {
  branchId: string; clinicDate: string; kind: Exclude<AttendanceMarkKind, "EXCUSE_LATENESS">; staffMemberId?: string | null; state?: AttendanceDayState | null;
  at?: string | null; sessionId?: string | null; withdrawsMarkId?: string | null; note?: string | null;
}

export async function addMark(caller: AttendanceCaller, input: MarkInput, facts: Facts): Promise<AttendanceResult<{ id: string }>> {
  if (!(writeBranches()?.includes(input.branchId) ?? true)) return refused("NOT_FOUND", { resource: "branch" });
  return guarded(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    if (input.staffMemberId != null && (await tx.staffMember.findFirst({ where: { id: input.staffMemberId, branchId: input.branchId, ...readBranchWhere("createdAt") }, select: { id: true } })) === null) {
      return refused("NOT_FOUND", { resource: "staffMember" });
    }
    if (input.withdrawsMarkId != null && (await tx.attendanceMark.findFirst({ where: { id: input.withdrawsMarkId, branchId: input.branchId }, select: { id: true } })) === null) {
      return refused("NOT_FOUND", { resource: "attendanceMark" });
    }
    let session: { id: string; checkedOutAt: Date | null } | null = null;
    if (input.sessionId != null) {
      session = await tx.attendanceSession.findFirst({ where: { id: input.sessionId, staffMemberId: input.staffMemberId ?? undefined, branchId: input.branchId }, select: { id: true, checkedOutAt: true } });
      if (session === null) return refused("NOT_FOUND", { resource: "attendanceSession" });
    }
    const id = uuidv7();
    const at = input.at == null ? null : new Date(input.at);
    await tx.attendanceMark.create({ data: injected({ id, staffMemberId: input.kind === "HOLIDAY" ? null : (input.staffMemberId ?? null), branchId: input.branchId,
      clinicDate: asDate(input.clinicDate), kind: input.kind, dayState: input.kind === "STATE" ? (input.state ?? null) : null, at, sessionId: input.sessionId ?? null,
      withdrawsMarkId: input.withdrawsMarkId ?? null, note: input.note?.trim() ? input.note.trim() : null, markedByUserId: caller.actor.userId }) });
    if (input.kind === "CHECK_OUT_SET" && session !== null && session.checkedOutAt === null && at !== null) {
      await tx.attendanceSession.update({ where: { id: session.id }, data: { checkedOutAt: at, outMode: "ADMIN", outActorUserId: caller.actor.userId,
        outIp: facts.ip.slice(0, 64), outUserAgent: facts.userAgent.slice(0, 300) } });
    }
    return ok({ id });
  }));
}

export async function addSession(caller: AttendanceCaller, input: { staffMemberId: string; clinicDate: string; checkIn: string; checkOut: string | null }, facts: Facts):
  Promise<AttendanceResult<{ id: string }>> {
  return guarded(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    const staff = await tx.staffMember.findFirst({ where: { id: input.staffMemberId }, select: { id: true, branchId: true } });
    const out = await outOfReach(tx, caller, "staff_members", staff, "staffMember");
    if (out !== null || staff === null) return out ?? refused("NOT_FOUND", { resource: "staffMember" });
    const zone = await clinicTimeZone(tx);
    const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
    const inAt = resolveBoundary(input.clinicDate, minutes(input.checkIn), zone, "start");
    const outAt = input.checkOut === null ? null : resolveBoundary(input.clinicDate, minutes(input.checkOut), zone, "end");
    if (outAt !== null && outAt <= inAt) return refused("INVALID_FIELD", { field: "shiftEnd" });
    const id = uuidv7();
    const who = { actor: caller.actor.userId, ip: facts.ip.slice(0, 64), ua: facts.userAgent.slice(0, 300) };
    await tx.attendanceSession.create({ data: injected({ id, staffMemberId: staff.id, branchId: staff.branchId, clinicDate: asDate(input.clinicDate), checkedInAt: inAt,
      checkedOutAt: outAt, inMode: "ADMIN", inActorUserId: who.actor, inIp: who.ip, inUserAgent: who.ua,
      ...(outAt === null ? {} : { outMode: "ADMIN" as const, outActorUserId: who.actor, outIp: who.ip, outUserAgent: who.ua }) }) });
    return ok({ id });
  }));
}
