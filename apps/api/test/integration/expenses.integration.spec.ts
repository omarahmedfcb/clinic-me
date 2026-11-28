// EXPENSES-DESIGN (approved on #309): the ledger over HTTP. Owner and admin only; insert-only with voids; branch-scoped; a bill's file
// on the attachments' storage; and a profit-and-loss whose income is the payments report's own collected figure, refunds subtracted.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Client } from "pg";
import { paymentRow, staffRow } from "./attendance-fixtures.ts";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { readSheet } from "read-excel-file/node";
import { writeModuleExpense } from "../../src/modules/expenses/module-expense.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const MONTH = "2026-10";
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6364f8cfc0f01f0005fe02fea7d6a8a40000000049454e44ae426082", "hex");

describe("the expense ledger and its profit and loss (EXPENSES-DESIGN)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  let branchA = "";
  let branchB = "";
  let storageRoot = "";
  const users: string[] = [];
  const tokens: Record<string, string> = {};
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
    await as(async (tx) => {
      await tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) });
      if (onlyBranch === undefined) return;
      await tx.membership.update({ where: { id: membershipId }, data: { branchScope: "SELECTED" } });
      await tx.membershipBranch.deleteMany({ where: { membershipId } });
      await tx.membershipBranch.create({ data: injected({ id: randomUUID(), membershipId, branchId: onlyBranch }) });
    }, fixture);
    tokens[key] = await issueAccessToken({ sub: userId, membershipId, tenantId: fixture.tenantId, role });
  }
  const receipt = (branchId: string, day: string, amountMinor: number) =>
    as((tx) => tx.payment.create({ data: injected({ id: randomUUID(), branchId, patientId: clinic.patientId, amountMinor, method: "CASH", status: "PAID",
      receiptDate: new Date(`${day}T00:00:00Z`), paidAt: new Date(`${day}T08:00:00Z`) }) }));

  beforeAll(async () => {
    storageRoot = mkdtempSync(join(tmpdir(), "expenses-"));
    process.env["ATTACHMENTS_STORAGE_ROOT"] = storageRoot;
    clinic = await seedClinic();
    other = await seedClinic();
    branchA = clinic.branchId;
    branchB = randomUUID();
    await as((tx) => tx.branch.create({ data: injected({ id: branchB, name: "B", address: "Giza", phone: "+201000000002", receiptPrefix: "B", invoicePrefix: "B" }) }));
    await member(clinic, "owner", "OWNER");
    await member(clinic, "admin", "ADMIN");
    await member(clinic, "desk", "RECEPTIONIST");
    await member(clinic, "doctor", "DOCTOR");
    await member(other, "otherAdmin", "ADMIN");
    await member(clinic, "adminA", "ADMIN", branchA);
    await member(clinic, "adminB", "ADMIN", branchB);
    await receipt(branchA, `${MONTH}-05`, 50_000);
    await receipt(branchB, `${MONTH}-06`, 20_000);
    const overpaid = (await receipt(branchA, "2026-09-20", 3_000)).id;
    await as((tx) => tx.patientCredit.create({ data: injected({ id: randomUUID(), patientId: clinic.patientId, movement: "CREDIT", amountMinor: 3_000,
      reason: "overpaid", sourcePaymentId: overpaid, actorUserId: clinic.userId, createdAt: new Date(`${MONTH}-06T10:00:00Z`) }) }));
    await as((tx) => tx.patientCredit.create({ data: injected({ id: randomUUID(), patientId: clinic.patientId, movement: "REFUNDED", amountMinor: 3_000,
      reason: "returned", actorUserId: clinic.userId, createdAt: new Date(`${MONTH}-07T10:00:00Z`) }) }));
    for (const row of await as((tx) => tx.expenseCategory.findMany({ select: { id: true, builtinKey: true } }))) if (row.builtinKey) cat[row.builtinKey] = row.id;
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

  const period = `from=${MONTH}-01&to=${MONTH}-31`;
  const cat: Record<string, string> = {};
  const record = (body: Record<string, unknown>, branch: string | null = branchA, who = "admin") => {
    const { category, ...rest } = body;
    return call(who, "POST", "/expenses", { ...rest, categoryId: cat[String(category)] ?? category }, branch ?? undefined);
  };

  test("reception and doctors are refused the ledger and the report; owner and admin read them", async () => {
    for (const who of ["desk", "doctor"]) {
      expect((await call(who, "GET", `/expenses?${period}`)).status).toBe(403);
      expect((await call(who, "GET", `/reports/profit-and-loss?${period}`)).status).toBe(403);
      expect((await record({ category: "RENT", amountMinor: 100, expenseDate: `${MONTH}-01` }, branchA, who)).status).toBe(403);
    }
    expect((await call("owner", "GET", `/expenses?${period}`)).status).toBe(200);
    expect((await call("admin", "GET", `/reports/profit-and-loss?${period}`)).status).toBe(200);
  });

  test("an expense is recorded in the branch chosen; with several branches and none chosen it is refused", async () => {
    const rent = await record({ category: "RENT", amountMinor: 15_000, expenseDate: `${MONTH}-01`, note: "October rent" });
    expect(rent.status).toBe(201);
    expect((await record({ category: "RENT", amountMinor: 15_000, expenseDate: `${MONTH}-01` }, null)).body).toMatchObject({ code: "BRANCH_REQUIRED" });
    expect((await record({ category: "RENT", amountMinor: 0, expenseDate: `${MONTH}-01` })).status).toBe(400);
    expect((await record({ category: "PARKING", amountMinor: 10, expenseDate: `${MONTH}-01` })).status).toBe(400);
    const listed = (await call("admin", "GET", `/expenses?${period}`, undefined, branchA)).body as unknown as { id: string; branchId: string; currency: string; note: string }[];
    expect(listed.find((row) => row.id === rent.body["id"])).toMatchObject({ branchId: branchA, currency: "EGP", note: "October rent" });
  });

  test("a branch's ledger shows only that branch; the whole clinic's shows both", async () => {
    await record({ category: "MAINTENANCE", amountMinor: 2_500, expenseDate: `${MONTH}-10` }, branchB);
    const inB = (await call("admin", "GET", `/expenses?${period}`, undefined, branchB)).body as unknown as { branchId: string }[];
    expect(inB.length).toBeGreaterThan(0);
    expect(inB.every((row) => row.branchId === branchB)).toBe(true);
    const all = (await call("admin", "GET", `/expenses?${period}`)).body as unknown as { branchId: string }[];
    expect(new Set(all.map((row) => row.branchId))).toEqual(new Set([branchA, branchB]));
  });

  test("a void needs a reason, happens once, and is shown struck with who and why; the row itself stays", async () => {
    const wrong = await record({ category: "OTHER", amountMinor: 999, expenseDate: `${MONTH}-12` });
    const id = String(wrong.body["id"]);
    expect((await call("admin", "POST", `/expenses/${id}/void`, { reason: "" }, branchA)).status).toBe(400);
    expect((await call("admin", "POST", `/expenses/${id}/void`, { reason: "typed twice" }, branchA)).status).toBe(200);
    expect((await call("admin", "POST", `/expenses/${id}/void`, { reason: "again" }, branchA))).toMatchObject({ status: 409, body: { code: "EXPENSE_ALREADY_VOIDED" } });
    const row = ((await call("admin", "GET", `/expenses?${period}`, undefined, branchA)).body as unknown as { id: string; void: { reason: string } | null }[]).find((r) => r.id === id);
    expect(row?.void?.reason).toBe("typed twice");
    expect((await call("admin", "POST", `/expenses/${randomUUID()}/void`, { reason: "x" }, branchA)).body).toMatchObject({ code: "NOT_FOUND", params: { resource: "expense" } });
  });

  test("the profit and loss: income is the payments report's collected, refunds subtracted, voids left out, by category", async () => {
    const pnl = (await call("admin", "GET", `/reports/profit-and-loss?${period}`)).body as unknown as Record<string, unknown> & { categories: { key: string | null; amountMinor: number; count: number }[] };
    const report = (await call("admin", "GET", `/reports/payments?period=MONTH&on=${MONTH}`)).body as Record<string, unknown>;
    expect(pnl["incomeMinor"]).toBe(report["collectedMinor"]);
    expect(pnl["incomeMinor"]).toBe(70_000);
    expect(pnl["refundsMinor"]).toBe(3_000);
    expect(pnl["expensesMinor"]).toBe(15_000 + 2_500);
    expect(pnl["netMinor"]).toBe(70_000 - 3_000 - 17_500);
    expect(pnl.categories.find((c) => c.key === "RENT")).toMatchObject({ amountMinor: 15_000, count: 1 });
    expect(pnl.categories.find((c) => c.key === "OTHER")).toMatchObject({ amountMinor: 0, count: 0 });
    expect(pnl["scope"]).toBe("clinic");
    expect(pnl["branchName"]).toBeNull();
  });

  test("one branch of several: its own income and expenses, and refunds not attributable to it", async () => {
    const pnl = (await call("admin", "GET", `/reports/profit-and-loss?${period}`, undefined, branchB)).body as Record<string, unknown>;
    expect(pnl).toMatchObject({ scope: "branch", branchName: "B", incomeMinor: 20_000, refundsMinor: null, expensesMinor: 2_500, netMinor: 17_500 });
    const report = (await call("admin", "GET", `/reports/payments?period=MONTH&on=${MONTH}`, undefined, branchB)).body as Record<string, unknown>;
    expect(pnl["incomeMinor"]).toBe(report["collectedMinor"]);
  });

  test("a bill's file is stored on the attachments' storage, downloaded only, and invisible to another clinic", async () => {
    const form = new FormData();
    form.append("file", new Blob([PNG], { type: "image/png" }), "فاتورة الكهرباء.png");
    const uploaded = await fetch(`${baseUrl}/expenses/files`, { method: "POST", headers: { authorization: `Bearer ${tokens["admin"]}` }, body: form });
    expect(uploaded.status).toBe(201);
    const file = (await uploaded.json()) as { id: string; fileName: string };
    expect(file.fileName).toBe("فاتورة الكهرباء.png");
    expect((await record({ category: "MAINTENANCE", amountMinor: 700, expenseDate: `${MONTH}-15`, officeFileId: file.id })).status).toBe(201);
    const content = await fetch(`${baseUrl}/expenses/files/${file.id}/content`, { headers: { authorization: `Bearer ${tokens["admin"]}` } });
    expect(content.status).toBe(200);
    expect(content.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(Buffer.from(await content.arrayBuffer()).equals(PNG)).toBe(true);
    expect((await fetch(`${baseUrl}/expenses/files/${file.id}/content`, { headers: { authorization: `Bearer ${tokens["otherAdmin"]}` } })).status).toBe(404);
    const text = new FormData();
    text.append("file", new Blob([Buffer.from("not a bill")], { type: "image/png" }), "x.png");
    expect((await (await fetch(`${baseUrl}/expenses/files`, { method: "POST", headers: { authorization: `Bearer ${tokens["admin"]}` }, body: text })).json())).toMatchObject({ code: "UNSUPPORTED_TYPE" });
  });

  const upload = async (who: string) => {
    const form = new FormData();
    form.append("file", new Blob([PNG], { type: "image/png" }), "bill.png");
    return (await (await fetch(`${baseUrl}/expenses/files`, { method: "POST", headers: { authorization: `Bearer ${tokens[who]}` }, body: form })).json()) as { id: string };
  };

  test("a bill in another branch reads as missing, and cannot be attached there either", async () => {
    const billB = await upload("adminB");
    expect((await record({ category: "RENT", amountMinor: 400, expenseDate: "2026-08-02", officeFileId: billB.id }, branchB, "adminB")).status).toBe(201);
    const read = (who: string, id: string) => fetch(`${baseUrl}/expenses/files/${id}/content`, { headers: { authorization: `Bearer ${tokens[who]}` } });
    expect((await read("adminB", billB.id)).status).toBe(200);
    expect((await read("admin", billB.id)).status).toBe(200);
    expect((await read("adminA", billB.id)).status).toBe(404);
    const loose = await upload("adminB");
    expect((await record({ category: "RENT", amountMinor: 400, expenseDate: "2026-08-02", officeFileId: loose.id }, branchA, "adminA")).body)
      .toMatchObject({ code: "NOT_FOUND", params: { resource: "attachment" } });
    expect((await read("adminA", loose.id)).status).toBe(404);
  });

  test("a module writes its row with its reference and category, once per reference, and the ledger cannot void it", async () => {
    const salaryPaymentId = randomUUID();
    await as(async (tx) => {
      const staffMemberId = randomUUID();
      await tx.staffMember.create({ data: injected(staffRow(branchA, { id: staffMemberId, fullName: "Paid Nurse" })) });
      await tx.salaryPayment.create({ data: injected(paymentRow({ id: salaryPaymentId, staffMemberId, branchId: branchA, month: "2026-08", paidMinor: 600_000, issuedByUserId: clinic.userId })) });
    });
    const purchaseInvoiceId = randomUUID();
    await as((tx) => tx.purchaseInvoice.create({ data: injected({ id: purchaseInvoiceId, branchId: branchB, supplierName: "Supplier", supplierInvoiceNumber: "F-1", purchasedOn: new Date("2026-08-03T00:00:00Z"),
      totalMinor: 12_000, enteredByUserId: clinic.userId }) }));
    const salary = await as((tx) => writeModuleExpense(tx, { source: "SALARY", salaryPaymentId, branchId: branchA, amountMinor: 600_000, expenseDate: "2026-08-28", enteredByUserId: clinic.userId }));
    await as((tx) => writeModuleExpense(tx, { source: "PURCHASE", purchaseInvoiceId, branchId: branchB, amountMinor: 12_000, expenseDate: "2026-08-03", enteredByUserId: clinic.userId }));
    await expect(as((tx) => writeModuleExpense(tx, { source: "SALARY", salaryPaymentId, branchId: branchA, amountMinor: 1, expenseDate: "2026-08-28", enteredByUserId: clinic.userId })))
      .rejects.toThrow(/salary_payment_id/);
    const rows = (await call("admin", "GET", "/expenses?from=2026-08-01&to=2026-08-31&source=SALARY")).body as unknown as { id: string; reference: unknown }[];
    expect(rows).toEqual([expect.objectContaining({ id: salary.id, category: { id: cat["SALARIES"], key: "SALARIES", nameAr: "رواتب" }, reference: { salaryPaymentId } })]);
    const purchases = (await call("admin", "GET", "/expenses?from=2026-08-01&to=2026-08-31&source=PURCHASE")).body as unknown as { reference: unknown }[];
    expect(purchases).toEqual([expect.objectContaining({ category: expect.objectContaining({ key: "CONSUMABLES" }), reference: { purchaseInvoiceId } })]);
    expect(await call("admin", "POST", `/expenses/${salary.id}/void`, { reason: "wrong month" }, branchA)).toMatchObject({ status: 409, body: { code: "EXPENSE_VOIDED_BY_ITS_MODULE" } });
    await expect(as((tx) => tx.expenseVoid.create({ data: injected({ id: randomUUID(), expenseId: salary.id, reason: "direct", voidedByUserId: clinic.userId }) })))
      .rejects.toThrow(/voided only through its own module/);
  });

  test("the export holds one branch's rows under that branch: Arabic headers, a date cell, an amount in the clinic's currency", async () => {
    const response = await fetch(`${baseUrl}/expenses/export?${period}`, { headers: { authorization: `Bearer ${tokens["admin"]}`, "x-branch-id": branchB } });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe(`attachment; filename="expenses_${MONTH}-01_${MONTH}-31.xlsx"`);
    const sheet = await readSheet(Buffer.from(await response.arrayBuffer()));
    expect(sheet[0]).toEqual(["التاريخ", "البند", "المصدر", "المبلغ (EGP)", "الفرع", "ملاحظة", "أدخله", "الإلغاء"]);
    expect(sheet.slice(1)).toEqual([[new Date(`${MONTH}-10T00:00:00.000Z`), "صيانة", "يدوي", 25, "B", null, expect.any(String), null]]);
    expect((await call("desk", "GET", `/expenses/export?${period}`)).status).toBe(403);
  });

  test("a cell that would run as a formula is written as text in the export (QA 2026-11-28 P15)", async () => {
    await record({ category: "OTHER", amountMinor: 1_000, expenseDate: `${MONTH}-12`, note: '=HYPERLINK("http://evil.test","click")' });
    const response = await fetch(`${baseUrl}/expenses/export?${period}`, { headers: { authorization: `Bearer ${tokens["admin"]}`, "x-branch-id": branchA } });
    const notes = (await readSheet(Buffer.from(await response.arrayBuffer()))).slice(1).map((row) => row[5]);
    expect(notes).toContain(`'=HYPERLINK("http://evil.test","click")`);
    expect(notes.filter((note) => typeof note === "string" && note.startsWith("="))).toEqual([]);
  });

  test("an expense dated after the clinic's today is refused by name; today itself is not (QA 2026-11-28 P6)", async () => {
    const refusedFuture = await record({ category: "OTHER", amountMinor: 30_000, expenseDate: "2027-06-01", note: "QA" });
    expect(refusedFuture).toMatchObject({ status: 422, body: { code: "EXPENSE_DATE_IN_FUTURE" } });
    const { timezone } = await as((tx) => tx.tenant.findFirstOrThrow({ select: { timezone: true } }));
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
    expect((await record({ category: "OTHER", amountMinor: 1_000, expenseDate: today })).status).toBe(201);
  });

  test("the reference matches the source, by CHECK: a manual row holds none, a module row only its own", async () => {
    const row = (data: Record<string, unknown>) => as((tx) => tx.expense.create({ data: injected({ id: randomUUID(), branchId: branchA, categoryId: cat["OTHER"]!, amountMinor: 10,
      expenseDate: new Date("2026-08-20T00:00:00Z"), enteredByUserId: clinic.userId, ...data }) }));
    await expect(row({ source: "MANUAL", salaryPaymentId: randomUUID() })).rejects.toThrow(/expenses_source_has_its_reference/);
    await expect(row({ source: "PURCHASE", salaryPaymentId: randomUUID() })).rejects.toThrow(/expenses_source_has_its_reference/);
    await expect(row({ source: "SALARY", salaryPaymentId: randomUUID(), purchaseInvoiceId: randomUUID() })).rejects.toThrow(/expenses_source_has_its_reference/);
  });

  test("the database keeps the ledger insert-only, refuses a module row with no reference, and audits every write", async () => {
    const appClient = new Client({ connectionString: process.env["TEST_APP_DATABASE_URL"] });
    await appClient.connect();
    try {
      await appClient.query("BEGIN");
      await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [clinic.tenantId]);
      await expect(appClient.query("UPDATE expenses SET amount_minor = 1")).rejects.toThrow(/permission denied/);
      await appClient.query("ROLLBACK");
    } finally {
      await appClient.end();
    }
    await expect(as((tx) => tx.expense.create({ data: injected({ id: randomUUID(), branchId: branchA, categoryId: cat["SALARIES"]!, amountMinor: 10, expenseDate: new Date(`${MONTH}-20T00:00:00Z`),
      source: "SALARY", enteredByUserId: clinic.userId }) }))).rejects.toThrow(/expenses_source_has_its_reference/);
    const audited = await as((tx) => tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM audit_logs WHERE entity_type IN ('expenses', 'expense_voids', 'office_files')`);
    expect(audited[0]!.n).toBeGreaterThanOrEqual(6);
  });
});
