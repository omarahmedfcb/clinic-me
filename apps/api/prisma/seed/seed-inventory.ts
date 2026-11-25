// INVENTORY-DESIGN: items, purchase invoices with their CONSUMABLES expense rows, one voided invoice, consumption on completed visits,
// one shortfall, one adjustment, and stock that is low, expiring and expired, all dated from the reference date and never the clock.
import { uuidv7 } from "uuidv7";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { writeModuleExpense } from "../../src/modules/expenses/module-expense.ts";

const ITEMS = [
  { key: "gloves", name: "قفازات طبية مقاس M", unit: "علبة", brand: "Sterile", barcode: "6221000000011", reorderLevel: null },
  { key: "gauze", name: "شاش معقم 10×10", unit: "عبوة", brand: null, barcode: null, reorderLevel: null },
  { key: "syringe", name: "سرنجة 5 مل", unit: "قطعة", brand: "Medico", barcode: "6221000000028", reorderLevel: null },
  { key: "alcohol", name: "كحول طبي 70%", unit: "زجاجة", brand: null, barcode: "6221000000035", reorderLevel: 5 },
  { key: "depressor", name: "خافض لسان خشبي", unit: "علبة", brand: null, barcode: null, reorderLevel: null },
] as const;
type Key = (typeof ITEMS)[number]["key"];
interface Line { item: Key; quantity: number; unitPriceMinor: number; expiryDays: number | null }

const day = (reference: Date, offset: number) => new Date(Date.UTC(reference.getUTCFullYear(), reference.getUTCMonth(), reference.getUTCDate() + offset));
const iso = (date: Date) => date.toISOString().slice(0, 10);

async function invoice(tx: TransactionClient, ids: Map<Key, string>, reference: Date, input: { branchId: string; supplier: string; offset: number; userId: string; lines: Line[] }) {
  const id = uuidv7();
  const at = day(reference, input.offset);
  const totalMinor = input.lines.reduce((sum, l) => sum + l.quantity * l.unitPriceMinor, 0);
  const supplierInvoiceNumber = `F-${1000 - input.offset}`;
  await tx.purchaseInvoice.create({ data: injected({ id, branchId: input.branchId, supplierName: input.supplier, supplierInvoiceNumber, purchasedOn: at, totalMinor,
    enteredByUserId: input.userId, createdAt: at }) });
  const batches: Partial<Record<Key, string>> = {};
  for (const line of input.lines) {
    const batchId = uuidv7();
    batches[line.item] = batchId;
    await tx.stockBatch.create({ data: injected({ id: batchId, invoiceId: id, itemId: ids.get(line.item)!, branchId: input.branchId, quantity: line.quantity,
      unitPriceMinor: line.unitPriceMinor, expiryDate: line.expiryDays === null ? null : day(reference, line.expiryDays), createdAt: at }) });
    await tx.stockMovement.create({ data: injected({ id: uuidv7(), batchId, itemId: ids.get(line.item)!, branchId: input.branchId, kind: "PURCHASE", quantity: line.quantity,
      invoiceId: id, createdByUserId: input.userId, createdAt: at }) });
  }
  const expense = await writeModuleExpense(tx, { source: "PURCHASE", purchaseInvoiceId: id, branchId: input.branchId, amountMinor: totalMinor, expenseDate: iso(at),
    note: `${input.supplier} #${supplierInvoiceNumber}`, enteredByUserId: input.userId });
  return { id, batches, expenseId: expense.id };
}

