// LOCAL-ARCHIVE-DESIGN over HTTP: a device registered once, a device attachment recorded from it, a second device seeing the record and not
// the file, reconnection by id and SHA-256, removal by the uploader before completion only, and the admin, desk and owner never reaching a file.
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const key = () => randomBytes(32).toString("base64url");
const sha = () => randomBytes(32).toString("hex");
const MB = 1024 * 1024;

describe("local archive: devices, device attachments, removal, reconnection, and who never reaches a file (LOCAL-ARCHIVE-DESIGN)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  let storageRoot = "";
  let draftVisit = "";
  let completedVisit = "";
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  const as = <T>(work: (tx: TransactionClient) => Promise<T>) => withTenant(clinic.tenantId, actorFor(clinic.userId), work);

  const call = async (who: string, method: string, path: string, body?: unknown, device?: string) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[who]}`, ...(device === undefined ? {} : { "x-archive-device": device }), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, text, body: (text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text) as Record<string, unknown> & unknown[] };
  };
  async function member(name: string, role: MembershipRole): Promise<string> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as((tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }));
    tokens[name] = await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role });
    return userId;
  }
  let slot = 0;
  async function visitOf(status: "DRAFT" | "COMPLETED"): Promise<string> {
    const appointmentId = randomUUID();
    const visitId = randomUUID();
    slot += 1;
    const start = new Date(Date.now() - slot * 60 * 60_000);
    await as(async (tx) => {
      await tx.appointment.create({ data: injected({ id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
        scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION", arrivedAt: start, waitingStartedAt: start,
        consultationStartedAt: start, createdBy: clinic.userId, updatedBy: clinic.userId }) });
      await tx.visit.create({ data: injected({ id: visitId, patientId: clinic.patientId, doctorId: clinic.doctorId, appointmentId, status, createdBy: clinic.userId }) });
    });
    return visitId;
  }
  const file = (overrides: Record<string, unknown> = {}) => ({ id: randomUUID(), category: "IMAGING", fileName: "brain-follow-up.zip", folderName: "2026-11-25 1a2b3c4d",
    path: "NOMED Archive/Clinic (7b0c2f9e)/2026-11-25 1a2b3c4d/brain-follow-up.zip", mimeType: "application/zip", sizeBytes: 600 * MB, sha256: sha(), ...overrides });
  const record = (device: string, overrides: Record<string, unknown> = {}, who = "doctor") => call(who, "POST", `/patients/${clinic.patientId}/archive-entries`, file(overrides), device);
  const entriesOf = async (who: string, device?: string) => (await call(who, "GET", `/patients/${clinic.patientId}/archive-entries`, undefined, device)).body["entries"] as unknown as Record<string, unknown>[];
  const register = (device: string, label: string, who = "doctor") => call(who, "POST", "/archive/devices", { label }, device);
  const cloud = (visitId: string, uploadedByUserId = clinic.userId) => as(async (tx) => {
    const id = randomUUID();
    await tx.attachment.create({ data: injected({ id, patientId: clinic.patientId, visitId, uploadedByUserId, fileName: "lab.pdf", storageKey: `test/${id}`, mimeType: "application/pdf",
      sizeBytes: 1000, category: "LAB", description: null }) });
    return id;
  });
  const auditOf = (table: string, id: string) => as((tx) => tx.auditLog.findMany({ where: { entityType: table, entityId: id, action: "UPDATE" }, select: { actorUserId: true, newState: true } }));

  beforeAll(async () => {
    storageRoot = mkdtempSync(join(tmpdir(), "archive-"));
    process.env["ATTACHMENTS_STORAGE_ROOT"] = storageRoot;
    clinic = await seedClinic();
    other = await seedClinic();
    tokens["doctor"] = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    tokens["otherDoctor"] = await issueAccessToken({ sub: other.userId, membershipId: other.membershipId, tenantId: other.tenantId, role: "DOCTOR" });
    await member("doctor2", "DOCTOR");
    await member("admin", "ADMIN");
    await member("owner", "OWNER");
    await member("desk", "RECEPTIONIST");
    draftVisit = await visitOf("DRAFT");
    completedVisit = await visitOf("COMPLETED");
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await teardownClinic(other);
    for (const userId of users) await deleteTestUser(userId);
    rmSync(storageRoot, { recursive: true, force: true });
  });

  test("a doctor registers this browser once, records a device attachment with its path, and a second device sees the record but not the file", async () => {
    const pc = key();
    const first = await register(pc, " Exam room 2 ");
    expect(first.body).toMatchObject({ label: "Exam room 2" });
    expect((await register(pc, "Renamed")).body).toEqual(first.body);
    const saved = await record(pc);
    expect(saved.status).toBe(201);
    const here = (await entriesOf("doctor", pc)).find((entry) => entry["id"] === saved.body["id"]);
    expect(here).toMatchObject({ deviceLabel: "Exam room 2", onThisDevice: true, mine: true, sizeBytes: 600 * MB, category: "IMAGING",
      path: "NOMED Archive/Clinic (7b0c2f9e)/2026-11-25 1a2b3c4d/brain-follow-up.zip" });
    expect((await entriesOf("doctor", key())).find((entry) => entry["id"] === saved.body["id"])).toMatchObject({ deviceLabel: "Exam room 2", onThisDevice: false });
  });

  test("another doctor of the clinic on the same device may open the entry, as attachments allow", async () => {
    const pc = key();
    await register(pc, "Shared desk PC");
    const saved = await record(pc);
    expect((await entriesOf("doctor2", pc)).find((entry) => entry["id"] === saved.body["id"])).toMatchObject({ onThisDevice: true, mine: false, removable: false });
  });

  test("a device attachment is recorded only from a registered device, above the clinic's size, and once per patient", async () => {
    const pc = key();
    expect((await record(pc)).body).toMatchObject({ code: "NOT_FOUND", params: { resource: "archiveDevice" } });
    await register(pc, "Radiology PC");
    expect((await record(pc, { sizeBytes: 10 * MB })).body).toMatchObject({ code: "INVALID_FIELD" });
    expect((await record(pc, { sizeBytes: 10 * MB + 1 })).status).toBe(201);
    const twice = sha();
    expect((await record(pc, { sha256: twice })).status).toBe(201);
    expect((await record(pc, { sha256: twice })).body).toMatchObject({ code: "ARCHIVE_STUDY_EXISTS" });
    expect((await record(pc, { sha256: "ABC" })).body).toMatchObject({ code: "INVALID_FIELD" });
  });

  test("the admin, the desk and the owner never reach a file: the doctor's routes refuse them, and the summary carries no name, hash or path", async () => {
    const pc = key();
    await register(pc, "Doctor's laptop");
    const secret = file({ fileName: "sentinel-tumour-scan.zip", folderName: "sentinel-folder", path: "NOMED Archive/sentinel-path/sentinel-tumour-scan.zip" });
    expect((await call("doctor", "POST", `/patients/${clinic.patientId}/archive-entries`, secret, pc)).status).toBe(201);
    for (const who of ["admin", "desk", "owner"]) {
      expect((await call(who, "GET", `/patients/${clinic.patientId}/archive-entries`, undefined, pc)).status).toBe(403);
      expect((await record(pc, {}, who)).status).toBe(403);
      expect((await register(key(), "Mine", who)).status).toBe(403);
      expect((await call(who, "POST", `/archive-entries/${secret.id}/remove`)).status).toBe(403);
      expect((await call(who, "POST", "/archive/reconnect", { entries: [{ id: secret.id, sha256: secret.sha256 }] }, key())).status).toBe(403);
      const summary = await call(who, "GET", `/patients/${clinic.patientId}/archive-summary`);
      expect(summary.status).toBe(200);
      expect(summary.body["studies"]).toEqual(expect.arrayContaining([expect.objectContaining({ category: "IMAGING", deviceLabel: "Doctor's laptop" })]));
      for (const leak of ["sentinel-tumour-scan", "sentinel-folder", "sentinel-path", secret.sha256, secret.id]) expect(summary.text).not.toContain(leak);
    }
  });

  test("before completion the uploader removes a cloud or device attachment; it is kept as removed with who and when, listed to no one, and audited", async () => {
    const pc = key();
    await register(pc, "Removal PC");
    const device = await record(pc, { visitId: draftVisit });
    const deviceId = String(device.body["id"]);
    const cloudId = await cloud(draftVisit);
    expect((await entriesOf("doctor", pc)).find((e) => e["id"] === deviceId)).toMatchObject({ removable: true });
    const listed = (await call("doctor", "GET", `/patients/${clinic.patientId}/attachments`)).body as unknown as Record<string, unknown>[];
    expect(listed.find((a) => a["id"] === cloudId)).toMatchObject({ removable: true });

    expect((await call("doctor2", "POST", `/archive-entries/${deviceId}/remove`)).body).toMatchObject({ code: "NOT_PERMITTED" });
    expect((await call("doctor2", "POST", `/attachments/${cloudId}/remove`)).body).toMatchObject({ code: "NOT_PERMITTED" });
    expect((await call("doctor", "POST", `/archive-entries/${deviceId}/remove`)).status).toBe(200);
    expect((await call("doctor", "POST", `/attachments/${cloudId}/remove`)).status).toBe(200);
    expect((await call("doctor", "POST", `/attachments/${cloudId}/remove`)).body).toMatchObject({ code: "ALREADY_IN_THAT_STATE" });

    expect((await entriesOf("doctor", pc)).some((e) => e["id"] === deviceId)).toBe(false);
    const after = (await call("doctor", "GET", `/patients/${clinic.patientId}/attachments`)).body as unknown as Record<string, unknown>[];
    expect(after.some((a) => a["id"] === cloudId)).toBe(false);
    const kept = await as((tx) => tx.attachment.findUniqueOrThrow({ where: { id: cloudId }, select: { removedAt: true, removedByUserId: true, storageKey: true } }));
    expect(kept).toMatchObject({ removedByUserId: clinic.userId, storageKey: `test/${cloudId}` });
    expect(kept.removedAt).not.toBeNull();
    for (const [table, id] of [["attachments", cloudId], ["archive_entries", deviceId]] as const) {
      const rows = await auditOf(table, id);
      expect(rows.some((row) => row.actorUserId === clinic.userId && (row.newState as Record<string, unknown>)["removed_by_user_id"] === clinic.userId)).toBe(true);
    }
  });

  test("after completion nothing can be removed, by the route or by a direct write", async () => {
    const pc = key();
    await register(pc, "Completed PC");
    const device = await record(pc, { visitId: completedVisit });
    const cloudId = await cloud(completedVisit);
    expect((await entriesOf("doctor", pc)).find((e) => e["id"] === device.body["id"])).toMatchObject({ removable: false });
    expect((await call("doctor", "POST", `/archive-entries/${String(device.body["id"])}/remove`)).body).toMatchObject({ code: "ALREADY_COMPLETED" });
    expect((await call("doctor", "POST", `/attachments/${cloudId}/remove`)).body).toMatchObject({ code: "ALREADY_COMPLETED" });
    await expect(as((tx) => tx.attachment.update({ where: { id: cloudId }, data: { removedAt: new Date(), removedByUserId: clinic.userId } }))).rejects.toThrow(/attachment_removed_before_completion|not yet completed/);
    const draftCloud = await cloud(draftVisit);
    const someone = await createTestUser();
    users.push(someone);
    await expect(as((tx) => tx.attachment.update({ where: { id: draftCloud }, data: { removedAt: new Date(), removedByUserId: someone } }))).rejects.toThrow(/attachment_removed_by_uploader|only the doctor/);
  });

  test("re-choosing the folder after site data is cleared moves the device to the new key, matched by id and hash", async () => {
    const before = key();
    await register(before, "Old browser");
    const a = await record(before);
    const b = await record(before);
    const shaOf = async (id: unknown) => (await as((tx) => tx.archiveEntry.findUniqueOrThrow({ where: { id: String(id) }, select: { sha256: true } }))).sha256;
    const after = key();
    expect((await call("doctor", "POST", "/archive/reconnect", { entries: [{ id: a.body["id"], sha256: sha() }] }, after)).body).toEqual({ reconnected: 0, label: null });
    const right = await call("doctor", "POST", "/archive/reconnect", { entries: [{ id: a.body["id"], sha256: await shaOf(a.body["id"]) }, { id: b.body["id"], sha256: await shaOf(b.body["id"]) }] }, after);
    expect(right.body).toEqual({ reconnected: 2, label: "Old browser" });
    expect((await entriesOf("doctor", after)).find((e) => e["id"] === a.body["id"])).toMatchObject({ onThisDevice: true, deviceLabel: "Old browser" });
    expect((await entriesOf("doctor", before)).find((e) => e["id"] === a.body["id"])).toMatchObject({ onThisDevice: false });
    const busy = key();
    await register(busy, "Busy browser");
    await record(busy);
    expect((await call("doctor", "POST", "/archive/reconnect", { entries: [{ id: a.body["id"], sha256: await shaOf(a.body["id"]) }] }, busy)).body).toMatchObject({ code: "ARCHIVE_DEVICE_IN_USE" });
  });

  test("an entry's facts never change once written", async () => {
    const pc = key();
    await register(pc, "Frozen PC");
    const id = String((await record(pc)).body["id"]);
    await expect(as((tx) => tx.archiveEntry.update({ where: { id }, data: { sha256: sha() } }))).rejects.toThrow(/archive_entries_frozen|only the removal/);
  });

  test("the clinic's size is set between 1 MB and the attachment cap, and the devices list carries label, count and last seen, never a file", async () => {
    expect((await call("admin", "GET", "/archive/settings")).body).toMatchObject({ thresholdBytes: 10 * MB, capBytes: 10 * MB });
    expect((await call("admin", "PUT", "/archive/settings", { thresholdBytes: 10 * MB + 1 })).body).toMatchObject({ code: "INVALID_FIELD" });
    expect((await call("admin", "PUT", "/archive/settings", { thresholdBytes: MB - 1 })).body).toMatchObject({ code: "INVALID_FIELD" });
    expect((await call("owner", "PUT", "/archive/settings", { thresholdBytes: 5 * MB })).body).toMatchObject({ thresholdBytes: 5 * MB });
    expect((await call("desk", "GET", "/archive/settings")).status).toBe(403);
    expect((await call("doctor", "GET", "/archive/settings")).status).toBe(403);
    const devices = (await call("admin", "GET", "/archive/settings")).body["devices"] as unknown as Record<string, unknown>[];
    for (const device of devices) expect(Object.keys(device).sort()).toEqual(["entryCount", "id", "label", "lastSeenAt", "retired"]);
    expect(devices.find((device) => device["label"] === "Exam room 2")).toMatchObject({ entryCount: 1, retired: false });
    await call("owner", "PUT", "/archive/settings", { thresholdBytes: 10 * MB });
  });

  test("another clinic's doctor finds neither the patient nor the entries", async () => {
    const pc = key();
    await register(pc, "Ours");
    const saved = await record(pc);
    expect((await call("otherDoctor", "GET", `/patients/${clinic.patientId}/archive-entries`, undefined, pc)).status).toBe(404);
    expect((await call("otherDoctor", "POST", `/archive-entries/${String(saved.body["id"])}/remove`)).status).toBe(404);
    expect((await call("otherDoctor", "GET", `/patients/${clinic.patientId}/archive-summary`)).status).toBe(404);
  });
});
