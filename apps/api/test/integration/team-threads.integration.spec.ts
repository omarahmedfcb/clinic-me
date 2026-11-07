// G2a: NOMED team messages are two-way (ruling D amended). A thread's state follows its rows; the bell is per admin; and the
// database refuses anyone writing as a side they are not — a clinic as the team, reception as the clinic, one user as another.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Client } from "pg";
import { uuidv7 } from "uuidv7";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { issuePlatformToken } from "../../src/modules/platform/platform-token.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, makeOperator, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("NOMED team threads (G2a)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  let operatorId = "";
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, string> = {};

  const as = <T>(userId: string, work: (tx: TransactionClient) => Promise<T>, tenantId = clinic.tenantId): Promise<T> => withTenant(tenantId, actorFor(userId), work);
  const call = async (who: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[who]}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };
  const refusal = (work: Promise<unknown>) => work.then(() => "no error", (error: Error) => error.message);
  async function member(key: string, role: MembershipRole, fixture: ClinicFixture = clinic): Promise<void> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as(fixture.userId, (tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }), fixture.tenantId);
    people[key] = userId;
    tokens[key] = await issueAccessToken({ sub: userId, membershipId, tenantId: fixture.tenantId, role });
  }
  const inboxRow = async (threadId: string) =>
    ((await call("operator", "GET", "/platform/team-threads")).body["threads"] as Record<string, unknown>[]).find((row) => row["id"] === threadId);
  const unread = async (who: string) => (await call(who, "GET", "/team-threads")).body["unread"];

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    [clinic, other] = [await seedClinic(), await seedClinic()];
    await member("adminA", "ADMIN");
    await member("adminB", "ADMIN");
    await member("reception", "RECEPTIONIST");
    await member("otherAdmin", "ADMIN", other);
    operatorId = await createTestUser();
    await makeOperator(operatorId);
    tokens["operator"] = await issuePlatformToken(operatorId, "full");
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await teardownClinic(other);
    for (const id of [...users, operatorId]) await deleteTestUser(id);
  });

  test("a thread's life: new, answered with who answered, closed, and reopened by the clinic", async () => {
    const started = await call("adminA", "POST", "/team-threads", { body: "Our invoice shows the wrong month." });
    expect(started.status).toBe(201);
    const id = String(started.body["id"]);
    expect(await inboxRow(id)).toMatchObject({ tenantId: clinic.tenantId, state: "NEW", startedBy: "CLINIC", messages: 1, answeredByName: null });

    expect((await call("operator", "POST", `/platform/team-threads/${id}/messages`, { body: "Corrected; a new invoice is attached." })).status).toBe(201);
    const answered = await inboxRow(id);
    expect(answered).toMatchObject({ state: "ANSWERED", messages: 2 });
    expect(typeof answered?.["answeredByName"]).toBe("string");

    const seen = (await call("adminA", "GET", `/team-threads/${id}/messages`)).body["messages"] as Record<string, unknown>[];
    expect(seen.map((m) => [m["side"], m["authorName"] === null])).toEqual([["CLINIC", false], ["TEAM", true]]);

    expect((await call("operator", "POST", `/platform/team-threads/${id}/close`)).status).toBe(204);
    expect((await inboxRow(id))?.["state"]).toBe("CLOSED");
    await call("adminB", "POST", `/team-threads/${id}/messages`, { body: "One more question about it." });
    expect((await inboxRow(id))?.["state"]).toBe("NEW");
  });

  test("the bell is per admin: a team reply is unread for each, and opening it clears it for that admin only", async () => {
    const id = String((await call("adminA", "POST", "/team-threads", { body: "Can we add a second branch?" })).body["id"]);
    const [beforeA, beforeB] = [await unread("adminA"), await unread("adminB")];
    await call("operator", "POST", `/platform/team-threads/${id}/messages`, { body: "Yes, request it from settings." });
    expect([await unread("adminA"), await unread("adminB")]).toEqual([Number(beforeA) + 1, Number(beforeB) + 1]);
    expect((await call("adminA", "POST", `/team-threads/${id}/read`)).status).toBe(204);
    expect([await unread("adminA"), await unread("adminB")]).toEqual([beforeA, Number(beforeB) + 1]);
  });

  test("replying to an operator message opens a thread on it, only for a message this clinic received", async () => {
    const sent = await call("operator", "POST", "/platform/messages", { body: "Maintenance on Friday night.", tenantId: clinic.tenantId });
    const messageId = String(sent.body["id"]);
    const reply = await call("adminA", "POST", "/team-threads", { body: "Will the bot be down too?", originMessageId: messageId });
    expect(reply.status).toBe(201);
    expect(await as(people["adminA"]!, (tx) => tx.teamThread.findUniqueOrThrow({ where: { id: String(reply.body["id"]) }, select: { originMessageId: true } }))).toEqual({ originMessageId: messageId });
    expect(await call("otherAdmin", "POST", "/team-threads", { body: "Not ours.", originMessageId: messageId })).toMatchObject({ status: 404, body: { params: { resource: "operatorMessage" } } });
  });

  test("the database refuses a side the writer is not: the clinic as the team, reception as the clinic, one user as another", async () => {
    const id = String((await call("adminA", "POST", "/team-threads", { body: "A question." })).body["id"]);
    const write = (userId: string, side: "TEAM" | "CLINIC", authorUserId = userId) =>
      refusal(as(userId, (tx) => tx.teamThreadMessage.create({ data: injected({ id: uuidv7(), threadId: id, side, authorUserId, body: "x" }) })));
    expect(await write(people["adminA"]!, "TEAM")).toContain("only an active platform operator writes as the team");
    expect(await write(people["reception"]!, "CLINIC")).toContain("only an active owner or admin of the clinic writes as the clinic");
    expect(await write(people["adminA"]!, "CLINIC", people["adminB"]!)).toContain("the author must be the bound actor");
    expect(await write(people["adminA"]!, "CLINIC")).toBe("no error");
  });

  test("a thread is its clinic's: another clinic's admin gets 404, reception is refused, an unknown thread is 404", async () => {
    const id = String((await call("adminA", "POST", "/team-threads", { body: "Private." })).body["id"]);
    expect((await call("otherAdmin", "GET", `/team-threads/${id}/messages`)).status).toBe(404);
    expect((await call("otherAdmin", "POST", `/team-threads/${id}/messages`, { body: "Hi" })).status).toBe(404);
    expect((await call("reception", "GET", "/team-threads")).status).toBe(403);
    expect((await call("operator", "POST", `/platform/team-threads/${randomUUID()}/messages`, { body: "x" })).status).toBe(404);
    expect((await call("adminA", "POST", "/team-threads", { body: "   " })).status).toBe(400);
  });

  test("every row stays: a message cannot be rewritten", async () => {
    const owner = new Client({ connectionString: process.env["TEST_OBSERVER_URL"] ?? process.env["DATABASE_URL"] ?? "" });
    await owner.connect();
    try {
      const tried = await owner.query("UPDATE team_thread_messages SET body = 'rewritten' WHERE tenant_id = $1", [clinic.tenantId]).then(() => "no error", (e: Error) => e.message);
      expect(tried).toContain("append-only");
    } finally {
      await owner.end();
    }
  });
});
