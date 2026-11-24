// ATTENDANCE-DESIGN v2 §6, v1 rulings Q3-Q5 kept: the calculator, recomputed on the server, and «صرف الراتب»: the payment with every figure as
// shown and its ledger row through writeModuleExpense (SALARIES, the day paid, naming the month) in one transaction; the lock follows.
import { uuidv7 } from "uuidv7";
import { readBranchWhere } from "../../common/branch-read.ts";
import { todayInClinic } from "../../common/clinic-time.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { writeModuleExpense } from "../expenses/module-expense.ts";
import { salaryFor, type Day, type Salary } from "./domain/attendance-day.ts";
import { asDate, clinicTimeZone, guarded, ok, outOfReach, refused, type AttendanceCaller, type AttendanceResult } from "./attendance-shared.ts";
import { monthOf } from "./attendance-timesheet.ts";

export interface SalaryInput { staffMemberId: string; month: string; salaryMinor: number; multiplier: number }

async function compute(caller: AttendanceCaller, input: SalaryInput, now: Date) {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const staff = await tx.staffMember.findFirst({ where: { id: input.staffMemberId, ...readBranchWhere("createdAt") }, select: { id: true, branchId: true, fullName: true } });
    if (staff === null) return null;
    const today = todayInClinic(await clinicTimeZone(tx), now);
    const [row] = await monthOf(tx, [staff.id], staff.branchId, input.month, today, true);
    const days: Day[] = row!.cells.map(({ sessions: _s, faceMismatch: _f, ...day }) => day);
    return { staff, today, locked: row!.locked, salary: salaryFor({ days, shiftMinutes: row!.shiftMinutes, salaryMinor: input.salaryMinor, multiplier: input.multiplier }) };
  });
}

export async function previewSalary(caller: AttendanceCaller, input: SalaryInput, now: Date): Promise<AttendanceResult<Salary & { locked: boolean }>> {
  const computed = await compute(caller, input, now);
  return computed === null ? refused("NOT_FOUND", { resource: "staffMember" }) : ok({ ...computed.salary, locked: computed.locked });
}

export async function paySalary(caller: AttendanceCaller, input: SalaryInput & { paidMinor: number }, now: Date): Promise<AttendanceResult<{ paymentId: string; expenseId: string }>> {
  const reach = await withTenant(caller.tenantId, caller.actor, async (tx) =>
    outOfReach(tx, caller, "staff_members", await tx.staffMember.findFirst({ where: { id: input.staffMemberId }, select: { id: true, branchId: true } }), "staffMember"));
  if (reach !== null) return reach;
  const computed = await compute(caller, input, now);
  if (computed === null) return refused("NOT_FOUND", { resource: "staffMember" });
  if (computed.locked) return refused("MONTH_LOCKED");
  const { staff, salary, today } = computed;
  return guarded(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    const paymentId = uuidv7();
    await tx.salaryPayment.create({ data: injected({ id: paymentId, staffMemberId: staff.id, branchId: staff.branchId, month: asDate(`${input.month}-01`),
      salaryMinor: salary.salaryMinor, workingDays: salary.workingDays, dayWageMinor: salary.dayWageMinor, hourlyRateMinor: salary.hourlyRateMinor,
      lateMinutes: salary.lateMinutes, absentDays: salary.absentDays, overtimeMinutes: salary.overtimeMinutes, multiplier: salary.multiplier, overtimeMinor: salary.overtimeMinor, absenceMinor: salary.absenceMinor, latenessMinor: salary.latenessMinor,
      computedMinor: salary.computedMinor, paidMinor: input.paidMinor, issuedByUserId: caller.actor.userId }) });
    const expense = await writeModuleExpense(tx, { source: "SALARY", salaryPaymentId: paymentId, branchId: staff.branchId, amountMinor: input.paidMinor,
      expenseDate: today, note: `${staff.fullName} — ${input.month}`, enteredByUserId: caller.actor.userId });
    return ok({ paymentId, expenseId: expense.id });
  }));
}

export async function voidSalary(caller: AttendanceCaller, paymentId: string, reason: string): Promise<AttendanceResult<{ voided: true }>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const payment = await tx.salaryPayment.findFirst({ where: { id: paymentId }, select: { id: true, branchId: true, void: { select: { id: true } } } });
    const out = await outOfReach(tx, caller, "salary_payments", payment, "salaryPayment");
    if (out !== null || payment === null) return out ?? refused("NOT_FOUND", { resource: "salaryPayment" });
    if (caller.role !== "OWNER") return refused("OWNER_ONLY");
    if (payment.void !== null) return refused("ALREADY_IN_THAT_STATE");
    await tx.salaryPaymentVoid.create({ data: injected({ id: uuidv7(), salaryPaymentId: paymentId, reason: reason.trim(), voidedByUserId: caller.actor.userId }) });
    const expense = await tx.expense.findFirst({ where: { salaryPaymentId: paymentId }, select: { id: true } });
    if (expense !== null) await tx.expenseVoid.create({ data: injected({ id: uuidv7(), expenseId: expense.id, reason: reason.trim(), voidedByUserId: caller.actor.userId }) });
    return ok({ voided: true as const });
  });
}
