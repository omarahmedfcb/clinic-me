// Branches step 7 (BRANCHES-DESIGN.md §3, §5; Q3 ruled 2026-11-01): a receipt prints `{prefix}-{number}` in a branch with a
// prefix and the bare number in the default branch; the letterhead's branch block is the selected branch's, and null in one.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../../src/app.module.ts";
import { todayInClinic } from "../../src/common/clinic-time.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("what a multi-branch clinic prints (branches step 7)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let multi: ClinicFixture;
  let single: ClinicFixture;
  const users: string[] = [];
  const tokens = { multi: "", single: "" };
  let zamalek = "";

  const as = <T>(clinic: ClinicFixture, work: (tx: TransactionClient) => Promise<T>): Promise<T> => withTenant(clinic.tenantId, actorFor(clinic.userId), work);
  const get = async <T>(token: string, path: string, branch?: string): Promise<T> => {
    const response = await fetch(`${baseUrl}${path}`, { headers: { authorization: `Bearer ${token}`, ...(branch === undefined ? {} : { "x-branch-id": branch }) } });
    expect({ path, status: response.status }).toEqual({ path, status: 200 });
    return (await response.json()) as T;
  };
  async function admin(clinic: ClinicFixture): Promise<string> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as(clinic, (tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role: "ADMIN", status: "ACTIVE" }) }));
    return issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role: "ADMIN" });
  }
  async function paidToday(clinic: ClinicFixture, branchId: string): Promise<void> {
    const zone = (await as(clinic, (tx) => tx.tenant.findUniqueOrThrow({ where: { id: clinic.tenantId }, select: { timezone: true } }))).timezone;
    const day = todayInClinic(zone);
    await as(clinic, (tx) => tx.payment.create({ data: injected({ id: randomUUID(), branchId, patientId: clinic.patientId, amountMinor: 100, method: "CASH", status: "PAID",
      receiptDate: new Date(`${day}T00:00:00Z`), paidAt: new Date() }) }));
  }

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    multi = await seedClinic();
    single = await seedClinic();
    zamalek = randomUUID();
    await as(multi, (tx) => tx.branch.create({ data: injected({ id: zamalek, name: "Zamalek", address: "5 26th of July St", addressEn: "5 26th of July St, Zamalek",
      phone: "+20233333333", secondaryPhone: "+20244444444", printedWorkingHours: "Sun–Thu 12–9", receiptPrefix: "Z", invoicePrefix: "Z" }) }));
    await paidToday(multi, multi.branchId);
    await paidToday(multi, zamalek);
    await paidToday(single, single.branchId);
    tokens.multi = await admin(multi);
    tokens.single = await admin(single);
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(multi);
    await teardownClinic(single);
    for (const userId of users) await deleteTestUser(userId);
  });

  type Overview = { receipts: { receiptNumber: number; receiptNumberPrinted: string }[] };

  test("a receipt prints its branch's prefix, and the default branch's prints the bare number", async () => {
    const inZamalek = (await get<Overview>(tokens.multi, "/payments/overview", zamalek)).receipts;
    expect(inZamalek.map((r) => r.receiptNumberPrinted)).toEqual(inZamalek.map((r) => `Z-${r.receiptNumber}`));
    expect(inZamalek.length).toBe(1);
    const inDefault = (await get<Overview>(tokens.multi, "/payments/overview", multi.branchId)).receipts;
    expect(inDefault.map((r) => r.receiptNumberPrinted)).toEqual(inDefault.map((r) => String(r.receiptNumber)));
    expect(inDefault.length).toBeGreaterThan(0);
  });

  test("a single-branch clinic's receipts print exactly the number they always did", async () => {
    const receipts = (await get<Overview>(tokens.single, "/payments/overview")).receipts;
    expect(receipts.length).toBeGreaterThan(0);
    expect(receipts.map((r) => r.receiptNumberPrinted)).toEqual(receipts.map((r) => String(r.receiptNumber)));
  });

  test("the letterhead's branch block is the selected branch's in a multi-branch clinic, and null in a single-branch one", async () => {
    const identity = await get<{ printBranch: Record<string, unknown> | null }>(tokens.multi, "/clinic-identity", zamalek);
    expect(identity.printBranch).toEqual({ name: "Zamalek", nameEn: null, address: "5 26th of July St", addressEn: "5 26th of July St, Zamalek",
      phone: "+20233333333", secondaryPhone: "+20244444444", printedWorkingHours: "Sun–Thu 12–9" });
    expect((await get<{ printBranch: unknown }>(tokens.single, "/clinic-identity")).printBranch).toBeNull();
  });
});
