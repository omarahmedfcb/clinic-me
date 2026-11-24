// ATTENDANCE-DESIGN v2 §5: the month for a branch, staff in rows and days in columns, each cell a letter computed by the pure domain from
// the person's shift, the branch's week and the clinic's zone; salary figures only for a holder of salaries.pay (§7).
import { readBranches, readBranchWhere } from "../../common/branch-read.ts";
import { todayInClinic } from "../../common/clinic-time.ts";
import { type TransactionClient, withTenant } from "../../prisma/with-tenant.ts";
import { corrected, dayFor, daysOfMonth, inForce, type Day, type Mark, type Session, type Shift } from "./domain/attendance-day.ts";
import { asDate, clinicTimeZone, dateOnly, ok, refused, type AttendanceCaller, type AttendanceResult } from "./attendance-shared.ts";

export interface SessionView {
  id: string; inAt: string; outAt: string | null; recordedInAt: string; recordedOutAt: string | null; inMode: string; outMode: string | null;
  inFace: string | null; outFace: string | null; inDistanceM: number | null; outDistanceM: number | null; inSelfie: boolean; outSelfie: boolean;
}
export interface MarkView {
  id: string; staffMemberId: string | null; kind: string; state: string | null; clinicDate: string; at: string | null; withdrawsMarkId: string | null;
  requestId: string | null; note: string | null; by: string; createdAt: string;
}
export type Cell = Day & { faceMismatch: boolean; sessions: SessionView[] };
export interface StaffMonth {
  staffMemberId: string; fullName: string; shiftStart: string; shiftEnd: string; shiftMinutes: number; restWeekday: number; locked: boolean;
  payment: PaymentView | null; cells: Cell[]; marks: MarkView[];
}
export interface PaymentView {
  id: string; paidMinor: number; issuedAt: string; salaryMinor: number; overtimeMinor: number; deductionsMinor: number; computedMinor: number;
}

const minuteOf = (time: Date) => time.getUTCHours() * 60 + time.getUTCMinutes();
const monthRange = (month: string) => ({ gte: asDate(`${month}-01`), lte: asDate(daysOfMonth(month).at(-1)!) });

