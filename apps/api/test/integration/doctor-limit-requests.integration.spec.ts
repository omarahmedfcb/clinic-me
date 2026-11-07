// G1a: a clinic asks to raise its doctor limit, one pending at a time; the operator's queue reads across clinics; an
// approval raises the limit through changeDoctorLimit and names that change, a rejection says why. branch-requests' shape.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { issuePlatformToken } from "../../src/modules/platform/platform-token.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, makeOperator, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("the request to raise the doctor limit (G1a)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let operatorId = "";
  const users: string[] = [];
  const tokens = { admin: "", reception: "", operator: "" };

  const as = <T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> => withTenant(clinic.tenantId, actorFor(clinic.userId), work);
  const call = async (who: keyof typeof tokens, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[who]}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };
  const ask = (requestedLimit: number) => call("admin", "POST", "/doctor-limit-requests", { requestedLimit, note: "a second doctor starts in March" });
  const decide = (id: string, body: unknown) => call("operator", "POST", `/platform/doctor-limit-requests/${id}/decision`, body);
  const limit = async () => (await as((tx) => tx.tenant.findUniqueOrThrow({ where: { id: clinic.tenantId }, select: { maxDoctors: true } }))).maxDoctors;
  async function member(role: MembershipRole): Promise<string> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as((tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }));
    return issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role });
  }

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    clinic = await seedClinic();
    await as((tx) => tx.tenant.update({ where: { id: clinic.tenantId }, data: { maxDoctors: 1 } }));
    tokens.admin = await member("ADMIN");
    tokens.reception = await member("RECEPTIONIST");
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

  test("the clinic asks; one pending at a time; not at or below its limit; not from reception; withdrawn once", async () => {
    const asked = await ask(3);
    expect(asked).toMatchObject({ status: 201, body: { requestedLimit: 3, status: "PENDING", note: "a second doctor starts in March" } });
    expect((await ask(4)).body).toMatchObject({ code: "ALREADY_IN_THAT_STATE", params: { status: "PENDING" } });
    expect((await call("reception", "POST", "/doctor-limit-requests", { requestedLimit: 3 })).status).toBe(403);
    const id = String(asked.body["id"]);
    expect((await call("admin", "POST", `/doctor-limit-requests/${id}/withdraw`)).body).toMatchObject({ status: "WITHDRAWN" });
    expect((await call("admin", "POST", `/doctor-limit-requests/${id}/withdraw`)).body).toMatchObject({ code: "ALREADY_DECIDED" });
    expect((await ask(1)).body).toMatchObject({ code: "INVALID_FIELD", params: { field: "requestedLimit" } });
    expect((await call("admin", "POST", `/doctor-limit-requests/${randomUUID()}/withdraw`)).status).toBe(404);
  });

  test("the operator sees it in the queue with the clinic's numbers, and a rejection needs a reason the clinic then reads", async () => {
    const id = String((await ask(4)).body["id"]);
    const queue = (await call("operator", "GET", "/platform/doctor-limit-requests")).body["requests"] as Record<string, unknown>[];
    expect(queue.find((row) => row["id"] === id)).toMatchObject({ tenantId: clinic.tenantId, status: "PENDING", requestedLimit: 4, currentLimit: 1 });
    expect((await decide(id, { approve: false })).body).toMatchObject({ code: "REASON_REQUIRED" });
    expect((await decide(id, { approve: false, reason: "renew first" })).body).toMatchObject({ status: "REJECTED", maxDoctors: 1 });
    const mine = (await call("admin", "GET", "/doctor-limit-requests")).body["requests"] as Record<string, unknown>[];
    expect(mine.find((row) => row["id"] === id)).toMatchObject({ status: "REJECTED", decisionReason: "renew first" });
    expect(await limit()).toBe(1);
  });

  test("an approval raises the limit through the operator's own path and names the change it made; decided once", async () => {
    const id = String((await ask(5)).body["id"]);
    expect((await decide(id, { approve: true })).body).toMatchObject({ status: "APPROVED", maxDoctors: 5 });
    expect(await limit()).toBe(5);
    const stored = await as((tx) => tx.doctorLimitRequest.findUniqueOrThrow({ where: { id }, select: { limitChangeId: true } }));
    const change = await as((tx) => tx.doctorLimitChange.findUniqueOrThrow({ where: { id: stored.limitChangeId ?? "" }, select: { previousLimit: true, newLimit: true } }));
    expect(change).toEqual({ previousLimit: 1, newLimit: 5 });
    expect((await decide(id, { approve: true })).body).toMatchObject({ code: "ALREADY_DECIDED" });
    expect((await decide(randomUUID(), { approve: true })).status).toBe(404);
  });
});
