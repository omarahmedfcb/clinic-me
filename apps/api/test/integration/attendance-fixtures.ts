// ATTENDANCE-DESIGN v2: the rows the attendance specs build, in one place: a staff member on a 09:00-17:00 shift resting on Friday,
// and a salary payment carrying every v2 figure, so a schema change is one edit here and not one per spec.
import { randomUUID } from "node:crypto";

export const staffRow = (branchId: string, extra: Record<string, unknown> = {}) => ({
  id: randomUUID(), branchId, fullName: "Nurse", whatsappE164: "+201000000099", shiftStart: new Date("1970-01-01T09:00:00Z"),
  shiftEnd: new Date("1970-01-01T17:00:00Z"), restWeekday: 5, ...extra,
});

export const paymentRow = (input: { staffMemberId: string; branchId: string; month: string; paidMinor?: number; issuedByUserId: string; id?: string }) => ({
  id: input.id ?? randomUUID(), staffMemberId: input.staffMemberId, branchId: input.branchId, month: new Date(`${input.month}-01T00:00:00Z`), salaryMinor: input.paidMinor ?? 1,
  workingDays: 1, dayWageMinor: 1, hourlyRateMinor: 1, lateMinutes: 0, absentDays: 0, overtimeMinutes: 0, multiplier: 1, overtimeMinor: 0, absenceMinor: 0,
  latenessMinor: 0, computedMinor: input.paidMinor ?? 1, paidMinor: input.paidMinor ?? 1, issuedByUserId: input.issuedByUserId,
});
