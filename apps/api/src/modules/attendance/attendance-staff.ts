// ATTENDANCE-DESIGN v2 §1: staff registered by the admin with no login, and each branch's working week, point and radius, under
// attendance.manage. A record or branch outside the caller's branches reads as missing, and a write to one is recorded as a refusal.
import { uuidv7 } from "uuidv7";
import { readBranches, readBranchWhere, writeBranches } from "../../common/branch-read.ts";
import { injected } from "../../prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../prisma/with-tenant.ts";
import { normalisePhone } from "../auth/phone.ts";
import { guarded, ok, outOfReach, refused, type AttendanceCaller, type AttendanceResult } from "./attendance-shared.ts";

export interface StaffRow {
  id: string; fullName: string; branchId: string; branchName: string; whatsappE164: string; shiftStart: string; shiftEnd: string; restWeekday: number;
  active: boolean; enrolled: boolean; link: { issuedAt: string; bound: boolean } | null;
}
export interface StaffInput { fullName?: string; whatsapp?: string; shiftStart?: string; shiftEnd?: string; restWeekday?: number; active?: boolean }

const hhmm = (time: Date) => time.toISOString().slice(11, 16);
const asTime = (value: string) => new Date(`1970-01-01T${value}:00Z`);
const mayWrite = (branchId: string) => writeBranches()?.includes(branchId) ?? true;

async function phoneFor(tx: TransactionClient, typed: string): Promise<string | null> {
  const { country } = await tx.tenant.findFirstOrThrow({ select: { country: true } });
  return normalisePhone(typed, country as "EG" | "SA" | "AE");
}

export async function listStaff(caller: AttendanceCaller): Promise<StaffRow[]> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const rows = await tx.staffMember.findMany({
      where: readBranchWhere("createdAt"), orderBy: [{ active: "desc" }, { fullName: "asc" }],
      select: { id: true, fullName: true, branchId: true, branch: { select: { name: true } }, whatsappE164: true, shiftStart: true, shiftEnd: true, restWeekday: true,
        active: true, enrolledAt: true, links: { where: { revokedAt: null }, select: { createdAt: true, deviceHash: true } } },
    });
    return rows.map((row) => ({
      id: row.id, fullName: row.fullName, branchId: row.branchId, branchName: row.branch.name, whatsappE164: row.whatsappE164, shiftStart: hhmm(row.shiftStart),
      shiftEnd: hhmm(row.shiftEnd), restWeekday: row.restWeekday, active: row.active, enrolled: row.enrolledAt !== null,
      link: row.links[0] === undefined ? null : { issuedAt: row.links[0].createdAt.toISOString(), bound: row.links[0].deviceHash !== null },
    }));
  });
}

export async function createStaff(caller: AttendanceCaller, input: Required<Omit<StaffInput, "active">> & { branchId: string }): Promise<AttendanceResult<{ id: string }>> {
  if (!mayWrite(input.branchId)) return refused("NOT_FOUND", { resource: "branch" });
  return guarded(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    if ((await tx.branch.findFirst({ where: { id: input.branchId }, select: { id: true } })) === null) return refused("NOT_FOUND", { resource: "branch" });
    const whatsappE164 = await phoneFor(tx, input.whatsapp);
    if (whatsappE164 === null) return refused("INVALID_FIELD", { field: "phone" });
    if (input.shiftEnd <= input.shiftStart) return refused("INVALID_FIELD", { field: "shiftEnd" });
    const id = uuidv7();
    await tx.staffMember.create({ data: injected({ id, branchId: input.branchId, fullName: input.fullName.trim(), whatsappE164, shiftStart: asTime(input.shiftStart),
      shiftEnd: asTime(input.shiftEnd), restWeekday: input.restWeekday }) });
    return ok({ id });
  }));
}

export async function updateStaff(caller: AttendanceCaller, id: string, input: StaffInput): Promise<AttendanceResult<{ id: string }>> {
  return guarded(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    const row = await tx.staffMember.findFirst({ where: { id }, select: { id: true, branchId: true, shiftStart: true, shiftEnd: true } });
    const out = await outOfReach(tx, caller, "staff_members", row, "staffMember");
    if (out !== null || row === null) return out ?? refused("NOT_FOUND", { resource: "staffMember" });
    const whatsappE164 = input.whatsapp === undefined ? undefined : await phoneFor(tx, input.whatsapp);
    if (whatsappE164 === null) return refused("INVALID_FIELD", { field: "phone" });
    if ((input.shiftEnd ?? hhmm(row.shiftEnd)) <= (input.shiftStart ?? hhmm(row.shiftStart))) return refused("INVALID_FIELD", { field: "shiftEnd" });
    await tx.staffMember.update({ where: { id }, data: {
      ...(input.fullName === undefined ? {} : { fullName: input.fullName.trim() }),
      ...(whatsappE164 === undefined ? {} : { whatsappE164 }),
      ...(input.shiftStart === undefined ? {} : { shiftStart: asTime(input.shiftStart) }),
      ...(input.shiftEnd === undefined ? {} : { shiftEnd: asTime(input.shiftEnd) }),
      ...(input.restWeekday === undefined ? {} : { restWeekday: input.restWeekday }),
      ...(input.active === undefined ? {} : { active: input.active }),
    } });
    return ok({ id });
  }));
}

export async function listPoints(caller: AttendanceCaller) {
  const readable = readBranches();
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const rows = await tx.branch.findMany({ where: readable === null ? {} : { id: { in: [...readable] } }, orderBy: { createdAt: "asc" },
      select: { id: true, name: true, latitude: true, longitude: true, attendanceLatitude: true, attendanceLongitude: true, attendanceRadiusM: true,
        attendanceWeekDays: true, attendanceClosedWeekdays: true } });
    const num = (value: unknown) => (value === null ? null : Number(value));
    return rows.map((row) => ({ branchId: row.id, name: row.name, latitude: num(row.attendanceLatitude), longitude: num(row.attendanceLongitude), radiusM: row.attendanceRadiusM,
      mapLatitude: num(row.latitude), mapLongitude: num(row.longitude), weekDays: row.attendanceWeekDays, closedWeekdays: row.attendanceClosedWeekdays }));
  });
}

export async function setAttendancePoint(caller: AttendanceCaller, branchId: string,
  input: { latitude: number | null; longitude: number | null; radiusM: number; weekDays: 5 | 6; closedWeekdays: number[] }): Promise<AttendanceResult<{ branchId: string }>> {
  const closed = [...new Set(input.closedWeekdays)].sort();
  if (closed.length !== 7 - input.weekDays || (input.latitude === null) !== (input.longitude === null)) return refused("INVALID_FIELD", { field: "closedWeekdays" });
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const branch = await tx.branch.findFirst({ where: { id: branchId }, select: { id: true } });
    const out = await outOfReach(tx, caller, "branches", branch === null ? null : { id: branch.id, branchId: branch.id }, "branch");
    if (out !== null) return out;
    await tx.branch.update({ where: { id: branchId }, data: { attendanceLatitude: input.latitude, attendanceLongitude: input.longitude, attendanceRadiusM: input.radiusM,
      attendanceWeekDays: input.weekDays, attendanceClosedWeekdays: closed } });
    return ok({ branchId });
  });
}
