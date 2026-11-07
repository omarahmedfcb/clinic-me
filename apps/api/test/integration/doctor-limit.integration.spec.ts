// G1a: the allowed doctor count is enforced like max_branches — refused in the service with DOCTOR_LIMIT_REACHED and by the
// trigger when the service is bypassed — and the clinic's file carries the package, the add-on, the caps and the city.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Client } from "pg";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { issuePlatformToken } from "../../src/modules/platform/platform-token.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, makeOperator, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("the allowed doctor count (G1a)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let operatorId = "";
  const users: string[] = [];
  const tokens = { admin: "", operator: "" };

  const as = <T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> => withTenant(clinic.tenantId, actorFor(clinic.userId), work);
  const call = async (who: keyof typeof tokens, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[who]}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };
  const setLimit = (tenantId: string, body: unknown) => call("operator", "POST", `/platform/clinics/${tenantId}/doctor-limit`, body);
  const active = () => as((tx) => tx.doctor.count({ where: { isActive: true } }));
  async function member(role: MembershipRole): Promise<{ token: string; membershipId: string }> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as((tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }));
    return { token: await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role }), membershipId };
  }
  const newDoctor = (membershipId: string) => call("admin", "POST", "/doctors", { membershipId, specialty: "GP", licenseNumber: `L-${membershipId.slice(0, 6)}`, title: "Dr." });

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    clinic = await seedClinic();
    await as(async (tx) => tx.tenant.update({ where: { id: clinic.tenantId }, data: { maxDoctors: await tx.doctor.count({ where: { isActive: true } }) } }));
    tokens.admin = (await member("ADMIN")).token;
    operatorId = await createTestUser();
    await makeOperator(operatorId);
    tokens.operator = await issuePlatformToken(operatorId, "full");
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    for (const id of [...users, operatorId]) await deleteTestUser(id);
  });

  test("at its limit a clinic cannot gain an active doctor: refused by name in the service, and by the trigger when bypassed", async () => {
    const { membershipId } = await member("DOCTOR");
    const limit = await active();
    expect(await newDoctor(membershipId)).toMatchObject({ status: 422, body: { code: "DOCTOR_LIMIT_REACHED", params: { limit } } });
    const bypass = as((tx) => tx.doctor.create({ data: injected({ membershipId, specialty: "GP", licenseNumber: "L-raw", title: "Dr." }) }));
    await expect(bypass).rejects.toThrow(/doctor limit reached/);
  });

  test("an admin-doctor counts like any doctor (ruled 2026-11-03)", async () => {
    const { membershipId } = await member("ADMIN");
    expect((await newDoctor(membershipId)).body).toMatchObject({ code: "DOCTOR_LIMIT_REACHED" });
  });

  test("the operator raises it: the clinic's row, a history row with who and why, the package, and room for one more", async () => {
    const before = await active();
    const raised = await setLimit(clinic.tenantId, { maxDoctors: before + 3, reason: "package 2 signed" });
    expect(raised).toMatchObject({ status: 200, body: { maxDoctors: before + 3, previousLimit: before, package: before + 3 <= 3 ? 1 : 2 } });
    const history = await as((tx) => tx.doctorLimitChange.findMany({ select: { previousLimit: true, newLimit: true, reason: true, changedBy: true } }));
    expect(history).toEqual([{ previousLimit: before, newLimit: before + 3, reason: "package 2 signed", changedBy: operatorId }]);
    const view = await call("operator", "GET", `/platform/clinics/${clinic.tenantId}/doctor-limit`);
    expect(view.body).toMatchObject({ maxDoctors: before + 3, activeDoctors: before, history: [{ newLimit: before + 3, reason: "package 2 signed" }] });
    const { membershipId } = await member("DOCTOR");
    expect((await newDoctor(membershipId)).status).toBe(201);
  });

  test("a deactivated doctor comes back only while there is room", async () => {
    await as((tx) => tx.tenant.update({ where: { id: clinic.tenantId }, data: { maxDoctors: 100 } }));
    const { membershipId } = await member("DOCTOR");
    const id = String((await newDoctor(membershipId)).body["id"]);
    expect((await call("admin", "PATCH", `/doctors/${id}`, { isActive: false })).status).toBe(200);
    await as(async (tx) => tx.tenant.update({ where: { id: clinic.tenantId }, data: { maxDoctors: await tx.doctor.count({ where: { isActive: true } }) } }));
    expect((await call("admin", "PATCH", `/doctors/${id}`, { isActive: true })).body).toMatchObject({ code: "DOCTOR_LIMIT_REACHED" });
    expect((await call("admin", "PATCH", `/doctors/${id}`, { title: "Prof." })).status).toBe(200);
  });

  test("refusals: the same limit, no reason, below one, an unknown clinic", async () => {
    const current = (await as((tx) => tx.tenant.findUniqueOrThrow({ where: { id: clinic.tenantId }, select: { maxDoctors: true } }))).maxDoctors;
    expect((await setLimit(clinic.tenantId, { maxDoctors: current, reason: "again" })).status).toBe(422);
    expect((await setLimit(clinic.tenantId, { maxDoctors: current + 1, reason: "  " })).status).toBe(422);
    expect((await setLimit(clinic.tenantId, { maxDoctors: 0, reason: "none" })).status).toBe(400);
    expect((await setLimit(randomUUID(), { maxDoctors: 2, reason: "x" })).status).toBe(404);
  });

  test("lowering it below the active count deactivates nothing (ruled 2026-11-04), and the history cannot be rewritten", async () => {
    const before = await active();
    expect((await setLimit(clinic.tenantId, { maxDoctors: 1, reason: "back to package 1" })).status).toBe(200);
    expect(await active()).toBe(before);
    const owner = new Client({ connectionString: process.env["TEST_OBSERVER_URL"] ?? process.env["DATABASE_URL"] ?? "" });
    await owner.connect();
    try {
      const tried = await owner.query("UPDATE doctor_limit_changes SET reason = 'rewritten' WHERE tenant_id = $1", [clinic.tenantId]).then(() => "no error", (e: Error) => e.message);
      expect(tried).toContain("append-only");
    } finally {
      await owner.end();
    }
  });

  test("the file: package and add-on are read, never written; caps and city save; the discount and range are refused", async () => {
    const file = (body: unknown) => call("operator", "POST", `/platform/clinics/${clinic.tenantId}/file`, body);
    expect((await file({ city: " Alexandria ", storageCapMb: 20_000, aiScribeHoursCap: 40 })).status).toBe(200);
    for (const removed of [{ discountPercent: 10 }, { renewalOn: "2099-01-31" }, { subscriptionStartsOn: "2099-01-01" }, { package: 3 }]) {
      expect((await file(removed)).status).toBe(400);
    }
    await as((tx) => tx.tenant.update({ where: { id: clinic.tenantId }, data: { maxDoctors: 9, maxBranches: 2 } }));
    const read = await call("operator", "GET", `/platform/clinics/${clinic.tenantId}/file`);
    expect(read.body).toMatchObject({ city: "Alexandria", storageCapMb: 20_000, aiScribeHoursCap: 40, maxDoctors: 9, package: 3, multiBranchAddon: true });
    expect(read.body).not.toHaveProperty("discountPercent");
  });
});
