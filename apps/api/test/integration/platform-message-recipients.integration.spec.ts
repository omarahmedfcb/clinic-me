// Step 9 B: the console sees, per message, which admin of which clinic received a copy and whether they read it. Only the
// operator; never staff, who receive no copy; an unknown message is 404; the definer function refuses anyone else.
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
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, makeOperator, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("an operator message's recipients (step 9 B)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let a: ClinicFixture;
  let b: ClinicFixture;
  let operatorId = "";
  const users: string[] = [];
  const tokens = { operator: "", adminA: "", ownerA: "", receptionA: "", adminB: "" };
  const ids = { adminA: "" };

  async function member(clinic: ClinicFixture, role: MembershipRole): Promise<{ token: string; userId: string }> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }));
    return { userId, token: await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role }) };
  }
  const call = async (who: keyof typeof tokens, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${tokens[who]}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };
  type Recipient = { id: string; tenantId: string; clinicName: string; adminName: string; sentAt: string; readAt: string | null };
  const recipientsOf = async (messageId: string) => (await call("operator", "GET", `/platform/messages/${messageId}/recipients`)).body["recipients"] as Recipient[];

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    a = await seedClinic();
    b = await seedClinic();
    const adminA = await member(a, "ADMIN");
    const ownerA = await member(a, "OWNER");
    tokens.adminA = adminA.token;
    tokens.ownerA = ownerA.token;
    ids.adminA = adminA.userId;
    tokens.receptionA = (await member(a, "RECEPTIONIST")).token;
    tokens.adminB = (await member(b, "ADMIN")).token;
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
    await teardownClinic(a);
    await teardownClinic(b);
    for (const id of [...users, operatorId]) await deleteTestUser(id);
  });

  test("a message to one clinic lists its two admins, unread, and one admin's read shows on that admin only", async () => {
    const sent = await call("operator", "POST", "/platform/messages", { tenantId: a.tenantId, body: "Maintenance tonight." });
    const messageId = sent.body["id"] as string;
    const before = await recipientsOf(messageId);
    expect(before).toHaveLength(2);
    expect(before.every((r) => r.tenantId === a.tenantId && r.readAt === null)).toBe(true);

    const [listed] = (await call("adminA", "GET", "/operator-messages")).body["messages"] as { id: string }[];
    expect(listed!.id).toBe(messageId);
    expect((await call("adminA", "POST", `/operator-messages/${messageId}/read`)).status).toBe(200);
    const mine = await withTenant(a.tenantId, actorFor(a.userId), (tx) =>
      tx.operatorMessageRecipient.findFirstOrThrow({ where: { messageId, userId: ids.adminA }, select: { id: true } }),
    );
    const after = await recipientsOf(messageId);
    expect(after.filter((r) => r.readAt !== null).map((r) => r.id)).toEqual([mine.id]);
  });

  test("a message to every clinic lists admins in both, by clinic", async () => {
    const sent = await call("operator", "POST", "/platform/messages", { body: "New feature." });
    const tenants = new Set((await recipientsOf(sent.body["id"] as string)).map((r) => r.tenantId));
    expect(tenants.has(a.tenantId)).toBe(true);
    expect(tenants.has(b.tenantId)).toBe(true);
  });

  test("a clinic session cannot reach it, and an unknown message is 404", async () => {
    expect((await call("adminA", "GET", `/platform/messages/${randomUUID()}/recipients`)).status).toBe(401);
    expect((await call("operator", "GET", `/platform/messages/${randomUUID()}/recipients`)).status).toBe(404);
  });

  test("the definer function refuses anyone who is not an active operator", async () => {
    await expect(withTenant(a.tenantId, actorFor(ids.adminA), (tx) => tx.$queryRawUnsafe("SELECT * FROM platform_operator_message_recipients($1::uuid)", randomUUID())))
      .rejects.toThrow(/not an active platform admin/);
  });
});
