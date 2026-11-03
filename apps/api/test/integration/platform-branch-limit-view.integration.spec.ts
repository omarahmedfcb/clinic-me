// Step 9: the console's read of one clinic's limit — its grace, the clinic admin's choice and the limit's history — is the
// operator's only, names who changed the limit, lands in the clinic's own trail, and answers 404 for a clinic that is not there.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { issuePlatformToken } from "../../src/modules/platform/platform-token.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, makeOperator, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("the console's view of a clinic's branch limit (step 9)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let operatorId = "";
  let operatorToken = "";
  let adminToken = "";
  let adminId = "";
  const branchIds: string[] = [];

  const call = async (token: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    clinic = await seedClinic();
    for (const name of ["B", "C"]) {
      const id = randomUUID();
      await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
        tx.branch.create({ data: injected({ id, name, address: "Giza", phone: "+201000000001", receiptPrefix: name, invoicePrefix: name }) }));
      branchIds.push(id);
    }
    adminId = await createTestUser();
    const membershipId = randomUUID();
    await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.membership.create({ data: injected({ id: membershipId, userId: adminId, role: "ADMIN", status: "ACTIVE" }) }));
    adminToken = await issueAccessToken({ sub: adminId, membershipId, tenantId: clinic.tenantId, role: "ADMIN" });
    operatorId = await createTestUser();
    await makeOperator(operatorId);
    operatorToken = await issuePlatformToken(operatorId, "full");
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    for (const id of [adminId, operatorId]) await deleteTestUser(id);
  });

  test("after a lowering and the admin's choice, the operator sees the grace, the chosen branches and the history, newest first", async () => {
    const path = `/platform/clinics/${clinic.tenantId}/branch-limit`;
    expect((await call(operatorToken, "POST", path, { maxBranches: 3, reason: "add-on bought" })).status).toBe(200);
    expect((await call(operatorToken, "POST", path, { maxBranches: 1, reason: "add-on cancelled" })).status).toBe(200);
    expect((await call(adminToken, "PUT", "/branch-limit/choice", { branchIds })).status).toBe(200);

    const view = await call(operatorToken, "GET", path);
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({ maxBranches: 1, activeBranches: 3, grace: { status: "OPEN", currentLimit: 1 } });
    const branches = view.body["branches"] as { id: string; name: string; isDefault: boolean; chosen: boolean }[];
    expect(branches.filter((b) => b.chosen).map((b) => b.id).sort()).toEqual([...branchIds].sort());
    expect(branches.find((b) => b.isDefault)).toMatchObject({ chosen: false });
    const history = view.body["history"] as { previousLimit: number; newLimit: number; reason: string; changedByName: string }[];
    expect(history.slice(0, 2)).toMatchObject([
      { previousLimit: 3, newLimit: 1, reason: "add-on cancelled" },
      { newLimit: 3, reason: "add-on bought" },
    ]);
    expect(typeof history[0]!.changedByName).toBe("string");
  });

  test("the read lands in the clinic's own trail", async () => {
    await call(operatorToken, "GET", `/platform/clinics/${clinic.tenantId}/branch-limit`);
    const rows = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.auditLog.findMany({ where: { action: "READ_SENSITIVE", entityType: "branch_limit_changes" } }));
    expect(rows.length).toBeGreaterThan(0);
  });

  test("both definer functions refuse anyone who is not an active operator", async () => {
    for (const fn of ["platform_clinic_branches", "platform_branch_limit_changes"]) {
      await expect(withTenant(clinic.tenantId, actorFor(adminId), (tx) => tx.$queryRawUnsafe(`SELECT * FROM ${fn}($1::uuid)`, clinic.tenantId)))
        .rejects.toThrow(/not an active platform admin/);
    }
  });

  test("a clinic session cannot reach it, and a clinic that does not exist is 404", async () => {
    expect((await call(adminToken, "GET", `/platform/clinics/${clinic.tenantId}/branch-limit`)).status).toBe(401);
    expect((await call(operatorToken, "GET", `/platform/clinics/${randomUUID()}/branch-limit`)).status).toBe(404);
  });
});
