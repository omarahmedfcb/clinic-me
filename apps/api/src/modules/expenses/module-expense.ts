// EXPENSES-DESIGN §1-2: the one way attendance and inventory write their ledger row, inside their own transaction, so the payment or
// invoice and its expense commit together. The category follows the source; voiding the row stays with each module's own migration.
import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import type { TransactionClient } from "../../prisma/with-tenant.ts";

interface Common { branchId: string; amountMinor: number; expenseDate: string; note?: string | null; enteredByUserId: string }
export type ModuleExpense =
  | (Common & { source: "SALARY"; salaryPaymentId: string })
  | (Common & { source: "PURCHASE"; purchaseInvoiceId: string; officeFileId?: string | null });

export async function writeModuleExpense(tx: TransactionClient, input: ModuleExpense): Promise<{ id: string }> {
  const id = uuidv7();
  const note = input.note?.trim() ? input.note.trim() : null;
  const builtinKey = input.source === "SALARY" ? "SALARIES" : "CONSUMABLES";
  const category = await tx.expenseCategory.findFirstOrThrow({ where: { builtinKey }, select: { id: true } });
  await tx.expense.create({
    data: injected({
      id, branchId: input.branchId, categoryId: category.id, amountMinor: input.amountMinor,
      expenseDate: new Date(`${input.expenseDate}T00:00:00.000Z`), note, enteredByUserId: input.enteredByUserId, source: input.source,
      ...(input.source === "SALARY"
        ? { salaryPaymentId: input.salaryPaymentId }
        : { purchaseInvoiceId: input.purchaseInvoiceId, officeFileId: input.officeFileId ?? null }),
    }),
  });
  return { id };
}
