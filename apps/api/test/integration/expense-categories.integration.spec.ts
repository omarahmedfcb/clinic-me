// EXPENSES-DESIGN §7.7 (2026-11-22): six built-ins in every clinic, never switched off or deleted; the clinic's own added by name,
// one name per clinic, switched off rather than deleted; an expense only into an active category; another clinic's are missing.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Client } from "pg";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const BUILT_INS = [["SALARIES", "رواتب"], ["RENT", "إيجار"], ["MAINTENANCE", "صيانة"], ["CONSUMABLES", "مستلزمات"], ["CLINIC_ASSETS", "أصول العيادة"], ["OTHER", "أخرى"]];

describe("the clinic's expense categories", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  let storageRoot = "";
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  type Row = { id: string; key: string | null; nameAr: string; isActive: boolean };

  const call = async (who: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[who]}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: (text === "" ? null : JSON.parse(text)) as Record<string, unknown> & Row[] };
  };
  async function member(fixture: ClinicFixture, key: string, role: MembershipRole): Promise<void> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await withTenant(fixture.tenantId, actorFor(fixture.userId), (tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }));
    tokens[key] = await issueAccessToken({ sub: userId, membershipId, tenantId: fixture.tenantId, role });
  }
  const list = async (who = "admin") => (await call(who, "GET", "/expense-categories")).body as unknown as Row[];
  const pnl = async () => ((await call("admin", "GET", "/reports/profit-and-loss?from=2026-10-01&to=2026-10-31")).body as unknown as { categories: { nameAr: string; amountMinor: number }[] }).categories;

  beforeAll(async () => {
    storageRoot = mkdtempSync(join(tmpdir(), "expense-categories-"));
    process.env["ATTACHMENTS_STORAGE_ROOT"] = storageRoot;
    clinic = await seedClinic();
    other = await seedClinic();
    await member(clinic, "admin", "ADMIN");
    await member(clinic, "desk", "RECEPTIONIST");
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
    rmSync(storageRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  test("every clinic holds the six built-ins in their order, with their Arabic names, a clinic created after the migration too", async () => {
    for (const who of ["admin", "otherAdmin"]) {
      expect((await list(who)).map((row) => [row.key, row.nameAr, row.isActive])).toEqual(BUILT_INS.map(([key, name]) => [key, name, true]));
    }
    expect((await call("desk", "GET", "/expense-categories")).status).toBe(403);
  });

  test("the admin adds the clinic's own; the same name twice is refused; reception may not add one", async () => {
    const added = await call("admin", "POST", "/expense-categories", { nameAr: "  كهرباء ومياه " });
    expect(added).toMatchObject({ status: 201, body: { key: null, nameAr: "كهرباء ومياه", isActive: true } });
    expect(await call("admin", "POST", "/expense-categories", { nameAr: "كهرباء ومياه" })).toMatchObject({ status: 409, body: { code: "CATEGORY_NAME_TAKEN" } });
    expect(await call("admin", "POST", "/expense-categories", { nameAr: "إيجار" })).toMatchObject({ status: 409, body: { code: "CATEGORY_NAME_TAKEN" } });
    expect((await call("admin", "POST", "/expense-categories", { nameAr: "   " })).status).toBe(400);
    expect((await call("desk", "POST", "/expense-categories", { nameAr: "قرطاسية" })).status).toBe(403);
    expect((await list()).at(-1)).toMatchObject({ nameAr: "كهرباء ومياه" });
    expect((await list("otherAdmin")).some((row) => row.nameAr === "كهرباء ومياه")).toBe(false);
  });

  test("an expense goes only into an active category; a switched-off one stays in the report while it holds spending", async () => {
    const id = (await list()).find((row) => row.nameAr === "كهرباء ومياه")!.id;
    expect((await call("admin", "POST", "/expenses", { categoryId: id, amountMinor: 1_200, expenseDate: "2026-10-04" })).status).toBe(201);
    expect(await call("admin", "POST", `/expense-categories/${id}/active`, { isActive: false })).toMatchObject({ status: 200, body: { isActive: false } });
    expect(await call("admin", "POST", "/expenses", { categoryId: id, amountMinor: 1, expenseDate: "2026-10-05" })).toMatchObject({ status: 422, body: { code: "CATEGORY_INACTIVE" } });
    expect((await pnl()).find((row) => row.nameAr === "كهرباء ومياه")).toMatchObject({ amountMinor: 1_200 });
    const idle = ((await call("admin", "POST", "/expense-categories", { nameAr: "قرطاسية" })).body as unknown as Row).id;
    await call("admin", "POST", `/expense-categories/${idle}/active`, { isActive: false });
    expect((await pnl()).some((row) => row.nameAr === "قرطاسية")).toBe(false);
    expect(await call("admin", "POST", `/expense-categories/${id}/active`, { isActive: true })).toMatchObject({ status: 200, body: { isActive: true } });
  });

  test("a built-in is never switched off, by the API or the database, and no category is ever deleted", async () => {
    const rent = (await list()).find((row) => row.key === "RENT")!.id;
    expect(await call("admin", "POST", `/expense-categories/${rent}/active`, { isActive: false })).toMatchObject({ status: 409, body: { code: "CATEGORY_BUILT_IN" } });
    const appClient = new Client({ connectionString: process.env["TEST_APP_DATABASE_URL"] });
    await appClient.connect();
    try {
      await appClient.query("BEGIN");
      await appClient.query("SELECT set_config('app.current_tenant_id', $1, true), set_config('app.current_actor_id', $2, true)", [clinic.tenantId, clinic.userId]);
      await expect(appClient.query("UPDATE expense_categories SET is_active = false WHERE id = $1", [rent])).rejects.toThrow(/expense_categories_builtin_stays_active/);
      await appClient.query("ROLLBACK");
      await appClient.query("BEGIN");
      await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [clinic.tenantId]);
      await expect(appClient.query("DELETE FROM expense_categories WHERE id = $1", [rent])).rejects.toThrow(/permission denied/);
      await appClient.query("ROLLBACK");
      await appClient.query("BEGIN");
      await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [clinic.tenantId]);
      await expect(appClient.query("UPDATE expense_categories SET name_ar = 'x' WHERE id = $1", [rent])).rejects.toThrow(/permission denied/);
      await appClient.query("ROLLBACK");
    } finally {
      await appClient.end();
    }
  });

  test("another clinic's category reads as missing, for a switch and for an expense", async () => {
    const mine = (await list()).find((row) => row.key === null)!.id;
    expect(await call("otherAdmin", "POST", `/expense-categories/${mine}/active`, { isActive: false })).toMatchObject({ status: 404, body: { params: { resource: "expenseCategory" } } });
    expect(await call("otherAdmin", "POST", "/expenses", { categoryId: mine, amountMinor: 1, expenseDate: "2026-10-05" })).toMatchObject({ status: 404, body: { params: { resource: "expenseCategory" } } });
  });
});
