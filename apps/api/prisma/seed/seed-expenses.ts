// EXPENSES-DESIGN: a month of ledger rows in each clinic, dated in the reference date's month (never the clock), one clinic category,
// one voided row, and the second branch's share where there is one, so the ledger, its chart and its export have something to show.
import { uuidv7 } from "uuidv7";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";

const CLINIC_CATEGORY = "كهرباء ومياه";
const ROWS: { key: string | null; amountMinor: number; day: number; note: string | null; second?: boolean; voidReason?: string }[] = [
  { key: "RENT", amountMinor: 1_500_000, day: 1, note: "إيجار الشهر" },
  { key: "SALARIES", amountMinor: 3_200_000, day: 3, note: "رواتب الشهر السابق" },
  { key: "MAINTENANCE", amountMinor: 250_000, day: 8, note: "صيانة جهاز التكييف" },
  { key: "CONSUMABLES", amountMinor: 410_000, day: 12, note: "قفازات ومستلزمات تعقيم" },
  { key: null, amountMinor: 120_000, day: 15, note: "فاتورة الكهرباء" },
  { key: "CLINIC_ASSETS", amountMinor: 900_000, day: 18, note: "كرسي فحص", second: true },
  { key: "OTHER", amountMinor: 35_000, day: 20, note: "أُدخل مرتين", voidReason: "قيد مكرر" },
];

export async function seedExpenses(staff: { tenantId: string; userIdByKey: Map<string, string> }, actor: ActorContext, referenceDate: Date,
  secondBranchId: string | null): Promise<number> {
  const enteredBy = staff.userIdByKey.get("owner");
  if (enteredBy === undefined) throw new Error("seedExpenses: the clinic has no owner.");
  const month = referenceDate.toISOString().slice(0, 7);
  return withTenant(staff.tenantId, actor, async (tx) => {
    const branchId = (await tx.branch.findFirstOrThrow({ where: { isDefault: true }, select: { id: true } })).id;
    const custom = await tx.expenseCategory.create({ data: injected({ id: uuidv7(), nameAr: CLINIC_CATEGORY }) });
    const categories = await tx.expenseCategory.findMany({ select: { id: true, builtinKey: true } });
    for (const row of ROWS) {
      const categoryId = row.key === null ? custom.id : categories.find((c) => c.builtinKey === row.key)!.id;
      const id = uuidv7();
      await tx.expense.create({ data: injected({ id, branchId: row.second === true && secondBranchId !== null ? secondBranchId : branchId, categoryId,
        amountMinor: row.amountMinor, expenseDate: new Date(`${month}-${String(row.day).padStart(2, "0")}T00:00:00.000Z`), note: row.note, enteredByUserId: enteredBy }) });
      if (row.voidReason !== undefined) await tx.expenseVoid.create({ data: injected({ id: uuidv7(), expenseId: id, reason: row.voidReason, voidedByUserId: enteredBy }) });
    }
    return ROWS.length;
  });
}
