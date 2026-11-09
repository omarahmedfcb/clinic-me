// G2c: files on operator messages, the team threads' rules. One stored object per file shared by every clinic of a send;
// only the sender attaches; three a send; 5 MB at the boundary; a clinic downloads only its own copy, as a download.
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Client } from "pg";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { issuePlatformToken } from "../../src/modules/platform/platform-token.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, makeOperator, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const CAP = 5 * 1024 * 1024;
const padded = (head: Buffer, size: number) => Buffer.concat([head, Buffer.alloc(size - head.length)]);

describe("operator message files (G2c)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  const clinics: Record<string, ClinicFixture> = {};
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  let teamRoot = "";
  let batchId = "";
  let fileId = "";

  const json = async (who: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${tokens[who]}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };
  const upload = async (who: string, batch: string, bytes: Buffer, name = "invoice.png") => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)]), name);
    const response = await fetch(`${baseUrl}/platform/messages/batches/${batch}/files`, { method: "POST", headers: { authorization: `Bearer ${tokens[who]}` }, body: form });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };
  const stored = () => readdirSync(teamRoot, { recursive: true }).map(String).filter((p) => p.endsWith(".png"));
  const inbox = async (who: string) => (await json(who, "GET", "/operator-messages")).body["messages"] as { id: string; body: string; files: { id: string; fileName: string }[] }[];
  const sendTo = async (names: string[], body: string) =>
    String((await json("operator", "POST", "/platform/messages/to-clinics", { body, tenantIds: names.map((n) => clinics[n]!.tenantId) })).body["batchId"]);

  beforeAll(async () => {
    teamRoot = mkdtempSync(join(tmpdir(), "team-store-"));
    process.env["TEAM_MESSAGES_STORAGE_ROOT"] = teamRoot;
    process.env["ATTACHMENTS_STORAGE_ROOT"] = mkdtempSync(join(tmpdir(), "attachments-store-"));
    for (const name of ["a", "b", "c"]) {
      const clinic = await seedClinic();
      clinics[name] = clinic;
      const userId = await createTestUser();
      users.push(userId);
      const membershipId = randomUUID();
      await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role: "ADMIN", status: "ACTIVE" }) }));
      tokens[name] = await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role: "ADMIN" });
    }
    for (const who of ["operator", "otherOperator"]) {
      const id = await createTestUser();
      users.push(id);
      await makeOperator(id);
      tokens[who] = await issuePlatformToken(id, "full");
    }
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    batchId = await sendTo(["a", "b"], `Price list ${randomUUID()}`);
  });

  afterAll(async () => {
    await app?.close();
    for (const clinic of Object.values(clinics)) await teardownClinic(clinic);
    for (const id of users) await deleteTestUser(id);
  });

  test("one upload is shared by every clinic of the send: one stored object, one copy row per clinic, each downloads it", async () => {
    const before = stored().length;
    const attached = await upload("operator", batchId, PNG, "prices.png");
    expect(attached).toMatchObject({ status: 201, body: { fileName: "prices.png", clinics: 2 } });
    fileId = String(attached.body["id"]);
    expect(stored().length).toBe(before + 1);

    const owner = new Client({ connectionString: process.env["DATABASE_URL"] ?? "" });
    await owner.connect();
    try {
      const { rows } = await owner.query<{ copies: number; keys: number }>("SELECT count(*)::int AS copies, count(DISTINCT storage_key)::int AS keys FROM operator_message_clinic_files WHERE file_id = $1", [fileId]);
      expect(rows[0]).toEqual({ copies: 2, keys: 1 });
    } finally {
      await owner.end();
    }

    for (const who of ["a", "b"]) {
      const [message] = await inbox(who);
      expect(message!.files.map((f) => f.fileName)).toEqual(["prices.png"]);
      const response = await fetch(`${baseUrl}/operator-messages/${message!.id}/files/${fileId}/content`, { headers: { authorization: `Bearer ${tokens[who]}` } });
      expect(response.status).toBe(200);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("content-disposition")).toContain("attachment");
      expect(Buffer.from(await response.arrayBuffer()).equals(PNG)).toBe(true);
    }
    const history = (await json("operator", "GET", "/platform/messages")).body["messages"] as { targetTenantId: string; files: { id: string }[] }[];
    expect(history.filter((m) => m.files.some((f) => f.id === fileId)).map((m) => m.targetTenantId).sort()).toEqual([clinics["a"]!.tenantId, clinics["b"]!.tenantId].sort());
    expect((await fetch(`${baseUrl}/platform/messages/files/${fileId}/content`, { headers: { authorization: `Bearer ${tokens["operator"]}` } })).status).toBe(200);
  });

  test("a clinic reads only its own copy: another clinic's message or file is not found", async () => {
    const [ofA] = await inbox("a");
    expect((await fetch(`${baseUrl}/operator-messages/${ofA!.id}/files/${fileId}/content`, { headers: { authorization: `Bearer ${tokens["c"]}` } })).status).toBe(404);
    expect(await inbox("c")).toEqual([]);
  });

  test("only the sender attaches: another operator's upload is not found, and nothing is stored", async () => {
    const before = stored().length;
    expect((await upload("otherOperator", batchId, PNG)).status).toBe(404);
    expect((await upload("operator", randomUUID(), PNG)).status).toBe(404);
    expect(stored().length).toBe(before);
  });

  test("a fourth file on one send is refused", async () => {
    expect((await upload("operator", batchId, PNG, "two.png")).status).toBe(201);
    expect((await upload("operator", batchId, PNG, "three.png")).status).toBe(201);
    const fourth = await upload("operator", batchId, PNG, "four.png");
    expect(fourth).toMatchObject({ status: 422, body: { code: "TOO_MANY_ATTACHMENTS" } });
  });

  test("the cap: exactly 5 MB is taken, one byte more is 413 and nothing is stored", async () => {
    const batch = await sendTo(["a"], `Large file ${randomUUID()}`);
    expect((await upload("operator", batch, padded(PNG, CAP), "exact.png")).status).toBe(201);
    const before = stored().length;
    expect((await upload("operator", batch, padded(PNG, CAP + 1), "over.png")).status).toBe(413);
    expect(stored().length).toBe(before);
  });
});
