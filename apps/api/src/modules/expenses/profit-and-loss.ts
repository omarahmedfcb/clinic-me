// EXPENSES-DESIGN §3: income is the payments report's own "collected", by one shared filter; refunds are subtracted where attributable;
// expenses group by the clinic's categories, every active one listed, a switched-off one only while it holds spending in the range.
import { branchContext } from "../../common/branch-context.ts";
import { readBranchWhere } from "../../common/branch-read.ts";
import type { ExpenseCategoryKey } from "../../generated/prisma/client.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { instantsForLocal } from "../appointments/domain/zoned-time.ts";
import { collectedWhere } from "../billing/payments-report.ts";
import { categoriesOf } from "./expense-categories.service.ts";
import { expenseDateIn, periodOk, refused, type ExpenseCaller, type ExpenseResult } from "./expenses.service.ts";

export interface ProfitAndLoss {
  from: string;
  to: string;
  currency: string;
  scope: "clinic" | "branch";
  branchName: string | null;
  incomeMinor: number;
  refundsMinor: number | null;
  expensesMinor: number;
  netMinor: number;
  categories: { categoryId: string; key: ExpenseCategoryKey | null; nameAr: string; amountMinor: number; count: number; sharePercent: number }[];
}

export async function profitAndLoss(caller: ExpenseCaller, input: { from: string; to: string }): Promise<ExpenseResult<ProfitAndLoss>> {
  if (!periodOk(input.from, input.to)) return refused("INVALID_PERIOD");
  const context = branchContext.tryGet();
  const scope: "clinic" | "branch" = context?.named === true && context.isMultiBranch ? "branch" : "clinic";
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const tenant = await tx.tenant.findFirstOrThrow({ select: { timezone: true, currency: true } });
    const branchName = scope === "branch" ? ((await tx.branch.findFirst({ where: { id: context?.selected ?? "" }, select: { name: true } }))?.name ?? null) : null;
    const income = await tx.payment.aggregate({ _sum: { amountMinor: true }, where: collectedWhere(input.from, input.to, null) });
    let refundsMinor: number | null = null;
    if (scope === "clinic") {
      const start = instantsForLocal(input.from, 0, tenant.timezone)[0] ?? new Date(`${input.from}T00:00:00Z`);
      const end = instantsForLocal(input.to, 24 * 60, tenant.timezone)[0] ?? new Date(`${input.to}T23:59:59Z`);
      const refunds = await tx.patientCredit.aggregate({ _sum: { amountMinor: true }, where: { movement: "REFUNDED", createdAt: { gte: start, lt: end } } });
      refundsMinor = refunds._sum.amountMinor ?? 0;
    }
    const grouped = await tx.expense.groupBy({
      by: ["categoryId"],
      where: { expenseDate: expenseDateIn(input.from, input.to), void: { is: null }, ...readBranchWhere("createdAt") },
      _sum: { amountMinor: true },
      _count: { _all: true },
    });
    const expensesMinor = grouped.reduce((total, group) => total + (group._sum.amountMinor ?? 0), 0);
    const categories = (await categoriesOf(tx)).flatMap((category) => {
      const group = grouped.find((candidate) => candidate.categoryId === category.id);
      const amountMinor = group?._sum.amountMinor ?? 0;
      if (!category.isActive && amountMinor === 0) return [];
      const sharePercent = expensesMinor === 0 ? 0 : Math.round((amountMinor * 1000) / expensesMinor) / 10;
      return [{ categoryId: category.id, key: category.key, nameAr: category.nameAr, amountMinor, count: group?._count._all ?? 0, sharePercent }];
    });
    const incomeMinor = income._sum.amountMinor ?? 0;
    return {
      ok: true as const,
      value: { from: input.from, to: input.to, currency: tenant.currency, scope, branchName, incomeMinor, refundsMinor, expensesMinor,
        netMinor: incomeMinor - (refundsMinor ?? 0) - expensesMinor, categories },
    };
  });
}
