// EXPENSES-DESIGN §7.7 (2026-11-22): the six built-ins every clinic holds and cannot switch off, and the clinic's own, added by an
// Arabic name and deactivated rather than deleted. One name per clinic, by the database's unique index.
import { uuidv7 } from "uuidv7";
import type { ExpenseCategoryKey } from "../../generated/prisma/client.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type TransactionClient } from "../../prisma/with-tenant.ts";
import type { ExpenseCaller, ExpenseResult } from "./expenses.service.ts";

export const BUILTIN_KEYS = ["SALARIES", "RENT", "MAINTENANCE", "CONSUMABLES", "CLINIC_ASSETS", "OTHER"] as const;
export interface CategoryRow { id: string; key: ExpenseCategoryKey | null; nameAr: string; isActive: boolean }

const order = (row: { builtinKey: ExpenseCategoryKey | null; createdAt: Date }) =>
  row.builtinKey === null ? BUILTIN_KEYS.length + row.createdAt.getTime() / 1e15 : BUILTIN_KEYS.indexOf(row.builtinKey);

export async function categoriesOf(tx: TransactionClient): Promise<CategoryRow[]> {
  const rows = await tx.expenseCategory.findMany({ select: { id: true, builtinKey: true, nameAr: true, isActive: true, createdAt: true } });
  return rows.sort((a, b) => order(a) - order(b)).map((row) => ({ id: row.id, key: row.builtinKey, nameAr: row.nameAr, isActive: row.isActive }));
}

export function listCategories(caller: ExpenseCaller): Promise<CategoryRow[]> {
  return withTenant(caller.tenantId, caller.actor, (tx) => categoriesOf(tx));
}

const nameTaken = (error: unknown) =>
  (error as { code?: unknown }).code === "P2002" && JSON.stringify((error as { meta?: unknown }).meta ?? null).includes("name_ar");

export async function addCategory(caller: ExpenseCaller, nameAr: string): Promise<ExpenseResult<CategoryRow>> {
  const name = nameAr.trim();
  const id = uuidv7();
  try {
    await withTenant(caller.tenantId, caller.actor, (tx) => tx.expenseCategory.create({ data: injected({ id, nameAr: name }) }));
  } catch (error) {
    if (nameTaken(error)) return { ok: false, code: "CATEGORY_NAME_TAKEN", params: { name } };
    throw error;
  }
  return { ok: true, value: { id, key: null, nameAr: name, isActive: true } };
}

export async function setCategoryActive(caller: ExpenseCaller, id: string, isActive: boolean): Promise<ExpenseResult<CategoryRow>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const row = await tx.expenseCategory.findFirst({ where: { id }, select: { builtinKey: true, nameAr: true } });
    if (row === null) return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "expenseCategory" as const } };
    if (row.builtinKey !== null) return { ok: false as const, code: "CATEGORY_BUILT_IN" as const, params: {} };
    await tx.expenseCategory.update({ where: { id }, data: { isActive } });
    return { ok: true as const, value: { id, key: null, nameAr: row.nameAr, isActive } };
  });
}
