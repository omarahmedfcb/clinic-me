// EXPENSES-DESIGN §7.8 (2026-11-22): the ledger under its current filters as one .xlsx, Arabic headers, right to left, dates as
// date cells and amounts as numbers in the clinic's currency, the same rows the ledger tab lists.
import writeExcelFile from "write-excel-file/node";
import { spreadsheetText } from "../../common/spreadsheet-text.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { listExpenses, type ExpenseCaller, type ExpenseResult } from "./expenses.service.ts";
import type { ExpenseSource } from "../../generated/prisma/client.ts";

const SOURCE_AR: Record<ExpenseSource, string> = { MANUAL: "يدوي", SALARY: "من الرواتب", PURCHASE: "من المشتريات" };
const header = (value: string) => ({ value, fontWeight: "bold" as const });

export async function exportExpenses(
  caller: ExpenseCaller,
  input: { from: string; to: string; categoryId?: string; source?: ExpenseSource },
): Promise<ExpenseResult<{ fileName: string; bytes: Buffer }>> {
  const listed = await listExpenses(caller, input);
  if (!listed.ok) return listed;
  const currency = (await withTenant(caller.tenantId, caller.actor, (tx) => tx.tenant.findFirstOrThrow({ select: { currency: true } }))).currency;
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const amountFormat = `#,##0${digits > 0 ? `.${"0".repeat(digits)}` : ""} "${currency}"`;
  const rows = [
    [header("التاريخ"), header("البند"), header("المصدر"), header(`المبلغ (${currency})`), header("الفرع"), header("ملاحظة"), header("أدخله"), header("الإلغاء")],
    ...listed.value.map((row) => [
      { type: Date, value: new Date(`${row.expenseDate}T00:00:00.000Z`), format: "yyyy-mm-dd" },
      { type: String, value: spreadsheetText(row.category.nameAr) },
      { type: String, value: SOURCE_AR[row.source] },
      { type: Number, value: row.amountMinor / 10 ** digits, format: amountFormat },
      { type: String, value: spreadsheetText(row.branchName) },
      { type: String, value: spreadsheetText(row.note ?? "") },
      { type: String, value: spreadsheetText(row.enteredBy) },
      { type: String, value: row.void === null ? "" : spreadsheetText(`${row.void.by}: ${row.void.reason}`) },
    ]),
  ];
  const bytes = await writeExcelFile(rows, { sheet: "المصروفات", rightToLeft: true, stickyRowsCount: 1,
    columns: [{ width: 12 }, { width: 18 }, { width: 14 }, { width: 16 }, { width: 18 }, { width: 30 }, { width: 18 }, { width: 30 }] }).toBuffer();
  return { ok: true, value: { fileName: `expenses_${input.from}_${input.to}.xlsx`, bytes } };
}
