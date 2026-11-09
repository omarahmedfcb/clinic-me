// G2: the operator sends one text to chosen clinics. Each clinic gets its own ONE_CLINIC message, no cross-clinic record;
// one unknown clinic refuses the whole send, and nothing is written.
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

describe("operator messages to chosen clinics (G2)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  const clinics: ClinicFixture[] = [];
  const users: string[] = [];
  const tokens: Record<string, string> = {};

  const call = async (who: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${tokens[who]}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };
  const inbox = async (who: string) => ((await call(who, "GET", "/operator-messages")).body["messages"] as { body: string }[]).map((m) => m.body);
  const history = async () => (await call("operator", "GET", "/platform/messages")).body["messages"] as { body: string; audience: string; targetTenantId: string | null }[];

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    for (const name of ["a", "b", "c"]) {
      const clinic = await seedClinic();
      clinics.push(clinic);
      const userId = await createTestUser();
      users.push(userId);
      const membershipId = randomUUID();
      await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role: "ADMIN", status: "ACTIVE" }) }));
      tokens[name] = await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role: "ADMIN" });
    }
    const operatorId = await createTestUser();
    users.push(operatorId);
    await makeOperator(operatorId);
    tokens["operator"] = await issuePlatformToken(operatorId, "full");
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    for (const clinic of clinics) await teardownClinic(clinic);
    for (const id of users) await deleteTestUser(id);
  });

  test("two chosen clinics each get their own ONE_CLINIC message, and the third gets nothing", async () => {
    const [a, b] = clinics;
    const text = `Renewal reminder ${randomUUID()}.`;
    const sent = await call("operator", "POST", "/platform/messages/to-clinics", { body: text, tenantIds: [a!.tenantId, b!.tenantId, a!.tenantId] });
    expect(sent).toMatchObject({ status: 201, body: { messages: 2, clinics: 2 } });
    expect(await inbox("a")).toEqual([text]);
    expect(await inbox("b")).toEqual([text]);
    expect(await inbox("c")).toEqual([]);
    const rows = (await history()).filter((m) => m.body === text);
    expect(rows.map((m) => [m.audience, m.targetTenantId]).sort()).toEqual([["ONE_CLINIC", a!.tenantId], ["ONE_CLINIC", b!.tenantId]].sort());
  });

  test("one unknown clinic refuses the whole send, and no clinic receives anything", async () => {
    const before = (await history()).length;
    const refused = await call("operator", "POST", "/platform/messages/to-clinics", { body: "Never sent.", tenantIds: [clinics[2]!.tenantId, randomUUID()] });
    expect(refused.status).toBe(404);
    expect((await history()).length).toBe(before);
    expect(await inbox("c")).toEqual([]);
  });

  test("refusals: no clinic chosen, a blank body, a clinic token on the operator's route", async () => {
    expect((await call("operator", "POST", "/platform/messages/to-clinics", { body: "x", tenantIds: [] })).status).toBe(400);
    expect((await call("operator", "POST", "/platform/messages/to-clinics", { body: "  ", tenantIds: [clinics[0]!.tenantId] })).status).toBe(400);
    expect((await call("a", "POST", "/platform/messages/to-clinics", { body: "x", tenantIds: [clinics[0]!.tenantId] })).status).toBe(401);
  });
});
