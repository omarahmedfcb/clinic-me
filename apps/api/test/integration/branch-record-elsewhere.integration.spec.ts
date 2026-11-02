// BRANCHES-DESIGN §5 (ruled 2026-10-29): a record not in the selected branch but in one the caller may select answers 404
// RECORD_IN_OTHER_BRANCH with that branch, so the screen can offer the switch; to anyone who may not select it, the plain 404.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("a record in another branch (§5)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  const users: string[] = [];
  const tokens = { all: "", onlyA: "" };
  let branchB = "";
  const inB = { appointment: "", charge: "" };

  const as = <T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> => withTenant(clinic.tenantId, actorFor(clinic.userId), work);
  const get = async (token: string, path: string, branch: string) => {
    const response = await fetch(`${baseUrl}${path}`, { headers: { authorization: `Bearer ${token}`, "x-branch-id": branch } });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  async function member(role: MembershipRole, onlyBranch?: string): Promise<string> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as(async (tx) => {
      await tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) });
      if (onlyBranch === undefined) {
        await tx.membership.update({ where: { id: membershipId }, data: { branchScope: "ALL" } });
        return;
      }
      await tx.membership.update({ where: { id: membershipId }, data: { branchScope: "SELECTED" } });
      await tx.membershipBranch.deleteMany({ where: { membershipId } });
      await tx.membershipBranch.create({ data: injected({ id: randomUUID(), membershipId, branchId: onlyBranch }) });
    });
    return issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role });
  }

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    clinic = await seedClinic();
    branchB = randomUUID();
    await as(async (tx) => {
      await tx.branch.create({ data: injected({ id: branchB, name: "B", address: "Giza", phone: "+201000000001", receiptPrefix: "B", invoicePrefix: "B" }) });
      inB.appointment = randomUUID();
      const start = new Date(Date.now() - 3 * 3_600_000);
      await tx.appointment.create({ data: injected({ id: inB.appointment, branchId: branchB, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
        scheduledStart: start, scheduledEnd: new Date(start.getTime() + 60_000), status: "COMPLETED", source: "RECEPTION", createdBy: clinic.userId, updatedBy: clinic.userId }) });
      const visitId = randomUUID();
      await tx.visit.create({ data: injected({ id: visitId, patientId: clinic.patientId, doctorId: clinic.doctorId, appointmentId: inB.appointment, status: "DRAFT", createdBy: clinic.userId }) });
      inB.charge = randomUUID();
      await tx.visitCharge.create({ data: injected({ id: inB.charge, visitId, patientId: clinic.patientId, subtotalMinor: 1_000 }) });
    });
    tokens.all = await member("RECEPTIONIST");
    tokens.onlyA = await member("RECEPTIONIST", clinic.branchId);
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    for (const userId of users) await deleteTestUser(userId);
  });

  test("to a caller who may select that branch, the 404 names it, for the appointment and for the charge", async () => {
    expect(await get(tokens.all, `/appointments/${inB.appointment}/detail`, clinic.branchId))
      .toEqual({ status: 404, body: { code: "RECORD_IN_OTHER_BRANCH", params: { resource: "appointment", branchId: branchB } } });
    expect(await get(tokens.all, `/charges/${inB.charge}`, clinic.branchId))
      .toEqual({ status: 404, body: { code: "RECORD_IN_OTHER_BRANCH", params: { resource: "visit", branchId: branchB } } });
  });

  test("to a caller who may not select that branch, the plain 404, naming no branch", async () => {
    expect(await get(tokens.onlyA, `/appointments/${inB.appointment}/detail`, clinic.branchId))
      .toEqual({ status: 404, body: { code: "NOT_FOUND", params: { resource: "appointment" } } });
    expect(await get(tokens.onlyA, `/charges/${inB.charge}`, clinic.branchId))
      .toEqual({ status: 404, body: { code: "NOT_FOUND", params: { resource: "visit" } } });
  });

  test("a wrong id is the plain 404 to everyone", async () => {
    expect(await get(tokens.all, `/appointments/${randomUUID()}/detail`, clinic.branchId))
      .toEqual({ status: 404, body: { code: "NOT_FOUND", params: { resource: "appointment" } } });
  });
});
