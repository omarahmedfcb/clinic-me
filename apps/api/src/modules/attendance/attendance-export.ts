// ATTENDANCE-DESIGN v2 (the v2 preview ruling): the month as one .xlsx, a sheet of the grid (a letter per day, overtime beside it) and,
// for a holder of salaries.pay only, a sheet of the salaries paid; both from the same timesheet() the screen reads, right to left.
import writeExcelFile from "write-excel-file/node";
import { spreadsheetText } from "../../common/spreadsheet-text.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { AttendanceCaller, AttendanceResult } from "./attendance-shared.ts";
import { timesheet } from "./attendance-timesheet.ts";

const header = (value: string) => ({ value, fontWeight: "bold" as const });
const hours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;

export async function exportMonth(caller: AttendanceCaller, input: { branchId: string; month: string }, now: Date, showSalary: boolean):
  Promise<AttendanceResult<{ fileName: string; bytes: Buffer }>> {
  const sheet = await timesheet(caller, input, now, showSalary);
  if (!sheet.ok) return sheet;
  const rows = sheet.value;
  const currency = (await withTenant(caller.tenantId, caller.actor, (tx) => tx.tenant.findFirstOrThrow({ select: { currency: true } }))).currency;
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const money = (minor: number) => ({ type: Number, value: minor / 10 ** digits, format: `#,##0${digits > 0 ? `.${"0".repeat(digits)}` : ""}` });
  const days = rows[0]?.cells.map((c) => c.date) ?? [];
  const count = (cells: (typeof rows)[number]["cells"], letter: string) => cells.filter((c) => c.letter === letter).length;

  const grid = [
    [header("الموظف"), ...days.map((d) => header(d.slice(8))), header("حضور"), header("غياب"), header("تأخير (دقيقة)"), header("إضافي (ساعة)")],
    ...rows.map((row) => [
      { type: String, value: spreadsheetText(row.fullName) },
      ...row.cells.map((c) => ({ type: String, value: c.overtimeMinutes > 0 ? `${c.letter} +${hours(c.overtimeMinutes)}` : c.letter })),
      { type: Number, value: count(row.cells, "P") + count(row.cells, "L") },
      { type: Number, value: count(row.cells, "A") },
      { type: Number, value: row.cells.reduce((sum, c) => sum + c.lateMinutes - c.excusedMinutes, 0) },
      { type: Number, value: hours(row.cells.reduce((sum, c) => sum + c.overtimeMinutes, 0)) },
    ]),
  ];
  const salaries = [
    [header("الموظف"), header(`الراتب (${currency})`), header("الإضافي"), header("الخصومات"), header("المحسوب"), header("المصروف"), header("الحالة")],
    ...rows.map((row) => row.payment === null
      ? [{ type: String, value: spreadsheetText(row.fullName) }, null, null, null, null, null, { type: String, value: "لم يُصرف" }]
      : [{ type: String, value: spreadsheetText(row.fullName) }, money(row.payment.salaryMinor), money(row.payment.overtimeMinor), money(row.payment.deductionsMinor),
        money(row.payment.computedMinor), money(row.payment.paidMinor), { type: String, value: "صُرف" }]),
  ];
  const sheets = [
    { data: grid, sheet: "الحضور", rightToLeft: true, stickyRowsCount: 1, stickyColumnsCount: 1, columns: [{ width: 20 }, ...days.map(() => ({ width: 6 })), { width: 8 }, { width: 8 }, { width: 12 }, { width: 12 }] },
    ...(showSalary ? [{ data: salaries, sheet: "الرواتب", rightToLeft: true, stickyRowsCount: 1, columns: [{ width: 20 }, { width: 14 }, { width: 12 }, { width: 12 }, { width: 14 }, { width: 14 }, { width: 10 }] }] : []),
  ];
  const bytes = await writeExcelFile(sheets as Parameters<typeof writeExcelFile>[0], {}).toBuffer();
  return { ok: true, value: { fileName: `attendance_${input.month}.xlsx`, bytes } };
}
