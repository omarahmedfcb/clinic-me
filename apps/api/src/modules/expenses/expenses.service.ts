// EXPENSES-DESIGN (approved on #309, 2026-11-21): the ledger. Rows are never edited; a wrong one is voided with a reason. A row's
// category is one of the clinic's own (§7.7), and an expense goes only into an active one.
import { uuidv7 } from "uuidv7";
import { ALL_BRANCHES } from "../../common/branch-scope.ts";
import { branchContext } from "../../common/branch-context.ts";
import { refusedOutOfBranch } from "../../common/branch-refusal.ts";
import { readBranchWhere } from "../../common/branch-read.ts";
import { todayInClinic } from "../../common/clinic-time.ts";
import type { RefusalCode, RefusalParams } from "../../common/refusals.ts";
import type { ExpenseCategoryKey, ExpenseSource } from "../../generated/prisma/client.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";
import { officeKeyFor } from "../attachments/domain/office-key.ts";
import { sniff } from "../attachments/domain/sniff.ts";
import { ObjectNotFound, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { MAX_ATTACHMENT_BYTES } from "../attachments/storage/storage.config.ts";

export const EXPENSE_SOURCES = ["MANUAL", "SALARY", "PURCHASE"] as const;

export interface ExpenseCaller { tenantId: string; actor: ActorContext; role: string; membershipId: string }
export type ExpenseResult<T> = { ok: true; value: T } | { ok: false; code: RefusalCode; params: RefusalParams };
export const refused = (code: RefusalCode, params: RefusalParams = {}) => ({ ok: false as const, code, params });

const visibleOfficeFile = (caller: ExpenseCaller, id: string) => ({
  id,
  OR: [{ expenses: { some: readBranchWhere("createdAt") } }, { expenses: { none: {} }, uploadedByUserId: caller.actor.userId }],
});

export interface ExpenseRow {
  id: string;
  expenseDate: string;
  category: { id: string; key: ExpenseCategoryKey | null; nameAr: string };
  amountMinor: number;
  currency: string;
  note: string | null;
  source: ExpenseSource;
  reference: { salaryPaymentId: string } | { purchaseInvoiceId: string } | null;
  branchId: string;
  branchName: string;
  enteredBy: string;
  file: { id: string; fileName: string } | null;
  void: { reason: string; by: string; at: string } | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dateOnly = (value: Date) => value.toISOString().slice(0, 10);
export const periodOk = (from: string, to: string) => DAY.test(from) && DAY.test(to) && from <= to;
export const expenseDateIn = (from: string, to: string) => ({ gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) });

export async function listExpenses(
  caller: ExpenseCaller,
  input: { from: string; to: string; categoryId?: string; source?: ExpenseSource },
): Promise<ExpenseResult<ExpenseRow[]>> {
  if (!periodOk(input.from, input.to)) return refused("INVALID_PERIOD");
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const rows = await tx.expense.findMany({
      where: {
        expenseDate: expenseDateIn(input.from, input.to),
        ...(input.categoryId === undefined ? {} : { categoryId: input.categoryId }),
        ...(input.source === undefined ? {} : { source: input.source }),
        ...readBranchWhere("createdAt"),
      },
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      select: {
        id: true, expenseDate: true, amountMinor: true, currency: true, note: true, source: true, branchId: true,
        salaryPaymentId: true, purchaseInvoiceId: true, category: { select: { id: true, builtinKey: true, nameAr: true } },
        branch: { select: { name: true } }, enteredBy: { select: { fullName: true } },
        officeFile: { select: { id: true, fileName: true } },
        void: { select: { reason: true, createdAt: true, voidedBy: { select: { fullName: true } } } },
      },
    });
    return {
      ok: true as const,
      value: rows.map((row) => ({
        id: row.id, expenseDate: dateOnly(row.expenseDate), amountMinor: row.amountMinor, currency: row.currency,
        category: { id: row.category.id, key: row.category.builtinKey, nameAr: row.category.nameAr },
        note: row.note, source: row.source, branchId: row.branchId, branchName: row.branch.name, enteredBy: row.enteredBy.fullName,
        reference: row.salaryPaymentId !== null ? { salaryPaymentId: row.salaryPaymentId }
          : row.purchaseInvoiceId !== null ? { purchaseInvoiceId: row.purchaseInvoiceId } : null,
        file: row.officeFile,
        void: row.void === null ? null : { reason: row.void.reason, by: row.void.voidedBy.fullName, at: row.void.createdAt.toISOString() },
      })),
    };
  });
}

