// INVENTORY-DESIGN §4, rulings §9 Q1, Q5: an invoice saves its batches, their PURCHASE movements and one CONSUMABLES expense row through
// writeModuleExpense, in one transaction; it is voided only before any batch is used (the database's trigger), voiding its expense row too.
import { uuidv7 } from "uuidv7";
import { readBranchWhere, writeBranches } from "../../common/branch-read.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { writeModuleExpense } from "../expenses/module-expense.ts";
import { normaliseArabicName as foldArabic } from "../patients/domain/normalise-arabic.ts";

const normaliseArabicName = (name: string) => foldArabic(name).toLowerCase();
import { asDate, dateOnly, guardedInventory, ok, outOfReach, refused, type InventoryCaller, type InventoryResult } from "./inventory-shared.ts";

export interface InlineItem { name: string; unit: string; brand?: string | null; barcode?: string | null; reorderLevel?: number | null }
export interface InvoiceLine { itemId?: string; newItem?: InlineItem; quantity: number; unitPriceMinor: number; expiryDate?: string | null }
export interface InvoiceInput { branchId: string; supplierName: string; supplierInvoiceNumber: string; purchasedOn: string; officeFileId?: string | null; lines: InvoiceLine[] }
const clean = (text: string | null | undefined) => (text == null || text.trim() === "" ? null : text.trim());

export async function createInvoice(caller: InventoryCaller, input: InvoiceInput): Promise<InventoryResult<{ id: string; expenseId: string; totalMinor: number }>> {
  if (!(writeBranches()?.includes(input.branchId) ?? true)) return refused("NOT_FOUND", { resource: "branch" });
  return guardedInventory(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    if ((await tx.branch.findFirst({ where: { id: input.branchId }, select: { id: true } })) === null) return refused("NOT_FOUND", { resource: "branch" });
    const itemIds = [...new Set(input.lines.flatMap((l) => (l.itemId === undefined ? [] : [l.itemId])))];
    if ((await tx.inventoryItem.count({ where: { id: { in: itemIds }, active: true } })) !== itemIds.length) return refused("NOT_FOUND", { resource: "inventoryItem" });
    if (input.officeFileId != null && (await tx.officeFile.findFirst({ where: { id: input.officeFileId, uploadedByUserId: caller.actor.userId, expenses: { none: {} } }, select: { id: true } })) === null) {
      return refused("NOT_FOUND", { resource: "attachment" });
    }
    const lines: (InvoiceLine & { itemId: string })[] = [];
    for (const line of input.lines) {
      if (line.newItem === undefined) { lines.push({ ...line, itemId: line.itemId! }); continue; }
      const itemId = uuidv7();
      await tx.inventoryItem.create({ data: injected({ id: itemId, name: line.newItem.name.trim(), unit: line.newItem.unit.trim(), brand: clean(line.newItem.brand),
        barcode: clean(line.newItem.barcode), reorderLevel: line.newItem.reorderLevel ?? null, expiryWarningDays: 60 }) });
      lines.push({ ...line, itemId });
    }
    const id = uuidv7();
    const supplierName = input.supplierName.trim();
    const supplierInvoiceNumber = input.supplierInvoiceNumber.trim();
    const totalMinor = lines.reduce((sum, l) => sum + l.quantity * l.unitPriceMinor, 0);
    await tx.purchaseInvoice.create({ data: injected({ id, branchId: input.branchId, supplierName, supplierInvoiceNumber, purchasedOn: asDate(input.purchasedOn),
      officeFileId: input.officeFileId ?? null, totalMinor, enteredByUserId: caller.actor.userId }) });
    for (const line of lines) {
      const batchId = uuidv7();
      await tx.stockBatch.create({ data: injected({ id: batchId, invoiceId: id, itemId: line.itemId, branchId: input.branchId, quantity: line.quantity,
        unitPriceMinor: line.unitPriceMinor, expiryDate: line.expiryDate ? asDate(line.expiryDate) : null }) });
      await tx.stockMovement.create({ data: injected({ id: uuidv7(), batchId, itemId: line.itemId, branchId: input.branchId, kind: "PURCHASE", quantity: line.quantity,
        invoiceId: id, createdByUserId: caller.actor.userId }) });
    }
    const expense = await writeModuleExpense(tx, { source: "PURCHASE", purchaseInvoiceId: id, branchId: input.branchId, amountMinor: totalMinor,
      expenseDate: input.purchasedOn, note: `${supplierName} #${supplierInvoiceNumber}`, officeFileId: input.officeFileId ?? null, enteredByUserId: caller.actor.userId });
    return ok({ id, expenseId: expense.id, totalMinor });
  }));
}

