// The #317 incident (2026-11-23): every refused sign-in is recorded, the identifier as normalised, the address, the agent, the time and a
// reason class, never the password; the clinic's owner reads it in the audit log as a security event, and nobody else does.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import { Client } from "pg";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { AUTH_THROTTLE_LIMITS } from "../../src/modules/auth/auth-throttle.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { hashPassword } from "../../src/modules/auth/password.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const PASSWORD = "correct-horse-battery-staple";

describe("refused sign-ins are recorded, and the owner alone reads them", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  let storageRoot = "";
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  let ipCounter = 0;
  const freshIp = () => `198.18.${Math.floor(ipCounter / 250) + 1}.${(ipCounter++ % 250) + 1}`;

  async function person(memberOf: { fixture: ClinicFixture; role: MembershipRole }[], status: "ACTIVE" | "SUSPENDED" = "ACTIVE") {
    const userId = randomUUID();
    const phone = `+2011${String(Math.floor(Math.random() * 9e7) + 1e7).slice(0, 8)}`;
    await prisma.user.create({ data: { id: userId, phoneE164: phone, passwordHash: await hashPassword(PASSWORD), fullName: "Refusal Test", status } });
    users.push(userId);
    const memberships: string[] = [];
    for (const { fixture, role } of memberOf) {
      const id = randomUUID();
      memberships.push(id);
      await withTenant(fixture.tenantId, actorFor(fixture.userId), (tx) => tx.membership.create({ data: injected({ id, userId, role, status: "ACTIVE" }) }));
    }
    return { userId, phone, memberships };
  }
  const login = async (identifier: string, password: string, ip = freshIp()) => (await fetch(`${baseUrl}/auth/login`, {
    method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip, "user-agent": "refusal-spec/1" }, body: JSON.stringify({ identifier, password }),
  })).status;
  const rowsFor = async (where: string, params: unknown[]) => {
    // The drill's owner is held to RLS like everyone else; its observer is the connection that may read every clinic's rows.
    const c = new Client({ connectionString: process.env["TEST_OBSERVER_URL"] ?? process.env["TEST_DATABASE_URL"] });
    await c.connect();
    try { return (await c.query(`SELECT tenant_id, user_id, identifier, reason_class::text AS reason, ip_address, user_agent, created_at FROM sign_in_refusals WHERE ${where} ORDER BY created_at`, params)).rows; }
    finally { await c.end(); }
  };
  const auditAs = async (who: string) => (await (await fetch(`${baseUrl}/audit-log?entityType=sign_in_refusals&limit=200`, { headers: { authorization: `Bearer ${tokens[who]}` } })).json()) as
    { events: { entries: { entityType: string; security: { identifier: string; reason: string; ipAddress: string; userAgent: string } | null }[] }[] };
  const filtersAs = async (who: string) => (await (await fetch(`${baseUrl}/audit-log/filters`, { headers: { authorization: `Bearer ${tokens[who]}` } })).json()) as { entityTypes: string[] };

  beforeAll(async () => {
    storageRoot = mkdtempSync(join(tmpdir(), "sign-in-refusals-"));
    process.env["ATTACHMENTS_STORAGE_ROOT"] = storageRoot;
    clinic = await seedClinic();
    other = await seedClinic();
    for (const [key, fixture, role] of [["owner", clinic, "OWNER"], ["admin", clinic, "ADMIN"], ["otherOwner", other, "OWNER"]] as const) {
      const made = await person([{ fixture, role }]);
      tokens[key] = await issueAccessToken({ sub: made.userId, membershipId: made.memberships[0]!, tenantId: fixture.tenantId, role });
    }
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.set("trust proxy", 1);
    app.use(cookieParser());
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await teardownClinic(other);
    for (const userId of users) await deleteTestUser(userId);
    rmSync(storageRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  test("a wrong password is refused as before and recorded once per clinic of the account: normalised identifier, address, agent, reason, no password", async () => {
    const target = await person([{ fixture: clinic, role: "DOCTOR" }, { fixture: other, role: "DOCTOR" }]);
    expect(await login(target.phone.replace("+20", "0"), `${PASSWORD}x`, "198.19.0.7")).toBe(401);
    const rows = await rowsFor("user_id = $1", [target.userId]);
    expect(rows.map((row) => row.tenant_id).sort()).toEqual([clinic.tenantId, other.tenantId].sort());
    for (const row of rows) expect(row).toMatchObject({ identifier: target.phone, reason: "WRONG_PASSWORD", ip_address: "198.19.0.7", user_agent: "refusal-spec/1" });
    expect(JSON.stringify(rows)).not.toContain(PASSWORD);
    expect(await login(target.phone, PASSWORD)).toBe(200);
    expect((await rowsFor("user_id = $1", [target.userId])).length).toBe(2);
  });

  test("an identifier matching nobody is recorded with no clinic, as typed when it is not a phone", async () => {
    const typed = `ب${randomUUID().slice(0, 8)}`;
    expect(await login(typed, PASSWORD)).toBe(401);
    expect(await rowsFor("identifier = $1", [typed])).toEqual([expect.objectContaining({ tenant_id: null, user_id: null, reason: "UNKNOWN_ACCOUNT" })]);
  });

  test("an inactive account and an account with no active membership are recorded by their own reason, refused as before", async () => {
    const suspended = await person([{ fixture: clinic, role: "DOCTOR" }], "SUSPENDED");
    expect(await login(suspended.phone, PASSWORD)).toBe(401);
    expect(await rowsFor("user_id = $1", [suspended.userId])).toEqual([expect.objectContaining({ reason: "ACCOUNT_INACTIVE", tenant_id: clinic.tenantId })]);
    const unattached = await person([]);
    expect(await login(unattached.phone, PASSWORD)).toBe(401);
    expect(await rowsFor("user_id = $1", [unattached.userId])).toEqual([expect.objectContaining({ reason: "NO_ACTIVE_MEMBERSHIP", tenant_id: null })]);
  });

  test("the lockout is unchanged, and the refusals it makes are recorded as throttled", async () => {
    const target = await person([{ fixture: clinic, role: "RECEPTIONIST" }]);
    const statuses: number[] = [];
    for (let attempt = 0; attempt <= AUTH_THROTTLE_LIMITS.identifier; attempt++) statuses.push(await login(target.phone, `${PASSWORD}x`));
    expect(statuses.slice(0, AUTH_THROTTLE_LIMITS.identifier)).toEqual(Array(AUTH_THROTTLE_LIMITS.identifier).fill(401));
    expect(statuses.at(-1)).toBe(429);
    const reasons = (await rowsFor("user_id = $1", [target.userId])).map((row) => row.reason);
    expect(reasons).toEqual([...Array(AUTH_THROTTLE_LIMITS.identifier).fill("WRONG_PASSWORD"), "THROTTLED"]);
  });

  test("the owner reads them in the audit log as security events; the admin and another clinic's owner never do", async () => {
    const target = await person([{ fixture: clinic, role: "DOCTOR" }]);
    expect(await login(target.phone, "not-the-password", "198.19.0.9")).toBe(401);
    const seen = (await auditAs("owner")).events.flatMap((event) => event.entries).filter((entry) => entry.security?.identifier === target.phone);
    expect(seen).toEqual([expect.objectContaining({ entityType: "sign_in_refusals", security: { identifier: target.phone, reason: "WRONG_PASSWORD", ipAddress: "198.19.0.9", userAgent: "refusal-spec/1" } })]);
    expect((await filtersAs("owner")).entityTypes).toContain("sign_in_refusals");
    for (const who of ["admin", "otherOwner"]) {
      const entries = (await auditAs(who)).events.flatMap((event) => event.entries);
      expect(entries.filter((entry) => entry.entityType === "sign_in_refusals" && entry.security?.identifier === target.phone)).toEqual([]);
    }
    expect((await auditAs("admin")).events).toEqual([]);
    expect((await filtersAs("admin")).entityTypes).not.toContain("sign_in_refusals");
  });
});
