// Q9 (ruled 2026-11-01): a clinic that has ever had a second branch keeps the multi-branch screens; a suspended branch stays
// selectable for reading only, its records reachable, and no write goes through under that selection, into any branch.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("a suspended branch is selectable for reading only (Q9)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let onlyOne: ClinicFixture;
  const users: string[] = [];
  const tokens = { admin: "", single: "", reception: "" };
  let suspended = "";
  const charges = { inActive: "", inSuspended: "" };

  const as = <T>(c: ClinicFixture, work: (tx: TransactionClient) => Promise<T>): Promise<T> => withTenant(c.tenantId, actorFor(c.userId), work);
  const call = (token: string, path: string, branch?: string, init: RequestInit = {}) =>
    fetch(`${baseUrl}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(branch === undefined ? {} : { "x-branch-id": branch }) } });
  const me = async (token: string, branch?: string) => (await (await call(token, "/auth/me", branch)).json()) as {
    isMultiBranch: boolean; branchReadOnly: boolean; branches: { id: string; status: string }[]; permissions: Record<string, string>;
  };
  async function admin(c: ClinicFixture, role: "ADMIN" | "RECEPTIONIST" = "ADMIN"): Promise<string> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as(c, (tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }));
    return issueAccessToken({ sub: userId, membershipId, tenantId: c.tenantId, role });
  }
  let slot = 0;
  async function charge(branchId: string): Promise<string> {
    return as(clinic, async (tx) => {
      const appointmentId = randomUUID();
      const start = new Date(Date.now() - 3 * 3_600_000 - slot++ * 10 * 60_000);
      await tx.appointment.create({ data: injected({ id: appointmentId, branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
        scheduledStart: start, scheduledEnd: new Date(start.getTime() + 60_000), status: "COMPLETED", source: "RECEPTION", createdBy: clinic.userId, updatedBy: clinic.userId }) });
      const visitId = randomUUID();
      await tx.visit.create({ data: injected({ id: visitId, patientId: clinic.patientId, doctorId: clinic.doctorId, appointmentId, status: "DRAFT", createdBy: clinic.userId }) });
      const chargeId = randomUUID();
      await tx.visitCharge.create({ data: injected({ id: chargeId, visitId, patientId: clinic.patientId, subtotalMinor: 1_000 }) });
      await tx.visitChargeLine.create({ data: injected({ id: randomUUID(), chargeId, nameSnapshot: "consultation", unitPriceMinor: 1_000, source: "AD_HOC" }) });
      return chargeId;
    });
  }
  const pay = (branch: string | undefined) =>
    call(tokens.reception, "/payments", branch, { method: "POST", body: JSON.stringify({ chargeId: charges.inActive, patientId: clinic.patientId, amountMinor: 100, method: "CASH" }) });
  const paidOnActive = () => as(clinic, (tx) => tx.payment.count({ where: { chargeId: charges.inActive } }));

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    clinic = await seedClinic();
    onlyOne = await seedClinic();
    suspended = randomUUID();
    await as(clinic, (tx) => tx.branch.create({ data: injected({ id: suspended, name: "Heliopolis", address: "Cairo", phone: "+201000000002", receiptPrefix: "H", invoicePrefix: "H" }) }));
    charges.inActive = await charge(clinic.branchId);
    charges.inSuspended = await charge(suspended);
    await as(clinic, (tx) => tx.branch.update({ where: { id: suspended }, data: { status: "SUSPENDED", suspendedAt: new Date(), suspensionReason: "limit lowered" } }));
    tokens.admin = await admin(clinic);
    tokens.single = await admin(onlyOne);
    tokens.reception = await admin(clinic, "RECEPTIONIST");
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await teardownClinic(onlyOne);
    for (const userId of users) await deleteTestUser(userId);
  });

  test("a clinic that has ever had a second branch keeps the multi-branch screens, the suspended one listed and marked", async () => {
    const seen = await me(tokens.admin);
    expect(seen.isMultiBranch).toBe(true);
    expect(seen.branches.map((b) => [b.id, b.status])).toEqual([[clinic.branchId, "ACTIVE"], [suspended, "SUSPENDED"]]);
    expect((await me(tokens.single)).isMultiBranch).toBe(false);
  });

  test("selecting the suspended branch reads its records, and reports no branch write as offered", async () => {
    const seen = await me(tokens.admin, suspended);
    expect(seen.branchReadOnly).toBe(true);
    expect([seen.permissions["payments.record"], seen.permissions["appointments.write"], seen.permissions["payments.read"]]).toEqual(["none", "none", "full"]);
    expect((await call(tokens.admin, `/charges/${charges.inSuspended}`, suspended)).status).toBe(200);
    expect((await me(tokens.admin, clinic.branchId)).branchReadOnly).toBe(false);
  });

  test("under the suspended selection no write goes through, even into an active branch; under the active one it does", async () => {
    const before = await paidOnActive();
    expect((await pay(suspended)).ok).toBe(false);
    expect(await paidOnActive()).toBe(before);
    expect((await pay(clinic.branchId)).ok).toBe(true);
    expect(await paidOnActive()).toBe(before + 1);
  });
});
