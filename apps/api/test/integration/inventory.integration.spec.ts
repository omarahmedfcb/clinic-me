// INVENTORY-DESIGN over HTTP: the receptionist's purchase grant, an invoice's batches and its CONSUMABLES expense row, the void refused
// once a batch is used, adjustments, the barcode, and every read kept to the caller's branches and clinic.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../../src/app.module.ts";
import { todayInClinic } from "../../src/common/clinic-time.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6364f8cfc0f01f0005fe02fea7d6a8a40000000049454e44ae426082", "hex");

describe("inventory: purchases, voids, adjustments and the receptionist's grant (INVENTORY-DESIGN)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  let branchA = "";
  let branchB = "";
  let storageRoot = "";
  let today = "";
  let month = "";
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  const memberships: Record<string, string> = {};
  const as = <T>(work: (tx: TransactionClient) => Promise<T>, fixture = clinic) => withTenant(fixture.tenantId, actorFor(fixture.userId), work);

  const call = async (who: string, method: string, path: string, body?: unknown, branch?: string) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[who]}`, ...(branch === undefined ? {} : { "x-branch-id": branch }), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: (text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text) as Record<string, unknown> & unknown[] };
  };
  async function member(fixture: ClinicFixture, key: string, role: MembershipRole, onlyBranch?: string): Promise<void> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    memberships[key] = membershipId;
    await as(async (tx) => {
      await tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) });
      if (onlyBranch === undefined) return;
      await tx.membership.update({ where: { id: membershipId }, data: { branchScope: "SELECTED" } });
      await tx.membershipBranch.deleteMany({ where: { membershipId } });
      await tx.membershipBranch.create({ data: injected({ id: randomUUID(), membershipId, branchId: onlyBranch }) });
    }, fixture);
    tokens[key] = await issueAccessToken({ sub: userId, membershipId, tenantId: fixture.tenantId, role });
  }
  const newItem = async (name: string, barcode?: string) => {
    const created = await call("admin", "POST", "/inventory/items", { name, unit: "piece", ...(barcode === undefined ? {} : { barcode }) });
    expect(created.status).toBe(201);
    return String(created.body["id"]);
  };
  const purchase = (who: string, branchId: string, lines: ({ itemId?: string; quantity: number; unitPriceMinor: number; expiryDate?: string } & Record<string, unknown>)[], extra: object = {}) =>
    call(who, "POST", "/inventory/invoices", { branchId, supplierName: "Nile Supplies", supplierInvoiceNumber: "F-1001", purchasedOn: today, lines, ...extra }, branchId);
  const upload = async (who: string) => {
    const form = new FormData();
    form.append("file", new Blob([PNG], { type: "image/png" }), "invoice.png");
    return (await (await fetch(`${baseUrl}/inventory/files`, { method: "POST", headers: { authorization: `Bearer ${tokens[who]}` }, body: form })).json()) as { id: string };
  };
  const remaining = (invoiceId: string) => as((tx) => tx.stockBatch.findMany({ where: { invoiceId }, select: { remaining: true } }));

  beforeAll(async () => {
    storageRoot = mkdtempSync(join(tmpdir(), "inventory-"));
    process.env["ATTACHMENTS_STORAGE_ROOT"] = storageRoot;
    clinic = await seedClinic();
    other = await seedClinic();
    branchA = clinic.branchId;
    branchB = randomUUID();
    await as((tx) => tx.branch.create({ data: injected({ id: branchB, name: "B", address: "Giza", phone: "+201000000002", receiptPrefix: "B", invoicePrefix: "B" }) }));
    const { timezone } = await as((tx) => tx.tenant.findUniqueOrThrow({ where: { id: clinic.tenantId }, select: { timezone: true } }));
    today = todayInClinic(timezone);
    month = today.slice(0, 7);
    await member(clinic, "owner", "OWNER");
    await member(clinic, "admin", "ADMIN");
    await member(clinic, "desk", "RECEPTIONIST", branchA);
    await member(clinic, "doctor", "DOCTOR");
    await member(clinic, "adminA", "ADMIN", branchA);
    await member(clinic, "adminB", "ADMIN", branchB);
    await member(other, "otherAdmin", "ADMIN");
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await teardownClinic(other);
    for (const userId of users) await deleteTestUser(userId);
    rmSync(storageRoot, { recursive: true, force: true });
  });

  test("a receptionist is refused purchases until granted, and again once the grant is withdrawn", async () => {
    const invoices = () => call("desk", "GET", `/inventory/invoices?month=${month}`);
    expect((await invoices()).status).toBe(403);
    expect((await call("desk", "PUT", `/inventory/grants/purchase/${memberships["desk"]}`, { granted: true })).status).toBe(403);
    expect((await call("doctor", "GET", "/inventory/purchase/items")).status).toBe(403);
    expect((await call("admin", "PUT", `/inventory/grants/purchase/${memberships["desk"]}`, { granted: true })).status).toBe(200);
    expect((await invoices()).status).toBe(200);
    const listed = (await call("owner", "GET", "/inventory/grants/purchase")).body as unknown as { membershipId: string; granted: boolean }[];
    expect(listed.find((row) => row.membershipId === memberships["desk"])).toMatchObject({ granted: true });
    expect((await call("desk", "GET", "/inventory/items")).status).toBe(403);
    expect((await call("owner", "PUT", `/inventory/grants/purchase/${memberships["desk"]}`, { granted: false })).status).toBe(200);
    expect((await invoices()).status).toBe(403);
    expect((await call("admin", "PUT", `/inventory/grants/purchase/${memberships["adminA"]}`, { granted: true })).body).toMatchObject({ code: "NOT_FOUND" });
  });

  test("a purchase writes its batches, their movements, and one CONSUMABLES expense row carrying the invoice photo", async () => {
    const gloves = await newItem("Gloves");
    const photo = await upload("admin");
    const saved = await purchase("admin", branchA, [{ itemId: gloves, quantity: 100, unitPriceMinor: 250, expiryDate: "2030-01-01" }], { officeFileId: photo.id });
    expect(saved.status).toBe(201);
    expect(saved.body["totalMinor"]).toBe(25_000);
    const expense = await as((tx) => tx.expense.findFirstOrThrow({ where: { purchaseInvoiceId: String(saved.body["id"]) }, include: { category: { select: { builtinKey: true } } } }));
    expect(expense).toMatchObject({ amountMinor: 25_000, branchId: branchA, source: "PURCHASE", officeFileId: photo.id, category: { builtinKey: "CONSUMABLES" } });
    expect(await remaining(String(saved.body["id"]))).toEqual([{ remaining: 100 }]);
    expect((await call("admin", "GET", `/inventory/files/${photo.id}/content`)).status).toBe(200);
    expect((await call("otherAdmin", "GET", `/inventory/files/${photo.id}/content`)).status).toBe(404);
  });

  test("the supplier's invoice number is required, listed with the invoice, and written on its expense row's note", async () => {
    const gauze = await newItem("Gauze roll");
    const line = [{ itemId: gauze, quantity: 3, unitPriceMinor: 100 }];
    expect((await purchase("admin", branchA, line, { supplierInvoiceNumber: undefined })).body).toMatchObject({ code: "INVALID_FIELD" });
    expect((await purchase("admin", branchA, line, { supplierInvoiceNumber: "   " })).body).toMatchObject({ code: "INVALID_FIELD" });
    const saved = await purchase("admin", branchA, line, { supplierInvoiceNumber: " F-2041 " });
    expect(saved.status).toBe(201);
    const listed = (await call("admin", "GET", `/inventory/invoices?month=${month}`)).body as unknown as { id: string; supplierInvoiceNumber: string }[];
    expect(listed.find((row) => row.id === saved.body["id"])).toMatchObject({ supplierInvoiceNumber: "F-2041" });
    const expense = await as((tx) => tx.expense.findFirstOrThrow({ where: { purchaseInvoiceId: String(saved.body["id"]) }, select: { note: true, amountMinor: true } }));
    expect(expense).toEqual({ note: "Nile Supplies #F-2041", amountMinor: 300 });
  });

  test("a line creates its item inline only for whoever manages items, in the invoice's own transaction", async () => {
    const fresh = { newItem: { name: "Cotton roll", unit: "roll", reorderLevel: 4, barcode: "6229990000001" }, quantity: 10, unitPriceMinor: 30 };
    const saved = await purchase("admin", branchA, [fresh]);
    expect(saved.status).toBe(201);
    const made = await as((tx) => tx.inventoryItem.findFirstOrThrow({ where: { barcode: "6229990000001" }, select: { name: true, unit: true, reorderLevel: true } }));
    expect(made).toEqual({ name: "Cotton roll", unit: "roll", reorderLevel: 4 });
    expect(await remaining(String(saved.body["id"]))).toEqual([{ remaining: 10 }]);

    const invoices = () => as((tx) => tx.purchaseInvoice.count());
    const before = await invoices();
    expect((await purchase("admin", branchA, [{ ...fresh, newItem: { name: "Another", unit: "box", barcode: "6229990000001" } }])).body).toMatchObject({ code: "BARCODE_TAKEN" });
    expect((await purchase("admin", branchA, [{ quantity: 1, unitPriceMinor: 1 }])).body).toMatchObject({ code: "INVALID_FIELD" });
    const gloves = await newItem("Gloves inline");
    expect((await purchase("admin", branchA, [{ ...fresh, itemId: gloves }])).body).toMatchObject({ code: "INVALID_FIELD" });

    expect((await call("admin", "PUT", `/inventory/grants/purchase/${memberships["desk"]}`, { granted: true })).status).toBe(200);
    expect((await purchase("desk", branchA, [{ ...fresh, newItem: { name: "Desk-made", unit: "box" } }])).status).toBe(403);
    expect((await purchase("desk", branchA, [{ itemId: gloves, quantity: 1, unitPriceMinor: 5 }])).status).toBe(201);
    expect((await call("admin", "PUT", `/inventory/grants/purchase/${memberships["desk"]}`, { granted: false })).status).toBe(200);
    expect(await as((tx) => tx.inventoryItem.count({ where: { name: { in: ["Another", "Desk-made"] } } }))).toBe(0);
    expect(await invoices()).toBe(before + 1);
  });

  test("the owner enters, lists and voids a purchase invoice like an admin, inline items included", async () => {
    const line = { newItem: { name: "Owner-bought masks", unit: "box" }, quantity: 2, unitPriceMinor: 400 };
    const saved = await purchase("owner", branchA, [line], { supplierInvoiceNumber: "O-77" });
    expect(saved.status).toBe(201);
    expect((await call("owner", "GET", "/inventory/purchase/items")).status).toBe(200);
    const listed = (await call("owner", "GET", `/inventory/invoices?month=${month}`)).body as unknown as { id: string }[];
    expect(listed.some((row) => row.id === saved.body["id"])).toBe(true);
    expect((await call("owner", "POST", `/inventory/invoices/${String(saved.body["id"])}/void`, { reason: "entered twice" }, branchA)).status).toBe(200);
  });

  test("the barcode finds its item, and a barcode already taken in the clinic is refused", async () => {
    const id = await newItem("Syringe 5ml", "6221234567890");
    expect((await call("admin", "GET", "/inventory/purchase/barcode/6221234567890")).body).toMatchObject({ id });
    expect((await call("admin", "GET", "/inventory/purchase/barcode/0000000000000")).status).toBe(404);
    const again = await call("admin", "POST", "/inventory/items", { name: "Other", unit: "piece", barcode: "6221234567890" });
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ code: "BARCODE_TAKEN" });
    expect((await call("otherAdmin", "GET", "/inventory/purchase/barcode/6221234567890")).status).toBe(404);
  });

  test("an unused invoice is voided with its stock and its expense row; once a batch is used, the void is refused", async () => {
    const gauze = await newItem("Gauze");
    const unused = String((await purchase("admin", branchA, [{ itemId: gauze, quantity: 10, unitPriceMinor: 100 }])).body["id"]);
    expect((await call("admin", "POST", `/inventory/invoices/${unused}/void`, { reason: "entered twice" }, branchA)).status).toBe(200);
    expect(await remaining(unused)).toEqual([{ remaining: 0 }]);
    expect(await as((tx) => tx.expenseVoid.count({ where: { expense: { purchaseInvoiceId: unused } } }))).toBe(1);
    expect((await call("admin", "POST", `/inventory/invoices/${unused}/void`, { reason: "again" }, branchA)).body).toMatchObject({ code: "ALREADY_IN_THAT_STATE" });

    const used = String((await purchase("admin", branchA, [{ itemId: gauze, quantity: 10, unitPriceMinor: 100 }])).body["id"]);
    const [batch] = await as((tx) => tx.stockBatch.findMany({ where: { invoiceId: used }, select: { id: true } }));
    expect((await call("admin", "POST", "/inventory/adjustments", { itemId: gauze, branchId: branchA, batchId: batch!.id, quantity: -1, reason: "dropped" }, branchA)).status).toBe(201);
    const refusedVoid = await call("admin", "POST", `/inventory/invoices/${used}/void`, { reason: "wrong price" }, branchA);
    expect(refusedVoid.status).toBe(409);
    expect(refusedVoid.body).toMatchObject({ code: "INVOICE_ALREADY_USED" });
    expect(await remaining(used)).toEqual([{ remaining: 9 }]);
    expect(await as((tx) => tx.expenseVoid.count({ where: { expense: { purchaseInvoiceId: used } } }))).toBe(0);
  });

  test("an adjustment needs a reason and never takes a batch below zero; up without a batch opens one", async () => {
    const mask = await newItem("Mask");
    const invoice = String((await purchase("admin", branchA, [{ itemId: mask, quantity: 5, unitPriceMinor: 300 }])).body["id"]);
    const [batch] = await as((tx) => tx.stockBatch.findMany({ where: { invoiceId: invoice }, select: { id: true } }));
    const adjust = (body: object) => call("admin", "POST", "/inventory/adjustments", { itemId: mask, branchId: branchA, ...body }, branchA);
    expect((await adjust({ batchId: batch!.id, quantity: -1, reason: " " })).status).toBe(400);
    const below = await adjust({ batchId: batch!.id, quantity: -6, reason: "counted" });
    expect(below.status).toBe(422);
    expect(below.body).toMatchObject({ code: "ADJUSTMENT_EXCEEDS_BATCH" });
    const opened = await adjust({ quantity: 4, reason: "found a box" });
    expect(opened.status).toBe(201);
    expect(await as((tx) => tx.stockBatch.findUniqueOrThrow({ where: { id: String(opened.body["batchId"]) }, select: { remaining: true, unitPriceMinor: true } })))
      .toEqual({ remaining: 4, unitPriceMinor: 300 });
    expect((await call("desk", "POST", "/inventory/adjustments", { itemId: mask, branchId: branchA, quantity: 1, reason: "x" })).status).toBe(403);
  });

  test("another branch's stock is neither listed nor counted", async () => {
    const swab = await newItem("Swab");
    await purchase("admin", branchA, [{ itemId: swab, quantity: 7, unitPriceMinor: 50 }]);
    await purchase("admin", branchB, [{ itemId: swab, quantity: 3, unitPriceMinor: 50 }]);
    const items = (await call("adminA", "GET", "/inventory/items")).body as unknown as { id: string; stock: { branchId: string; onHand: number }[] }[];
    expect(items.find((i) => i.id === swab)!.stock).toEqual([expect.objectContaining({ branchId: branchA, onHand: 7 })]);
    const stock = (await call("adminB", "GET", "/inventory/reports/stock")).body as unknown as { rows: { itemId: string; onHand: number; valueMinor: number }[] };
    expect(stock.rows.find((r) => r.itemId === swab)).toMatchObject({ onHand: 3, valueMinor: 150 });
    const moves = (await call("adminB", "GET", `/inventory/reports/movement?month=${month}`)).body as unknown as { rows: { itemId: string; branchId: string }[] };
    expect(moves.rows.filter((r) => r.itemId === swab).map((r) => r.branchId)).toEqual([branchB]);
    const history = (await call("adminA", "GET", `/inventory/items/${swab}/history`)).body as unknown as { batches: { branchId: string }[] };
    expect(history.batches.map((b) => b.branchId)).toEqual([branchA]);
    const warned = (await call("adminA", "GET", "/inventory/warnings")).body as unknown as { low: { itemId: string; branchName: string }[] };
    expect(warned.low.every((w) => w.branchName !== "B")).toBe(true);
    expect((await call("otherAdmin", "GET", `/inventory/items/${swab}/history`)).status).toBe(404);
  });

  test("another branch's invoices are neither listed, suggested nor voided", async () => {
    const cotton = await newItem("Cotton");
    const photo = await upload("adminB");
    const inB = String((await purchase("adminB", branchB, [{ itemId: cotton, quantity: 2, unitPriceMinor: 10 }], { supplierName: "Delta Medical", officeFileId: photo.id })).body["id"]);
    expect((await call("adminB", "GET", `/inventory/files/${photo.id}/content`)).status).toBe(200);
    expect((await call("adminA", "GET", `/inventory/files/${photo.id}/content`)).status).toBe(404);
    const listed = (await call("adminA", "GET", `/inventory/invoices?month=${month}`)).body as unknown as { id: string; branchId: string }[];
    expect(listed.every((r) => r.branchId === branchA)).toBe(true);
    expect((await call("adminA", "GET", "/inventory/suppliers?q=delta")).body).toEqual([]);
    expect((await call("adminB", "GET", "/inventory/suppliers?q=delta")).body).toEqual(["Delta Medical"]);
    expect((await call("adminA", "POST", `/inventory/invoices/${inB}/void`, { reason: "x" })).status).toBe(404);
    expect((await purchase("adminA", branchB, [{ itemId: cotton, quantity: 1, unitPriceMinor: 10 }])).status).toBe(404);
    expect((await call("otherAdmin", "POST", `/inventory/invoices/${inB}/void`, { reason: "x" })).status).toBe(404);
  });
});
