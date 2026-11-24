// ATTENDANCE-DESIGN v2 §4: requests as the admin sees them: pending in the timesheet's tab and as a count on the dashboard, only in the
// caller's branches; approval marks V or excuses the lateness, by a mark row; rejection needs its note; a request is decided once.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { staffRow } from "./attendance-fixtures.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const MONTH = "2026-10";

describe("attendance requests (ATTENDANCE-DESIGN v2 §4)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let branchB = "";
  let storageRoot = "";
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  const as = <T>(work: (tx: TransactionClient) => Promise<T>) => withTenant(clinic.tenantId, actorFor(clinic.userId), work);
  const call = async (who: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${tokens[who]}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> & unknown[] };
  };
  async function member(key: string, role: MembershipRole, onlyBranch?: string): Promise<void> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as(async (tx) => {
      await tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) });
      if (onlyBranch === undefined) return;
      await tx.membership.update({ where: { id: membershipId }, data: { branchScope: "SELECTED" } });
      await tx.membershipBranch.deleteMany({ where: { membershipId } });
      await tx.membershipBranch.create({ data: injected({ id: randomUUID(), membershipId, branchId: onlyBranch }) });
    });
    tokens[key] = await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role });
  }
  const nurse = (branchId = clinic.branchId) => as(async (tx) => { const row = staffRow(branchId); await tx.staffMember.create({ data: injected(row) }); return row.id; });
  const ask = (staffMemberId: string, kind: "LEAVE" | "LATE", day: string, branchId = clinic.branchId) => as(async (tx) => {
    const id = randomUUID();
    await tx.attendanceRequest.create({ data: injected({ id, staffMemberId, branchId, kind, clinicDate: new Date(`${day}T00:00:00Z`),
      expectedTime: kind === "LATE" ? new Date("1970-01-01T10:00:00Z") : null }) });
    return id;
  });
  const cell = async (staffMemberId: string, day: string) => {
    const rows = (await call("admin", "GET", `/attendance/timesheet?branchId=${clinic.branchId}&month=${MONTH}`)).body as unknown as { staffMemberId: string; cells: Record<string, unknown>[] }[];
    return rows.find((r) => r.staffMemberId === staffMemberId)!.cells.find((c) => c["date"] === day)!;
  };

  beforeAll(async () => {
    storageRoot = mkdtempSync(join(tmpdir(), "attendance-requests-"));
    process.env["ATTACHMENTS_STORAGE_ROOT"] = storageRoot;
    clinic = await seedClinic();
    await as((tx) => tx.tenant.update({ where: { id: clinic.tenantId }, data: { timezone: "UTC" } }));
    branchB = randomUUID();
    await as((tx) => tx.branch.create({ data: injected({ id: branchB, name: "B", address: "Giza", phone: "+201000000002", receiptPrefix: "B", invoicePrefix: "B" }) }));
    await member("admin", "ADMIN");
    await member("adminB", "ADMIN", branchB);
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    for (const userId of users) await deleteTestUser(userId);
    rmSync(storageRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  test("another branch's requests are neither listed nor counted", async () => {
    const inA = await ask(await nurse(), "LEAVE", `${MONTH}-12`);
    const inB = await ask(await nurse(branchB), "LEAVE", `${MONTH}-12`, branchB);
    const listed = (await call("adminB", "GET", "/attendance/requests")).body as unknown as { id: string }[];
    expect(listed.map((r) => r.id)).toEqual([inB]);
    expect((await call("adminB", "GET", "/attendance/requests/pending-count")).body).toEqual({ pending: 1 });
    expect(((await call("admin", "GET", "/attendance/requests")).body as unknown as { id: string }[]).map((r) => r.id)).toEqual(expect.arrayContaining([inA, inB]));
    expect((await call("adminB", "POST", `/attendance/requests/${inA}/decision`, { decision: "APPROVED" })).status).toBe(404);
  });

  test("an approved leave marks the day V, by a mark row naming the request, and leaves the pending count", async () => {
    const id = await nurse();
    const request = await ask(id, "LEAVE", `${MONTH}-14`);
    const before = Number((await call("admin", "GET", "/attendance/requests/pending-count")).body["pending"]);
    expect((await call("admin", "POST", `/attendance/requests/${request}/decision`, { decision: "APPROVED" })).status).toBe(200);
    expect(await cell(id, `${MONTH}-14`)).toMatchObject({ letter: "V" });
    expect(await as((tx) => tx.attendanceMark.findFirstOrThrow({ where: { requestId: request }, select: { kind: true, dayState: true } }))).toEqual({ kind: "STATE", dayState: "LEAVE" });
    expect((await call("admin", "GET", "/attendance/requests/pending-count")).body).toEqual({ pending: before - 1 });
    expect(((await call("admin", "GET", "/attendance/requests?show=all")).body as unknown as { id: string; status: string }[]).find((r) => r.id === request)?.status).toBe("APPROVED");
  });

  test("an approved late arrival excuses lateness up to the approved time, and minutes after it are deducted", async () => {
    const id = await nurse();
    await as((tx) => tx.attendanceSession.create({ data: injected({ id: randomUUID(), staffMemberId: id, branchId: clinic.branchId, clinicDate: new Date(`${MONTH}-13T00:00:00Z`),
      checkedInAt: new Date(`${MONTH}-13T09:40:00Z`), checkedOutAt: new Date(`${MONTH}-13T17:00:00Z`), inMode: "ADMIN", inActorUserId: clinic.userId, inIp: "x", inUserAgent: "x",
      outMode: "ADMIN", outActorUserId: clinic.userId, outIp: "x", outUserAgent: "x" }) }));
    const late = await cell(id, `${MONTH}-13`);
    expect(late).toMatchObject({ letter: "L", excused: false });
    const preview = (excused: boolean) => call("admin", "GET", `/attendance/salary/preview?staffMemberId=${id}&month=${MONTH}&salaryMinor=520000&multiplier=1`)
      .then((r) => expect(r.body).toMatchObject({ lateMinutes: excused ? 0 : (late["lateMinutes"] as number) }));
    await preview(false);
    const request = await ask(id, "LATE", `${MONTH}-13`);
    expect((await call("admin", "POST", `/attendance/requests/${request}/decision`, { decision: "APPROVED" })).status).toBe(200);
    expect(await cell(id, `${MONTH}-13`)).toMatchObject({ letter: "L", excused: true, excusedMinutes: 40 });
    await preview(true);
    const past = await nurse();
    await as((tx) => tx.attendanceSession.create({ data: injected({ id: randomUUID(), staffMemberId: past, branchId: clinic.branchId, clinicDate: new Date(`${MONTH}-13T00:00:00Z`),
      checkedInAt: new Date(`${MONTH}-13T10:25:00Z`), checkedOutAt: new Date(`${MONTH}-13T17:00:00Z`), inMode: "ADMIN", inActorUserId: clinic.userId, inIp: "x", inUserAgent: "x",
      outMode: "ADMIN", outActorUserId: clinic.userId, outIp: "x", outUserAgent: "x" }) }));
    expect((await call("admin", "POST", `/attendance/requests/${await ask(past, "LATE", `${MONTH}-13`)}/decision`, { decision: "APPROVED" })).status).toBe(200);
    expect(await cell(past, `${MONTH}-13`)).toMatchObject({ letter: "L", lateMinutes: 85, excusedMinutes: 60 });
    expect((await call("admin", "GET", `/attendance/salary/preview?staffMemberId=${past}&month=${MONTH}&salaryMinor=520000&multiplier=1`)).body).toMatchObject({ lateMinutes: 25 });
  });

  test("a rejection needs its note, and a request is decided once", async () => {
    const request = await ask(await nurse(), "LEAVE", `${MONTH}-20`);
    expect(await call("admin", "POST", `/attendance/requests/${request}/decision`, { decision: "REJECTED" })).toMatchObject({ status: 422, body: { code: "INVALID_FIELD" } });
    expect((await call("admin", "POST", `/attendance/requests/${request}/decision`, { decision: "REJECTED", note: "ضغط عمل" })).status).toBe(200);
    expect(await call("admin", "POST", `/attendance/requests/${request}/decision`, { decision: "APPROVED" })).toMatchObject({ status: 409, body: { code: "ALREADY_IN_THAT_STATE" } });
  });
});