export async function voidInvoice(caller: InventoryCaller, id: string, reason: string): Promise<InventoryResult<{ voided: true }>> {
  return guardedInventory(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    const invoice = await tx.purchaseInvoice.findFirst({ where: { id }, select: { id: true, branchId: true, void: { select: { id: true } },
      batches: { select: { id: true, itemId: true, remaining: true } } } });
    const out = await outOfReach(tx, caller, "purchase_invoices", invoice, "purchaseInvoice");
    if (out !== null || invoice === null) return out ?? refused("NOT_FOUND", { resource: "purchaseInvoice" });
    if (invoice.void !== null) return refused("ALREADY_IN_THAT_STATE");
    await tx.purchaseInvoiceVoid.create({ data: injected({ id: uuidv7(), invoiceId: id, reason: reason.trim(), voidedByUserId: caller.actor.userId }) });
    for (const batch of invoice.batches) {
      if (batch.remaining === 0) continue;
      await tx.stockMovement.create({ data: injected({ id: uuidv7(), batchId: batch.id, itemId: batch.itemId, branchId: invoice.branchId, kind: "VOID", quantity: -batch.remaining,
        invoiceId: id, reason: reason.trim(), createdByUserId: caller.actor.userId }) });
    }
    const expense = await tx.expense.findFirst({ where: { purchaseInvoiceId: id }, select: { id: true } });
    if (expense !== null) await tx.expenseVoid.create({ data: injected({ id: uuidv7(), expenseId: expense.id, reason: reason.trim(), voidedByUserId: caller.actor.userId }) });
    return ok({ voided: true as const });
  }));
}

export async function listInvoices(caller: InventoryCaller, query: { month: string; branchId?: string; supplier?: string }) {
  const [y, m] = query.month.split("-").map(Number) as [number, number];
  const from = new Date(Date.UTC(y, m - 1, 1));
  const to = new Date(Date.UTC(y, m, 1));
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const rows = await tx.purchaseInvoice.findMany({
      where: { purchasedOn: { gte: from, lt: to }, AND: [readBranchWhere("createdAt"), query.branchId ? { branchId: query.branchId } : {}] },
      orderBy: [{ purchasedOn: "desc" }, { createdAt: "desc" }],
      include: { branch: { select: { name: true } }, enteredBy: { select: { fullName: true } }, void: { include: { voidedBy: { select: { fullName: true } } } },
        batches: { include: { item: { select: { name: true, unit: true } } } }, officeFile: { select: { id: true, fileName: true } } },
    });
    const needle = query.supplier ? normaliseArabicName(query.supplier) : "";
    return rows.filter((r) => needle === "" || normaliseArabicName(r.supplierName).includes(needle)).map((r) => ({
      id: r.id, branchId: r.branchId, branchName: r.branch.name, supplierName: r.supplierName, supplierInvoiceNumber: r.supplierInvoiceNumber, purchasedOn: dateOnly(r.purchasedOn), totalMinor: r.totalMinor, currency: r.currency,
      enteredBy: r.enteredBy.fullName, file: r.officeFile, used: r.batches.some((b) => b.remaining < b.quantity) && r.void === null,
      void: r.void === null ? null : { reason: r.void.reason, by: r.void.voidedBy.fullName, at: r.void.createdAt.toISOString() },
      lines: r.batches.map((b) => ({ itemName: b.item.name, unit: b.item.unit, quantity: b.quantity, unitPriceMinor: b.unitPriceMinor, expiryDate: b.expiryDate === null ? null : dateOnly(b.expiryDate) })),
    }));
  });
}

export async function suppliers(caller: InventoryCaller, typed: string): Promise<string[]> {
  const needle = normaliseArabicName(typed);
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const rows = await tx.purchaseInvoice.findMany({ where: readBranchWhere("createdAt"), distinct: ["supplierName"], select: { supplierName: true }, orderBy: { supplierName: "asc" }, take: 500 });
    return rows.map((r) => r.supplierName).filter((name) => needle === "" || normaliseArabicName(name).includes(needle)).slice(0, 10);
  });
}
