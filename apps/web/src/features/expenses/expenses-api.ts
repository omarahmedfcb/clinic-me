// EXPENSES-DESIGN: the ledger's calls, mirroring apps/api/src/modules/expenses/. A built-in category reads in the interface's
// language and a clinic's own by its Arabic name; the export is saved under the name the server gives it.
import type { TranslationKey } from "../../i18n/strings.ts";
import { clinicMonth } from "../../lib/clinic-clock.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export const EXPENSE_SOURCES = ["MANUAL", "SALARY", "PURCHASE"] as const;
export type CategoryKey = "SALARIES" | "RENT" | "MAINTENANCE" | "CONSUMABLES" | "CLINIC_ASSETS" | "OTHER";
export interface Category { id: string; key: CategoryKey | null; nameAr: string; isActive: boolean }

export const categoryLabel = (t: (key: TranslationKey) => string, category: { key: CategoryKey | null; nameAr: string }) =>
  category.key === null ? category.nameAr : t(`expenses.category.${category.key}` as TranslationKey);

export interface ExpenseRow {
  id: string;
  expenseDate: string;
  category: { id: string; key: CategoryKey | null; nameAr: string };
  amountMinor: number;
  currency: string;
  note: string | null;
  source: (typeof EXPENSE_SOURCES)[number];
  reference: { salaryPaymentId: string } | { purchaseInvoiceId: string } | null;
  branchId: string;
  branchName: string;
  enteredBy: string;
  file: { id: string; fileName: string } | null;
  void: { reason: string; by: string; at: string } | null;
}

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
  categories: { categoryId: string; key: CategoryKey | null; nameAr: string; amountMinor: number; count: number; sharePercent: number }[];
}

export type Outcome<T> = { ok: true; value: T } | { ok: false; code: string; params: Record<string, unknown> };

async function outcome<T>(response: Response): Promise<Outcome<T>> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return { ok: true, value: body as T };
  return { ok: false, code: typeof body["code"] === "string" ? body["code"] : "UNKNOWN", params: (body["params"] as Record<string, unknown>) ?? {} };
}

export interface LedgerQuery { from: string; to: string; categoryId?: string; source?: string }
const ledgerParams = (query: LedgerQuery) => {
  const params = new URLSearchParams({ from: query.from, to: query.to });
  if (query.categoryId) params.set("categoryId", query.categoryId);
  if (query.source) params.set("source", query.source);
  return params.toString();
};

export async function loadExpenses(authFetch: AuthFetch, query: LedgerQuery): Promise<ExpenseRow[]> {
  const response = await authFetch(`/api/expenses?${ledgerParams(query)}`);
  if (!response.ok) throw new Error(`GET /expenses -> ${response.status}`);
  return (await response.json()) as ExpenseRow[];
}

export async function downloadLedger(authFetch: AuthFetch, query: LedgerQuery): Promise<void> {
  const response = await authFetch(`/api/expenses/export?${ledgerParams(query)}`);
  if (!response.ok) throw new Error(`GET /expenses/export -> ${response.status}`);
  const named = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? `expenses_${query.from}_${query.to}.xlsx`;
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = named;
  link.click();
  URL.revokeObjectURL(url);
}

export async function loadCategories(authFetch: AuthFetch): Promise<Category[]> {
  const response = await authFetch("/api/expense-categories");
  if (!response.ok) throw new Error(`GET /expense-categories -> ${response.status}`);
  return (await response.json()) as Category[];
}

export async function addCategory(authFetch: AuthFetch, nameAr: string): Promise<Outcome<Category>> {
  return outcome(await authFetch("/api/expense-categories", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ nameAr }) }));
}

export async function setCategoryActive(authFetch: AuthFetch, id: string, isActive: boolean): Promise<Outcome<Category>> {
  return outcome(await authFetch(`/api/expense-categories/${id}/active`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ isActive }) }));
}

export async function loadProfitAndLoss(authFetch: AuthFetch, query: { from: string; to: string }): Promise<ProfitAndLoss> {
  const response = await authFetch(`/api/reports/profit-and-loss?${new URLSearchParams(query).toString()}`);
  if (!response.ok) throw new Error(`GET /reports/profit-and-loss -> ${response.status}`);
  return (await response.json()) as ProfitAndLoss;
}

export async function recordExpense(
  authFetch: AuthFetch,
  input: { categoryId: string; amountMinor: number; expenseDate: string; note?: string; officeFileId?: string },
): Promise<Outcome<{ id: string }>> {
  return outcome(await authFetch("/api/expenses", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }));
}

export async function voidExpense(authFetch: AuthFetch, id: string, reason: string): Promise<Outcome<{ voided: true }>> {
  return outcome(await authFetch(`/api/expenses/${id}/void`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason }) }));
}

export async function uploadBill(authFetch: AuthFetch, file: File): Promise<Outcome<{ id: string; fileName: string }>> {
  const form = new FormData();
  form.append("file", file, file.name);
  return outcome(await authFetch("/api/expenses/files", { method: "POST", body: form }));
}

export async function downloadBill(authFetch: AuthFetch, file: { id: string; fileName: string }): Promise<void> {
  const response = await authFetch(`/api/expenses/files/${file.id}/content`);
  if (!response.ok) throw new Error(`GET bill -> ${response.status}`);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = file.fileName;
  link.click();
  URL.revokeObjectURL(url);
}

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function thisMonth(now: Date): { from: string; to: string } {
  const month = clinicMonth(now);
  const [y, m] = month.split("-").map(Number) as [number, number];
  const leap = m === 2 && (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0));
  return { from: `${month}-01`, to: `${month}-${leap ? 29 : DAYS[m - 1]}` };
}
