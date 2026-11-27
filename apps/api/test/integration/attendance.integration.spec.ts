// ATTENDANCE-DESIGN v2 §1, §5-7: staff registered without a login, the grid's computed letters and the admin's free edits as rows, the
// salary paid into the ledger and the month locked by it, the owner's void reopening it, and the owner's revocation of an admin's salaries.pay.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Client } from "pg";
import { readSheet } from "read-excel-file/node";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { staffRow } from "./attendance-fixtures.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const MONTH = "2026-10";

describe("the timesheet, the salary and the grant (ATTENDANCE-DESIGN v2)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let branchB = "";
  let storageRoot = "";
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  const membership: Record<string, string> = {};
  const as = <T>(work: (tx: TransactionClient) => Promise<T>) => withTenant(clinic.tenantId, actorFor(clinic.userId), work);
  const call = async (who: string, method: string, path: string, body?: unknown, branch?: string) => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${tokens[who]}`, ...(branch === undefined ? {} : { "x-branch-id": branch }),
      ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> & unknown[] };
  };
  async function member(key: string, role: MembershipRole, onlyBranch?: string): Promise<void> {
    const userId = await createTestUser();
    users.push(userId);
    membership[key] = randomUUID();
    await as(async (tx) => {
      await tx.membership.create({ data: injected({ id: membership[key]!, userId, role, status: "ACTIVE" }) });
      if (onlyBranch === undefined) return;
      await tx.membership.update({ where: { id: membership[key]! }, data: { branchScope: "SELECTED" } });
      await tx.membershipBranch.deleteMany({ where: { membershipId: membership[key]! } });
      await tx.membershipBranch.create({ data: injected({ id: randomUUID(), membershipId: membership[key]!, branchId: onlyBranch }) });
    });
    tokens[key] = await issueAccessToken({ sub: userId, membershipId: membership[key]!, tenantId: clinic.tenantId, role });
  }
  const nurse = (branchId = clinic.branchId) => as(async (tx) => { const row = staffRow(branchId); await tx.staffMember.create({ data: injected(row) }); return row.id; });
  const worked = (staffMemberId: string, day: string, from = "09:00", to = "17:00", branchId = clinic.branchId) => as((tx) => tx.attendanceSession.create({ data: injected({
    id: randomUUID(), staffMemberId, branchId, clinicDate: new Date(`${day}T00:00:00Z`), checkedInAt: new Date(`${day}T${from}:00Z`), checkedOutAt: new Date(`${day}T${to}:00Z`),
    inMode: "ADMIN", inActorUserId: clinic.userId, inIp: "x", inUserAgent: "x", outMode: "ADMIN", outActorUserId: clinic.userId, outIp: "x", outUserAgent: "x" }) }));
  const row = async (id: string, who = "admin", branchId = clinic.branchId) =>
    ((await call(who, "GET", `/attendance/timesheet?branchId=${branchId}&month=${MONTH}`)).body as unknown as { staffMemberId: string; cells: Record<string, unknown>[]; marks: { kind: string }[] }[])
      .find((r) => r.staffMemberId === id)!;
  const cell = async (id: string, day: string) => (await row(id)).cells.find((c) => c["date"] === `${MONTH}-${day}`)!;

  beforeAll(async () => {
    storageRoot = mkdtempSync(join(tmpdir(), "attendance-"));
    process.env["ATTACHMENTS_STORAGE_ROOT"] = storageRoot;
    clinic = await seedClinic();
    branchB = randomUUID();
    await as((tx) => tx.tenant.update({ where: { id: clinic.tenantId }, data: { timezone: "UTC" } }));
    await as((tx) => tx.branch.create({ data: injected({ id: branchB, name: "B", address: "Giza", phone: "+201000000002", receiptPrefix: "B", invoicePrefix: "B" }) }));
    await member("owner", "OWNER");
    await member("admin", "ADMIN");
    await member("adminB", "ADMIN", branchB);
    await member("desk", "RECEPTIONIST");
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    for (const userId of users) await deleteTestUser(userId);
    rmSync(storageRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  test("staff are registered with no login: the WhatsApp number in E.164 by the clinic's country, a shift that ends after it starts", async () => {
    const created = await call("admin", "POST", "/attendance/staff", { branchId: clinic.branchId, fullName: "Nurse Amal", whatsapp: "0100 123 4567", shiftStart: "09:00", shiftEnd: "17:00", restWeekday: 5 });
    expect(created.status).toBe(201);
    expect(await as((tx) => tx.staffMember.findUniqueOrThrow({ where: { id: String(created.body["id"]) }, select: { whatsappE164: true } }))).toEqual({ whatsappE164: "+201001234567" });
    expect(await call("admin", "POST", "/attendance/staff", { branchId: clinic.branchId, fullName: "X", whatsapp: "12", shiftStart: "09:00", shiftEnd: "17:00", restWeekday: 5 }))
      .toMatchObject({ status: 422, body: { code: "INVALID_FIELD", params: { field: "phone" } } });
    expect(await call("admin", "POST", "/attendance/staff", { branchId: clinic.branchId, fullName: "X", whatsapp: "01001234567", shiftStart: "17:00", shiftEnd: "09:00", restWeekday: 5 }))
      .toMatchObject({ status: 422, body: { params: { field: "shiftEnd" } } });
    expect((await call("desk", "GET", "/attendance/staff")).status).toBe(403);
  });

  test("ruled 2026-11-26: a staff record is independent of users; a membership is refused and the table holds no link to one", async () => {
    const shift = { branchId: clinic.branchId, shiftStart: "09:00", shiftEnd: "17:00", restWeekday: 5 };
    expect((await call("admin", "POST", "/attendance/staff", { ...shift, membershipId: membership["desk"] })).status).toBe(400);
    const columns = await as((tx) => tx.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns WHERE table_name = 'staff_members' AND table_schema = current_schema()`);
    expect(columns.length).toBeGreaterThan(5);
    expect(columns.map((row) => row.column_name)).not.toContain("membership_id");
    const created = await call("admin", "POST", "/attendance/staff", { ...shift, fullName: "موظفة لها حساب", whatsapp: "01001234588" });
    expect(created.status).toBe(201);
  });

  test("a branch's timesheet shows only that branch, and another branch's person reads as missing", async () => {
    const inB = await nurse(branchB);
    await worked(inB, `${MONTH}-05`, "09:00", "17:00", branchB);
    const sheet = (await call("adminB", "GET", `/attendance/timesheet?branchId=${branchB}&month=${MONTH}`)).body as unknown as { staffMemberId: string }[];
    expect(sheet.map((r) => r.staffMemberId)).toEqual([inB]);
    expect((await call("adminB", "GET", `/attendance/timesheet?branchId=${clinic.branchId}&month=${MONTH}`)).status).toBe(404);
    expect(((await call("adminB", "GET", "/attendance/branches")).body as unknown as { branchId: string }[]).map((r) => r.branchId)).toEqual([branchB]);
    expect(((await call("adminB", "GET", "/attendance/staff")).body as unknown as { id: string }[]).map((r) => r.id)).toEqual([inB]);
    expect((await call("adminB", "GET", `/attendance/salary/preview?staffMemberId=${await nurse()}&month=${MONTH}&salaryMinor=100000&multiplier=1`)).status).toBe(404);
  });

  test("letters are computed: P on time, L with its minutes from the shift start, overtime from the shift end, R and A", async () => {
    const id = await nurse();
    await worked(id, `${MONTH}-05`);
    await worked(id, `${MONTH}-06`, "09:25", "18:30");
    expect(await cell(id, "05")).toMatchObject({ letter: "P", lateMinutes: 0, overtimeMinutes: 0 });
    expect(await cell(id, "06")).toMatchObject({ letter: "L", lateMinutes: 25, overtimeMinutes: 90 });
    expect(await cell(id, "02")).toMatchObject({ letter: "R", branchOpen: false });
    expect(await cell(id, "07")).toMatchObject({ letter: "A" });
  });

  test("the admin sets any state, adds a day's times, marks a branch holiday from the header, and every change is a row", async () => {
    const id = await nurse();
    const mark = (body: Record<string, unknown>) => call("admin", "POST", "/attendance/marks", { branchId: clinic.branchId, ...body });
    expect((await mark({ staffMemberId: id, clinicDate: `${MONTH}-08`, kind: "STATE", state: "LEAVE" })).status).toBe(201);
    expect((await call("admin", "POST", "/attendance/sessions", { staffMemberId: id, clinicDate: `${MONTH}-12`, checkIn: "09:00", checkOut: "17:30" })).status).toBe(201);
    expect((await mark({ clinicDate: `${MONTH}-13`, kind: "HOLIDAY" })).status).toBe(201);
    const withdrawn = await mark({ staffMemberId: id, clinicDate: `${MONTH}-14`, kind: "STATE", state: "ABSENT" });
    expect((await mark({ staffMemberId: id, clinicDate: `${MONTH}-14`, kind: "WITHDRAW", withdrawsMarkId: withdrawn.body["id"] })).status).toBe(201);
    expect([(await cell(id, "08"))["letter"], (await cell(id, "12"))["letter"], (await cell(id, "12"))["overtimeMinutes"], (await cell(id, "13"))["letter"], (await cell(id, "14"))["letter"]])
      .toEqual(["V", "P", 30, "H", "A"]);
    expect((await row(id)).marks.map((m) => m.kind)).toEqual(["STATE", "HOLIDAY", "STATE", "WITHDRAW"]);
  });

  test("paying writes the payment and its salaries row in the ledger, and locks the month against every write in it", async () => {
    const id = await nurse();
    await worked(id, `${MONTH}-01`);
    const preview = await call("admin", "GET", `/attendance/salary/preview?staffMemberId=${id}&month=${MONTH}&salaryMinor=520000&multiplier=1`);
    expect(preview).toMatchObject({ status: 200, body: { locked: false, workingDays: expect.any(Number), dayWageMinor: expect.any(Number) } });
    const paid = await call("admin", "POST", "/attendance/salary/pay", { staffMemberId: id, month: MONTH, salaryMinor: 520000, multiplier: 1, paidMinor: 500000 });
    expect(paid.status).toBe(201);
    const expense = await as((tx) => tx.expense.findFirstOrThrow({ where: { salaryPaymentId: String(paid.body["paymentId"]) }, include: { category: true } }));
    expect(expense).toMatchObject({ source: "SALARY", amountMinor: 500000, branchId: clinic.branchId, category: expect.objectContaining({ builtinKey: "SALARIES" }) });
    expect(await call("admin", "POST", "/attendance/marks", { branchId: clinic.branchId, staffMemberId: id, clinicDate: `${MONTH}-09`, kind: "STATE", state: "LEAVE" }))
      .toMatchObject({ status: 409, body: { code: "MONTH_LOCKED" } });
    expect((await call("admin", "POST", "/attendance/sessions", { staffMemberId: id, clinicDate: `${MONTH}-10`, checkIn: "09:00", checkOut: "17:00" })).body).toMatchObject({ code: "MONTH_LOCKED" });
    expect(await call("admin", "POST", `/expenses/${expense.id}/void`, { reason: "wrong" }, clinic.branchId)).toMatchObject({ status: 409, body: { code: "EXPENSE_VOIDED_BY_ITS_MODULE" } });
  });

  test("only the owner reopens a paid month: the void voids its ledger row and lifts the lock, and the month is paid again", async () => {
    const id = await nurse();
    const paid = await call("admin", "POST", "/attendance/salary/pay", { staffMemberId: id, month: MONTH, salaryMinor: 300000, multiplier: 1, paidMinor: 300000 });
    const paymentId = String(paid.body["paymentId"]);
    expect(await call("admin", "POST", `/attendance/salary/${paymentId}/void`, { reason: "wrong month" })).toMatchObject({ status: 403, body: { code: "OWNER_ONLY" } });
    expect((await call("owner", "POST", `/attendance/salary/${paymentId}/void`, { reason: "wrong month" })).status).toBe(200);
    expect(await as((tx) => tx.expense.findFirstOrThrow({ where: { salaryPaymentId: paymentId }, select: { void: { select: { reason: true } } } }))).toEqual({ void: { reason: "wrong month" } });
    expect((await call("admin", "POST", "/attendance/marks", { branchId: clinic.branchId, staffMemberId: id, clinicDate: `${MONTH}-09`, kind: "STATE", state: "LEAVE" })).status).toBe(201);
    expect((await call("admin", "POST", "/attendance/salary/pay", { staffMemberId: id, month: MONTH, salaryMinor: 300000, multiplier: 1, paidMinor: 290000 })).status).toBe(201);
  });

  test("the month's export opens: the grid sheet has each day's letter and overtime, the salaries sheet the paid figures", async () => {
    const id = await nurse();
    await worked(id, `${MONTH}-05`, "09:00", "18:30");
    expect((await call("admin", "POST", "/attendance/salary/pay", { staffMemberId: id, month: MONTH, salaryMinor: 520000, multiplier: 1, paidMinor: 510000 })).status).toBe(201);
    const download = async (who: string, branchId = clinic.branchId) => {
      const response = await fetch(`${baseUrl}/attendance/timesheet/export?branchId=${branchId}&month=${MONTH}`, { headers: { authorization: `Bearer ${tokens[who]}` } });
      return { status: response.status, type: response.headers.get("content-type"), name: response.headers.get("content-disposition"), bytes: Buffer.from(await response.arrayBuffer()) };
    };
    const file = await download("admin");
    expect(file).toMatchObject({ status: 200, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", name: `attachment; filename="attendance_${MONTH}.xlsx"` });
    const grid = await readSheet(file.bytes, "الحضور");
    expect(grid[0]?.slice(0, 3)).toEqual(["الموظف", "01", "02"]);
    const mine = grid.find((r) => r[0] === "Nurse" && r[5] === "P +1.5");
    expect(mine).toBeDefined();
    expect([mine![2], mine![6]]).toEqual(["R", "A"]);
    const salaries = await readSheet(file.bytes, "الرواتب");
    expect(salaries[0]).toEqual(["الموظف", "الراتب (EGP)", "الإضافي", "الخصومات", "المحسوب", "المصروف", "الحالة"]);
    expect(salaries.some((r) => r[1] === 5200 && r[5] === 5100 && r[6] === "صُرف")).toBe(true);
    expect(salaries.some((r) => r[6] === "لم يُصرف")).toBe(true);
    expect((await download("adminB")).status).toBe(404);
  });

  test("without salaries.pay the export has the grid sheet and no salaries sheet", async () => {
    expect((await call("owner", "PUT", `/attendance/grants/salaries/${membership["admin"]}`, { revoked: true })).status).toBe(200);
    try {
      const response = await fetch(`${baseUrl}/attendance/timesheet/export?branchId=${clinic.branchId}&month=${MONTH}`, { headers: { authorization: `Bearer ${tokens["admin"]}` } });
      const bytes = Buffer.from(await response.arrayBuffer());
      expect((await readSheet(bytes, "الحضور")).length).toBeGreaterThan(1);
      await expect(readSheet(bytes, "الرواتب")).rejects.toThrow();
    } finally {
      await call("owner", "PUT", `/attendance/grants/salaries/${membership["admin"]}`, { revoked: false });
    }
  });

  test("a 5-day branch divides by its open days: October 2026 closed Friday and Saturday has 21", async () => {
    expect((await call("admin", "PUT", `/attendance/branches/${branchB}/point`, { latitude: null, longitude: null, radiusM: 200, weekDays: 5, closedWeekdays: [5, 6] })).status).toBe(200);
    expect((await call("admin", "PUT", `/attendance/branches/${branchB}/point`, { latitude: null, longitude: null, radiusM: 200, weekDays: 5, closedWeekdays: [5] }))
      .body).toMatchObject({ code: "INVALID_FIELD", params: { field: "closedWeekdays" } });
    const id = await nurse(branchB);
    expect((await call("admin", "GET", `/attendance/salary/preview?staffMemberId=${id}&month=${MONTH}&salaryMinor=420000&multiplier=1`)).body)
      .toMatchObject({ workingDays: 21, dayWageMinor: 20000, hourlyRateMinor: 2500 });
  });

  test("the owner revokes an admin's salaries.pay, which holds on the next request and hides the figures, and is restored the same way", async () => {
    const id = await nurse();
    expect(await call("admin", "PUT", `/attendance/grants/salaries/${membership["admin"]}`, { revoked: true })).toMatchObject({ status: 403, body: { code: "OWNER_ONLY" } });
    expect((await call("owner", "PUT", `/attendance/grants/salaries/${membership["admin"]}`, { revoked: true })).status).toBe(200);
    expect((await call("admin", "GET", `/attendance/salary/preview?staffMemberId=${id}&month=${MONTH}&salaryMinor=1000&multiplier=1`)).status).toBe(403);
    expect(((await call("admin", "GET", "/auth/me")).body as unknown as { permissions: Record<string, string> }).permissions["salaries.pay"]).toBe("none");
    expect((await call("owner", "PUT", `/attendance/grants/salaries/${membership["admin"]}`, { revoked: false })).status).toBe(200);
    expect((await call("admin", "GET", `/attendance/salary/preview?staffMemberId=${id}&month=${MONTH}&salaryMinor=1000&multiplier=1`)).status).toBe(200);
    await expect(as((tx) => tx.membershipCapabilityGrant.create({ data: injected({ membershipId: membership["desk"]!, capability: "salaries.pay", effect: "REVOKE", setByUserId: clinic.userId }) })))
      .rejects.toThrow(/membership_capability_grants_role/);
    const owner = new Client({ connectionString: process.env["TEST_DATABASE_URL"] });
    await owner.connect();
    try {
      await owner.query("BEGIN");
      await owner.query("ALTER TABLE membership_capability_grants DISABLE TRIGGER membership_capability_grants_role");
      await owner.query("SELECT set_config('app.current_tenant_id', $1, true), set_config('app.current_actor_id', $2, true)", [clinic.tenantId, clinic.userId]);
      await expect(owner.query("INSERT INTO membership_capability_grants (tenant_id, membership_id, capability, effect, set_by_user_id) VALUES ($1, $2, 'attendance.manage', 'REVOKE', $3)",
        [clinic.tenantId, membership["admin"], clinic.userId])).rejects.toThrow(/membership_capability_grants_whitelisted/);
    } finally {
      await owner.query("ROLLBACK");
      await owner.end();
    }
  });
});