export async function recordExpense(
  caller: ExpenseCaller,
  input: { categoryId: string; amountMinor: number; expenseDate: string; note?: string | null; officeFileId?: string | null },
  now: Date,
): Promise<ExpenseResult<{ id: string }>> {
  const context = branchContext.tryGet();
  const branchId = context?.selected;
  if (branchId === undefined || branchId === ALL_BRANCHES || !context?.allowed.includes(branchId)) return refused("BRANCH_REQUIRED");
  const note = input.note?.trim() ? input.note.trim() : null;
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const today = todayInClinic((await tx.tenant.findFirstOrThrow({ select: { timezone: true } })).timezone, now);
    if (input.expenseDate > today) return refused("EXPENSE_DATE_IN_FUTURE", { at: today });
    const category = await tx.expenseCategory.findFirst({ where: { id: input.categoryId }, select: { isActive: true } });
    if (category === null) return refused("NOT_FOUND", { resource: "expenseCategory" });
    if (!category.isActive) return refused("CATEGORY_INACTIVE");
    if (input.officeFileId != null && (await tx.officeFile.findFirst({ where: visibleOfficeFile(caller, input.officeFileId), select: { id: true } })) === null) {
      return refused("NOT_FOUND", { resource: "attachment" });
    }
    const id = uuidv7();
    await tx.expense.create({
      data: injected({
        id, branchId, categoryId: input.categoryId, amountMinor: input.amountMinor, expenseDate: new Date(`${input.expenseDate}T00:00:00.000Z`),
        note, officeFileId: input.officeFileId ?? null, source: "MANUAL", enteredByUserId: caller.actor.userId,
      }),
    });
    return { ok: true as const, value: { id } };
  });
}

export async function voidExpense(caller: ExpenseCaller, id: string, reason: string): Promise<ExpenseResult<{ voided: true }>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const expense = await tx.expense.findFirst({ where: { id }, select: { id: true, branchId: true, source: true, void: { select: { id: true } } } });
    if (expense === null) return refused("NOT_FOUND", { resource: "expense" });
    if (await refusedOutOfBranch(tx, caller, { table: "expenses", id, branchId: expense.branchId })) return refused("NOT_FOUND", { resource: "expense" });
    if (expense.source !== "MANUAL") return refused("EXPENSE_VOIDED_BY_ITS_MODULE");
    if (expense.void !== null) return refused("EXPENSE_ALREADY_VOIDED");
    await tx.expenseVoid.create({ data: injected({ id: uuidv7(), expenseId: id, reason: reason.trim(), voidedByUserId: caller.actor.userId }) });
    return { ok: true as const, value: { voided: true as const } };
  });
}

export async function uploadOfficeFile(
  caller: ExpenseCaller,
  storage: StorageProvider,
  input: { fileName: string; declaredMimeType: string; bytes: Buffer },
): Promise<ExpenseResult<{ id: string; fileName: string }>> {
  if (input.bytes.byteLength === 0) return refused("EMPTY_FILE");
  if (input.bytes.byteLength > MAX_ATTACHMENT_BYTES) return refused("TOO_LARGE");
  const sniffed = sniff(input.bytes);
  if (!sniffed.ok) return refused(sniffed.reason === "HEIC" ? "HEIC_NOT_CONVERTED" : sniffed.reason === "EMPTY" ? "EMPTY_FILE" : "UNSUPPORTED_TYPE");
  const id = uuidv7();
  const storageKey = officeKeyFor({ tenantId: caller.tenantId, fileId: id, extension: sniffed.extension });
  await storage.put(storageKey, input.bytes);
  const fileName = input.fileName.trim().slice(0, 200) || `file.${sniffed.extension}`;
  await withTenant(caller.tenantId, caller.actor, (tx) => tx.officeFile.create({
    data: injected({ id, storageKey, fileName, mimeType: sniffed.mimeType, sizeBytes: input.bytes.byteLength, uploadedByUserId: caller.actor.userId }),
  }));
  return { ok: true as const, value: { id, fileName } };
}

export async function readOfficeFile(caller: ExpenseCaller, storage: StorageProvider, id: string): Promise<ExpenseResult<{ fileName: string; mimeType: string; bytes: Buffer }>> {
  const row = await withTenant(caller.tenantId, caller.actor, (tx) => tx.officeFile.findFirst({ where: visibleOfficeFile(caller, id), select: { storageKey: true, fileName: true, mimeType: true } }));
  if (row === null) return refused("NOT_FOUND", { resource: "attachment" });
  try {
    return { ok: true as const, value: { fileName: row.fileName, mimeType: row.mimeType, bytes: await storage.get(row.storageKey) } };
  } catch (error) {
    if (error instanceof ObjectNotFound) return refused("NOT_FOUND", { resource: "attachment" });
    throw error;
  }
}
