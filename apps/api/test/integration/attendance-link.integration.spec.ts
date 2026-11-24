// ATTENDANCE-DESIGN v2 §2-3, §9: the staff link over HTTP. One device binds it and a second is refused; consent and the face come first;
// every refused press names its reason and is recorded; a mismatched face is flagged, never refused; selfies are cleared after 90 days.
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Client } from "pg";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { LocalFilesystemStorageProvider } from "../../src/modules/attachments/storage/local-filesystem.provider.ts";
import { clearPositionsBefore } from "../../src/modules/attendance/attendance-positions.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { staffRow } from "./attendance-fixtures.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const INSIDE = { kind: "POSITION", latitude: 30.045, longitude: 31.236, accuracyM: 25 };
const SELFIE = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]).toString("base64");
const FACE = Array.from({ length: 128 }, (_, i) => (i % 7) / 10);
const device = () => randomBytes(32).toString("base64url");
const pressBody = (extra: Record<string, unknown> = {}) => ({ direction: "IN", location: INSIDE, camera: "GRANTED", face: { found: true, distance: 0.3 }, selfie: SELFIE, ...extra });

describe("the staff link (ATTENDANCE-DESIGN v2 §2-3)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let storageRoot = "";
  let observer: Client;
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  const as = <T>(work: (tx: TransactionClient) => Promise<T>) => withTenant(clinic.tenantId, actorFor(clinic.userId), work);
  const admin = async (method: string, path: string, body?: unknown, who = "admin") => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${tokens[who]}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, type: response.headers.get("content-type"), body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };
  const page = async (token: string, key: string, method: string, path = "", body?: unknown) => {
    const response = await fetch(`${baseUrl}/public/staff-link/${token}${path}`, { method, headers: { "x-staff-device": key, "user-agent": "staff-phone/1",
      ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };
  const refusals = async (staffMemberId: string) =>
    (await observer.query<{ reason_class: string }>("SELECT reason_class::text FROM staff_link_refusals WHERE staff_member_id = $1 ORDER BY created_at", [staffMemberId])).rows.map((r) => r.reason_class);
  async function member(key: string, role: MembershipRole): Promise<void> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as((tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }));
    tokens[key] = await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role });
  }
  async function staffWithLink(branchId = clinic.branchId): Promise<{ id: string; token: string }> {
    const row = staffRow(branchId);
    await as((tx) => tx.staffMember.create({ data: injected(row) }));
    const issued = await admin("POST", `/attendance/staff/${row.id}/link`);
    return { id: row.id, token: String(issued.body["token"]) };
  }
  async function ready(): Promise<{ id: string; token: string; key: string }> {
    const staff = await staffWithLink();
    const key = device();
    expect((await page(staff.token, key, "POST", "/consent")).status).toBe(200);
    expect((await page(staff.token, key, "POST", "/enrol", { photo: SELFIE, descriptor: FACE })).status).toBe(200);
    return { ...staff, key };
  }

  beforeAll(async () => {
    storageRoot = mkdtempSync(join(tmpdir(), "attendance-link-"));
    process.env["ATTACHMENTS_STORAGE_ROOT"] = storageRoot;
    clinic = await seedClinic();
    await as((tx) => tx.branch.update({ where: { id: clinic.branchId }, data: { attendanceLatitude: 30.0444, attendanceLongitude: 31.2357, attendanceRadiusM: 200 } }));
    await member("admin", "ADMIN");
    await member("desk", "RECEPTIONIST");
    observer = new Client({ connectionString: process.env["TEST_OBSERVER_URL"] ?? process.env["TEST_DATABASE_URL"] });
    await observer.connect();
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await observer?.end();
    await teardownClinic(clinic);
    for (const userId of users) await deleteTestUser(userId);
    rmSync(storageRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  test("the first device binds the link; a second device is refused, and the refusal is recorded", async () => {
    const staff = await staffWithLink();
    const first = device();
    expect((await page(staff.token, first, "GET")).status).toBe(200);
    expect(await page(staff.token, device(), "GET")).toMatchObject({ status: 403, body: { code: "STAFF_LINK_OTHER_DEVICE" } });
    expect((await page(staff.token, first, "GET")).status).toBe(200);
    expect(await refusals(staff.id)).toEqual(["OTHER_DEVICE"]);
  });

  test("re-issuing revokes the old link, which is refused; the new one binds a new device", async () => {
    const staff = await staffWithLink();
    expect((await page(staff.token, device(), "GET")).status).toBe(200);
    const again = String((await admin("POST", `/attendance/staff/${staff.id}/link`)).body["token"]);
    expect(await page(staff.token, device(), "GET")).toMatchObject({ status: 404, body: { code: "STAFF_LINK_INVALID" } });
    expect((await page(again, device(), "GET")).status).toBe(200);
    expect(await refusals(staff.id)).toEqual(["REVOKED"]);
  });

  test("consent comes first and is recorded with the device; the face is enrolled once", async () => {
    const staff = await staffWithLink();
    const key = device();
    expect(await page(staff.token, key, "POST", "/press", pressBody())).toMatchObject({ status: 409, body: { code: "CONSENT_REQUIRED" } });
    expect(await page(staff.token, key, "POST", "/enrol", { photo: SELFIE, descriptor: FACE })).toMatchObject({ status: 409, body: { code: "CONSENT_REQUIRED" } });
    expect((await page(staff.token, key, "POST", "/consent")).status).toBe(200);
    expect(await as((tx) => tx.staffConsent.findFirstOrThrow({ where: { staffMemberId: staff.id }, select: { userAgent: true, textVersion: true } })))
      .toEqual({ userAgent: "staff-phone/1", textVersion: "2026-11-24" });
    expect(await page(staff.token, key, "POST", "/press", pressBody())).toMatchObject({ status: 409, body: { code: "ENROLMENT_REQUIRED" } });
    expect((await page(staff.token, key, "POST", "/enrol", { photo: SELFIE, descriptor: FACE })).status).toBe(200);
    expect((await page(staff.token, key, "POST", "/enrol", { photo: SELFIE, descriptor: FACE })).status).toBe(409);
    expect((await page(staff.token, key, "GET")).body).toMatchObject({ consented: true, enrolled: true, descriptor: expect.any(Array) });
  });

  test.each([
    ["location permission refused", { location: { kind: "REFUSED" } }, "PRESS_LOCATION_REFUSED", "LOCATION_REFUSED"],
    ["location unavailable", { location: { kind: "UNAVAILABLE" } }, "PRESS_LOCATION_UNAVAILABLE", "LOCATION_UNAVAILABLE"],
    ["a position less accurate than the radius", { location: { ...INSIDE, accuracyM: 900 } }, "PRESS_LOCATION_INACCURATE", "LOCATION_INACCURATE"],
    ["outside the radius", { location: { kind: "POSITION", latitude: 30.0534, longitude: 31.2357, accuracyM: 20 } }, "PRESS_OUTSIDE_RADIUS", "OUTSIDE_RADIUS"],
    ["camera refused", { camera: "REFUSED", selfie: null, face: { found: false } }, "PRESS_CAMERA_REFUSED", "CAMERA_REFUSED"],
    ["no face found", { face: { found: false } }, "PRESS_NO_FACE", "NO_FACE"],
  ])("a press with %s is refused with that reason, recorded, and writes nothing", async (_name, change, code, reason) => {
    const staff = await ready();
    const refused = await page(staff.token, staff.key, "POST", "/press", pressBody(change));
    expect(refused).toMatchObject({ status: 422, body: { code } });
    if (code === "PRESS_OUTSIDE_RADIUS") expect((refused.body["params"] as { actual: number }).actual).toBeGreaterThan(900);
    expect(await refusals(staff.id)).toEqual([reason]);
    expect(await as((tx) => tx.attendanceSession.count({ where: { staffMemberId: staff.id } }))).toBe(0);
  });

  test("a branch with no point and no map coordinates refuses every press, saying so", async () => {
    const bare = randomUUID();
    await as((tx) => tx.branch.create({ data: injected({ id: bare, name: "Bare", address: "x", phone: "+201000000003", receiptPrefix: "Z", invoicePrefix: "Z" }) }));
    const staff = await staffWithLink(bare);
    const key = device();
    await page(staff.token, key, "POST", "/consent");
    await page(staff.token, key, "POST", "/enrol", { photo: SELFIE, descriptor: FACE });
    expect(await page(staff.token, key, "POST", "/press", pressBody())).toMatchObject({ status: 422, body: { code: "PRESS_NO_POINT" } });
  });

  test("a mismatched face is recorded and flagged, never refused; the selfie is the admin's to see; check-out closes it", async () => {
    const staff = await ready();
    expect(await page(staff.token, staff.key, "POST", "/press", pressBody({ face: { found: true, distance: 0.82 } })))
      .toMatchObject({ status: 200, body: { direction: "IN", faceMatch: "MISMATCH" } });
    expect((await page(staff.token, staff.key, "POST", "/press", pressBody())).body).toMatchObject({ code: "ALREADY_IN_THAT_STATE" });
    expect(await page(staff.token, staff.key, "POST", "/press", pressBody({ direction: "OUT" }))).toMatchObject({ status: 200, body: { direction: "OUT", faceMatch: "MATCHED" } });
    const session = await as((tx) => tx.attendanceSession.findFirstOrThrow({ where: { staffMemberId: staff.id } }));
    expect(session).toMatchObject({ inMode: "LINK", inFaceMatch: "MISMATCH", outFaceMatch: "MATCHED", inUserAgent: "staff-phone/1" });
    expect(existsSync(join(storageRoot, session.inSelfieKey!))).toBe(true);
    expect(await admin("GET", `/attendance/sessions/${session.id}/selfie/in`)).toMatchObject({ status: 200, type: "image/jpeg" });
    expect((await admin("GET", `/attendance/sessions/${session.id}/selfie/in`, undefined, "desk")).status).toBe(403);
    expect(await refusals(staff.id)).toEqual([]);
  });

  test("a request goes in with its date and note and shows on the page as pending; a late arrival needs its time", async () => {
    const staff = await ready();
    expect((await page(staff.token, staff.key, "POST", "/requests", { kind: "LEAVE", clinicDate: "2026-12-03", note: "عائلي" })).status).toBe(201);
    expect(await page(staff.token, staff.key, "POST", "/requests", { kind: "LATE", clinicDate: "2026-12-04" })).toMatchObject({ status: 422, body: { code: "INVALID_FIELD" } });
    expect((await page(staff.token, staff.key, "GET")).body["requests"]).toEqual([expect.objectContaining({ kind: "LEAVE", clinicDate: "2026-12-03", status: "PENDING" })]);
  });

  test("a deactivated staff member's link is refused", async () => {
    const staff = await ready();
    await admin("PATCH", `/attendance/staff/${staff.id}`, { active: false });
    expect(await page(staff.token, staff.key, "GET")).toMatchObject({ status: 404, body: { code: "STAFF_LINK_INVALID" } });
  });

  test("positions and selfies before the cutoff are cleared as the system actor, the files removed, the face flag kept (§9)", async () => {
    const staff = await ready();
    await page(staff.token, staff.key, "POST", "/press", pressBody({ face: { found: true, distance: 0.9 } }));
    const session = await as((tx) => tx.attendanceSession.findFirstOrThrow({ where: { staffMemberId: staff.id } }));
    const result = await clearPositionsBefore(new Date(session.checkedInAt.getTime() + 1000), new LocalFilesystemStorageProvider(storageRoot));
    expect(result.failed).toEqual([]);
    expect(existsSync(join(storageRoot, session.inSelfieKey!))).toBe(false);
    expect(await as((tx) => tx.attendanceSession.findUniqueOrThrow({ where: { id: session.id }, select: { inLatitude: true, inSelfieKey: true, inFaceMatch: true } })))
      .toEqual({ inLatitude: null, inSelfieKey: null, inFaceMatch: "MISMATCH" });
    const audit = await observer.query<{ system: boolean }>("SELECT actor_user_id = system_actor_id() AS system FROM audit_logs WHERE entity_id = $1 AND action = 'UPDATE'", [session.id]);
    expect(audit.rows).toEqual([{ system: true }]);
  });

  test("the link is rate-limited, and a throttled request is recorded like a throttled sign-in", async () => {
    const staff = await staffWithLink();
    const key = device();
    let last = 0;
    for (let i = 0; i < 32; i++) last = (await page(staff.token, key, "GET")).status;
    expect(last).toBe(429);
    expect(await refusals(staff.id)).toContain("THROTTLED");
  });
});