export async function seedInventory(staff: { tenantId: string; userIdByKey: Map<string, string> }, actor: ActorContext, reference: Date,
  secondBranchId: string | null): Promise<{ items: number; invoices: number; movements: number }> {
  const userId = staff.userIdByKey.get("admin") ?? staff.userIdByKey.get("owner");
  if (userId === undefined) throw new Error("seedInventory: the clinic has no admin or owner.");
  return withTenant(staff.tenantId, actor, async (tx) => {
    const branchId = (await tx.branch.findFirstOrThrow({ where: { isDefault: true }, select: { id: true } })).id;
    const ids = new Map<Key, string>();
    for (const item of ITEMS) {
      const id = uuidv7();
      ids.set(item.key, id);
      await tx.inventoryItem.create({ data: injected({ id, name: item.name, unit: item.unit, brand: item.brand, barcode: item.barcode, reorderLevel: item.reorderLevel }) });
    }
    const nile = "شركة النيل للمستلزمات الطبية";
    await invoice(tx, ids, reference, { branchId, supplier: "صيدلية الشفاء", offset: -60, userId, lines: [{ item: "gloves", quantity: 4, unitPriceMinor: 9_500, expiryDays: -3 }] });
    const main = await invoice(tx, ids, reference, { branchId, supplier: nile, offset: -20, userId, lines: [
      { item: "gloves", quantity: 20, unitPriceMinor: 9_000, expiryDays: 30 },
      { item: "gauze", quantity: 50, unitPriceMinor: 1_500, expiryDays: null },
      { item: "syringe", quantity: 100, unitPriceMinor: 250, expiryDays: 400 },
    ] });
    await invoice(tx, ids, reference, { branchId, supplier: nile, offset: -15, userId, lines: [{ item: "alcohol", quantity: 6, unitPriceMinor: 4_000, expiryDays: 700 }] });
    const twice = await invoice(tx, ids, reference, { branchId, supplier: "شركه النيل للمستلزمات الطبيه", offset: -14, userId, lines: [{ item: "alcohol", quantity: 6, unitPriceMinor: 4_000, expiryDays: 700 }] });
    const voidedAt = day(reference, -13);
    await tx.purchaseInvoiceVoid.create({ data: injected({ id: uuidv7(), invoiceId: twice.id, reason: "أُدخلت مرتين", voidedByUserId: userId, createdAt: voidedAt }) });
    await tx.stockMovement.create({ data: injected({ id: uuidv7(), batchId: twice.batches.alcohol!, itemId: ids.get("alcohol")!, branchId, kind: "VOID", quantity: -6, invoiceId: twice.id,
      reason: "أُدخلت مرتين", createdByUserId: userId, createdAt: voidedAt }) });
    await tx.expenseVoid.create({ data: injected({ id: uuidv7(), expenseId: twice.expenseId, reason: "أُدخلت مرتين", voidedByUserId: userId }) });
    let invoices = 5;
    if (secondBranchId !== null) {
      await invoice(tx, ids, reference, { branchId: secondBranchId, supplier: nile, offset: -18, userId, lines: [{ item: "gauze", quantity: 10, unitPriceMinor: 1_500, expiryDays: null }] });
      invoices += 1;
    }

    const visits = await tx.visit.findMany({ where: { status: "COMPLETED", branchId }, orderBy: { completedAt: "desc" }, take: 4, select: { id: true } });
    const used: { item: Key; quantity: number }[][] = [[{ item: "gloves", quantity: 1 }, { item: "syringe", quantity: 2 }], [{ item: "gauze", quantity: 2 }, { item: "alcohol", quantity: 1 }],
      [{ item: "syringe", quantity: 1 }, { item: "alcohol", quantity: 2 }], [{ item: "gloves", quantity: 1 }, { item: "depressor", quantity: 2 }]];
    const alcohol = (await tx.stockBatch.findFirstOrThrow({ where: { itemId: ids.get("alcohol")!, remaining: { gt: 0 } }, select: { id: true } })).id;
    let movements = 0;
    for (const [index, visit] of visits.entries()) {
      const at = day(reference, -6 + index);
      for (const line of used[index]!) {
        const drawFrom = line.item === "depressor" ? null : line.item === "alcohol" ? alcohol : main.batches[line.item]!;
        await tx.stockMovement.create({ data: injected({ id: uuidv7(), batchId: drawFrom, itemId: ids.get(line.item)!, branchId, kind: drawFrom === null ? "SHORTFALL" : "CONSUMPTION",
          quantity: -line.quantity, visitId: visit.id, createdByUserId: userId, createdAt: at }) });
        movements += 1;
      }
    }
    await tx.stockMovement.create({ data: injected({ id: uuidv7(), batchId: main.batches.syringe!, itemId: ids.get("syringe")!, branchId, kind: "ADJUSTMENT", quantity: -90,
      reason: "تصحيح جرد", createdByUserId: userId, createdAt: day(reference, -2) }) });
    return { items: ITEMS.length, invoices, movements: movements + 1 };
  });
}
