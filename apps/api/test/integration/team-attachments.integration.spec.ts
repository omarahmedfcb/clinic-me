// G2b: images and PDF on team messages, in their own store apart from patient attachments (Q13). The bytes land under the team
// root and never the attachments root; the cap holds at its boundary; only a message's author attaches; both sides download.
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { uuidv7 } from "uuidv7";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { issuePlatformToken } from "../../src/modules/platform/platform-token.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, makeOperator, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PDF = Buffer.from("%PDF-1.7\n%test\n");
const CAP = 5 * 1024 * 1024;
const padded = (head: Buffer, size: number) => Buffer.concat([head, Buffer.alloc(size - head.length)]);

describe("team message files (G2b)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  let operatorId = "";
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  const roots = { team: "", attachments: "" };
  let threadId = "";
  let mine = "";

  const as = <T>(userId: string, work: (tx: TransactionClient) => Promise<T>, tenantId = clinic.tenantId) => withTenant(tenantId, actorFor(userId), work);
  const json = async (who: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${tokens[who]}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };
  const upload = async (who: string, path: string, bytes: Buffer, name = "invoice.png") => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)]), name);
    const response = await fetch(`${baseUrl}${path}`, { method: "POST", headers: { authorization: `Bearer ${tokens[who]}` }, body: form });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };
  async function member(key: string, role: MembershipRole, fixture: ClinicFixture = clinic) {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as(fixture.userId, (tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }), fixture.tenantId);
    tokens[key] = await issueAccessToken({ sub: userId, membershipId, tenantId: fixture.tenantId, role });
    return userId;
  }
  const files = () => readdirSync(roots.team, { recursive: true }).map(String).filter((p) => p.endsWith(".png") || p.endsWith(".pdf"));

  beforeAll(async () => {
    roots.team = mkdtempSync(join(tmpdir(), "team-store-"));
    roots.attachments = mkdtempSync(join(tmpdir(), "attachments-store-"));
    process.env["TEAM_MESSAGES_STORAGE_ROOT"] = roots.team;
    process.env["ATTACHMENTS_STORAGE_ROOT"] = roots.attachments;
    [clinic, other] = [await seedClinic(), await seedClinic()];
    await member("adminA", "ADMIN");
    await member("adminB", "ADMIN");
    await member("otherAdmin", "ADMIN", other);
    operatorId = await createTestUser();
    await makeOperator(operatorId);
    tokens["operator"] = await issuePlatformToken(operatorId, "full");
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    threadId = String((await json("adminA", "POST", "/team-threads", { body: "Here is the invoice." })).body["id"]);
    mine = String(((await json("adminA", "GET", `/team-threads/${threadId}/messages`)).body["messages"] as { id: string }[])[0]?.id);
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await teardownClinic(other);
    for (const id of [...users, operatorId]) await deleteTestUser(id);
  });

  test("a file goes to the team store under a team/ key, and never to the attachments store", async () => {
    const before = files().length;
    const sent = await upload("adminA", `/team-threads/${threadId}/messages/${mine}/files`, PNG, "فاتورة.png");
    expect(sent).toMatchObject({ status: 201, body: { fileName: "فاتورة.png", contentType: "image/png", sizeBytes: PNG.length } });
    expect(files().length).toBe(before + 1);
    expect(files().every((p) => p.replaceAll("\\", "/").startsWith(`team/${clinic.tenantId}/`))).toBe(true);
    expect(readdirSync(roots.attachments, { recursive: true }).length).toBe(0);
  });

  test("both inboxes download it, always as a download, and another clinic gets 404", async () => {
    const listed = (await json("operator", "GET", `/platform/team-threads/${threadId}/files`)).body["attachments"] as { id: string }[];
    const id = listed[0]!.id;
    for (const [who, path] of [["adminB", `/team-threads/${threadId}/files/${id}/content`], ["operator", `/platform/team-threads/${threadId}/files/${id}/content`]] as const) {
      const response = await fetch(`${baseUrl}${path}`, { headers: { authorization: `Bearer ${tokens[who]}` } });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-disposition")).toMatch(/^attachment;/);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(Buffer.from(await response.arrayBuffer()).equals(PNG)).toBe(true);
    }
    expect((await fetch(`${baseUrl}/team-threads/${threadId}/files/${id}/content`, { headers: { authorization: `Bearer ${tokens["otherAdmin"]}` } })).status).toBe(404);
  });

  test("the cap: exactly 5 MB is taken, one byte more is 413, a fourth file is 422, a non-image is 415", async () => {
    const message = String((await json("adminA", "POST", `/team-threads/${threadId}/messages`, { body: "Scans." })).body["id"]);
    const path = `/team-threads/${threadId}/messages/${message}/files`;
    // Cut at the edge one byte past the cap, as patient attachments are: a 413 before the service sees it.
    expect((await upload("adminA", path, padded(PNG, CAP + 1))).status).toBe(413);
    expect((await upload("adminA", path, padded(PNG, CAP))).status).toBe(201);
    expect((await upload("adminA", path, PDF, "a.pdf")).status).toBe(201);
    expect((await upload("adminA", path, PNG)).status).toBe(201);
    expect(await upload("adminA", path, PNG)).toMatchObject({ status: 422, body: { code: "TOO_MANY_ATTACHMENTS", params: { limit: 3 } } });
    const other = String((await json("adminA", "POST", `/team-threads/${threadId}/messages`, { body: "A program." })).body["id"]);
    expect((await upload("adminA", `/team-threads/${threadId}/messages/${other}/files`, Buffer.from("MZ\x90\x00"), "tool.exe")).status).toBe(415);
  });

  test("the team attaches to its own reply; nobody attaches to a message they did not write", async () => {
    const reply = String((await json("operator", "POST", `/platform/team-threads/${threadId}/messages`, { body: "Corrected invoice attached." })).body["id"]);
    expect((await upload("operator", `/platform/team-threads/${threadId}/messages/${reply}/files`, PDF, "invoice.pdf")).status).toBe(201);
    expect((await upload("adminB", `/team-threads/${threadId}/messages/${mine}/files`, PNG)).status).toBe(404);
    expect((await upload("operator", `/platform/team-threads/${threadId}/messages/${mine}/files`, PNG)).status).toBe(404);
    const direct = as(users[1]!, (tx) => tx.teamThreadAttachment.create({ data: injected({ id: uuidv7(), threadId, messageId: mine, fileName: "x.png", contentType: "image/png", sizeBytes: 1, storageKey: `team/${clinic.tenantId}/${uuidv7()}.png`, uploadedBy: users[1]! }) }));
    await expect(direct).rejects.toThrow(/only the message's own author attaches to it/);
  });

  test("the database holds the cap and the store too: an oversized row, or a key outside team/, is refused", async () => {
    const row = (over: Record<string, unknown>) => as(users[0]!, (tx) => tx.teamThreadAttachment.create({ data: injected({ id: uuidv7(), threadId, messageId: mine, fileName: "x.png", contentType: "image/png", sizeBytes: 1, storageKey: `team/${clinic.tenantId}/${uuidv7()}.png`, uploadedBy: users[0]!, ...over }) }));
    await expect(row({ sizeBytes: CAP + 1 })).rejects.toThrow(/team_thread_attachments_size_cap/);
    await expect(row({ storageKey: `${clinic.tenantId}/${uuidv7()}.png` })).rejects.toThrow(/team_thread_attachments_team_key/);
    expect(existsSync(roots.team)).toBe(true);
  });
});