export async function monthOf(tx: TransactionClient, staffIds: string[], branchId: string, month: string, today: string, showSalary: boolean): Promise<StaffMonth[]> {
  const timeZone = await clinicTimeZone(tx);
  const branch = await tx.branch.findFirstOrThrow({ where: { id: branchId }, select: { attendanceClosedWeekdays: true } });
  const staff = await tx.staffMember.findMany({ where: { id: { in: staffIds } }, orderBy: { fullName: "asc" },
    select: { id: true, fullName: true, shiftStart: true, shiftEnd: true, restWeekday: true } });
  const range = monthRange(month);
  const sessions = await tx.attendanceSession.findMany({ where: { staffMemberId: { in: staffIds }, clinicDate: range }, orderBy: { checkedInAt: "asc" } });
  const marks = await tx.attendanceMark.findMany({ where: { branchId, clinicDate: range, OR: [{ staffMemberId: { in: staffIds } }, { staffMemberId: null }] },
    orderBy: { createdAt: "asc" }, include: { markedBy: { select: { fullName: true } } } });
  const payments = await tx.salaryPayment.findMany({ where: { staffMemberId: { in: staffIds }, month: asDate(`${month}-01`), void: { is: null } },
    select: { id: true, staffMemberId: true, paidMinor: true, createdAt: true, salaryMinor: true, overtimeMinor: true, latenessMinor: true, absenceMinor: true, computedMinor: true } });
  const toMark = (m: (typeof marks)[number]): Mark => ({ id: m.id, staffMemberId: m.staffMemberId, clinicDate: dateOnly(m.clinicDate), kind: m.kind, state: m.dayState, at: m.at,
    withdrawsMarkId: m.withdrawsMarkId, sessionId: m.sessionId, createdAt: m.createdAt });
  return staff.map((person) => {
    const own = sessions.filter((s) => s.staffMemberId === person.id);
    const ownMarks = marks.filter((m) => m.staffMemberId === person.id || m.staffMemberId === null);
    const domainMarks = ownMarks.map(toMark);
    const active = inForce(domainMarks);
    const domainSessions: Session[] = own.map((s) => ({ id: s.id, clinicDate: dateOnly(s.clinicDate), checkedInAt: s.checkedInAt, checkedOutAt: s.checkedOutAt }));
    const shift: Shift = { startMinute: minuteOf(person.shiftStart), endMinute: minuteOf(person.shiftEnd), restWeekday: person.restWeekday,
      closedWeekdays: branch.attendanceClosedWeekdays, timeZone };
    const payment = payments.find((p) => p.staffMemberId === person.id) ?? null;
    return {
      staffMemberId: person.id, fullName: person.fullName, shiftStart: person.shiftStart.toISOString().slice(11, 16), shiftEnd: person.shiftEnd.toISOString().slice(11, 16),
      shiftMinutes: shift.endMinute - shift.startMinute, restWeekday: person.restWeekday, locked: payment !== null,
      payment: payment === null || !showSalary ? null : { id: payment.id, paidMinor: payment.paidMinor, issuedAt: payment.createdAt.toISOString(),
        salaryMinor: payment.salaryMinor, overtimeMinor: payment.overtimeMinor, deductionsMinor: payment.latenessMinor + payment.absenceMinor, computedMinor: payment.computedMinor },
      cells: daysOfMonth(month).map((date) => {
        const day = dayFor({ date, today, shift, sessions: domainSessions, marks: domainMarks });
        const daySessions = own.filter((s) => dateOnly(s.clinicDate) === date);
        return { ...day, faceMismatch: daySessions.some((s) => s.inFaceMatch === "MISMATCH" || s.outFaceMatch === "MISMATCH"),
          sessions: daySessions.map((s) => {
            const times = corrected({ id: s.id, clinicDate: date, checkedInAt: s.checkedInAt, checkedOutAt: s.checkedOutAt }, active);
            return { id: s.id, inAt: times.inAt.toISOString(), outAt: times.outAt?.toISOString() ?? null, recordedInAt: s.checkedInAt.toISOString(),
              recordedOutAt: s.checkedOutAt?.toISOString() ?? null, inMode: s.inMode, outMode: s.outMode, inFace: s.inFaceMatch, outFace: s.outFaceMatch,
              inDistanceM: s.inDistanceM, outDistanceM: s.outDistanceM, inSelfie: s.inSelfieKey !== null, outSelfie: s.outSelfieKey !== null };
          }) };
      }),
      marks: ownMarks.map((m) => ({ id: m.id, staffMemberId: m.staffMemberId, kind: m.kind, state: m.dayState, clinicDate: dateOnly(m.clinicDate), at: m.at?.toISOString() ?? null,
        withdrawsMarkId: m.withdrawsMarkId, requestId: m.requestId, note: m.note, by: m.markedBy.fullName, createdAt: m.createdAt.toISOString() })),
    };
  });
}

export async function timesheet(caller: AttendanceCaller, input: { branchId: string; month: string }, now: Date, showSalary: boolean): Promise<AttendanceResult<StaffMonth[]>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const readable = readBranches();
    if ((readable !== null && !readable.includes(input.branchId)) || (await tx.branch.findFirst({ where: { id: input.branchId }, select: { id: true } })) === null) {
      return refused("NOT_FOUND", { resource: "branch" });
    }
    const staff = await tx.staffMember.findMany({ where: { branchId: input.branchId, ...readBranchWhere("createdAt") }, select: { id: true } });
    return ok(await monthOf(tx, staff.map((s) => s.id), input.branchId, input.month, todayInClinic(await clinicTimeZone(tx), now), showSalary));
  });
}
