// CHARTS-DESIGN §12 (R2): reception is refused reading as well as writing; a row comes from the caller's visit in progress; a re-save without
// a reason is refused and a correction is a new entry the audit shows; an axis without a cylinder is refused; entries are append-only.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { EyeController } from "../../src/modules/ophthalmology/eye.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({ controllers: [EyeController], providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }] })
class EyeTestModule {}

type Side = { vaUnaided: string | null; iop: number | null; sphere: number | null; cylinder: number | null; axis: number | null };
type Record_ = { rows: Array<{ visitId: string; current: { od: Side; os: Side }; trail: Array<{ reason: string | null }> }>; currentVisit: { visitId: string } | null };

describe("charts R2: the eye record", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let doctorToken = "";
  let receptionToken = "";
  let appointmentId = "";
  let visitId = "";
  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (method: string, path: string, body?: unknown, token = doctorToken) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as unknown };
  };
  const base = () => `/patients/${clinic.patientId}/eyes`;
  const eye = (patch: Partial<Side> & { add?: number | null } = {}) => ({ vaUnaided: "6/12", vaCorrected: "6/6", vaPinhole: null, iop: 15, sphere: -2.5, cylinder: -0.5, axis: 180, add: null, ...patch });
  const save = (body: Record<string, unknown>, token = doctorToken) => call("POST", base(), { od: eye(), os: eye({ iop: 16 }), ...body }, token);

  beforeAll(async () => {
    clinic = await seedClinic();
    appointmentId = randomUUID();
    visitId = randomUUID();
    const start = new Date("2026-06-07T08:00:00Z");
    await inClinic(async (tx) => {
      await tx.appointment.create({
        data: injected({
          id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
          scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION",
          arrivedAt: start, waitingStartedAt: start, consultationStartedAt: start, createdBy: clinic.userId, updatedBy: clinic.userId,
        }),
      });
      await tx.visit.create({ data: injected({ id: visitId, patientId: clinic.patientId, doctorId: clinic.doctorId, appointmentId, status: "DRAFT", createdBy: clinic.userId }) });
      await tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code: "OPHTHALMOLOGY", position: 1 }) });
    });
    doctorToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    receptionToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "RECEPTIONIST" });
    app = await NestFactory.create<NestExpressApplication>(EyeTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("reception is refused at the route, reading as well as writing", async () => {
    expect((await call("GET", base(), undefined, receptionToken)).status).toBe(403);
    expect((await save({ appointmentId }, receptionToken)).status).toBe(403);
  });

  test("a row comes only from the caller's visit in progress", async () => {
    expect(await save({ appointmentId: randomUUID() })).toMatchObject({ status: 422, body: { code: "VISIT_NOT_IN_PROGRESS" } });
    const saved = await save({ appointmentId });
    expect(saved.status).toBe(201);
    expect((saved.body as Record_).rows[0]).toMatchObject({ visitId, current: { od: { vaUnaided: "6/12", iop: 15, sphere: -2.5, axis: 180 }, os: { iop: 16 } } });
  });

  test("an axis with no cylinder, or a cylinder with no axis, is refused by the API and by the database", async () => {
    const range = (...fields: string[]) => ({ status: 422, body: { code: "FIELD_OUT_OF_RANGE", params: { fields } } });
    expect(await save({ visitId, od: eye({ cylinder: 0, axis: 90 }), reason: "x" })).toMatchObject(range("od.axis"));
    expect(await save({ visitId, os: eye({ axis: null }), reason: "x" })).toMatchObject(range("os.axis"));
    expect(await save({ visitId, od: eye({ sphere: -2.3 }), reason: "x" })).toMatchObject(range("od.sphere"));
    await expect(inClinic((tx) => tx.eyeExamEntry.create({
      data: injected({ id: randomUUID(), patientId: clinic.patientId, visitId, rightCylinder: -0.5, rightAxis: null, recordedByUserId: clinic.userId }),
    }))).rejects.toThrow();
  });

  test("the near ADD is refused when negative or zero, by the API and by the database (+0.25 to +4.00)", async () => {
    expect(await save({ visitId, os: eye({ add: -0.75 }), reason: "x" })).toMatchObject({ status: 422, body: { code: "FIELD_OUT_OF_RANGE", params: { fields: ["os.add"] } } });
    expect(await save({ visitId, od: eye({ add: 0 }), reason: "x" })).toMatchObject({ status: 422, body: { code: "FIELD_OUT_OF_RANGE", params: { fields: ["od.add"] } } });
    await expect(inClinic((tx) => tx.eyeExamEntry.create({
      data: injected({ id: randomUUID(), patientId: clinic.patientId, visitId, leftAdd: -0.75, recordedByUserId: clinic.userId }),
    }))).rejects.toThrow();
  });

  test("a re-save without a reason is refused; with one it is a new entry, and the audit shows it with its reason", async () => {
    expect(await save({ appointmentId })).toMatchObject({ status: 422, body: { code: "CORRECTION_REASON_REQUIRED" } });
    const corrected = await save({ visitId, od: eye({ sphere: -2.75 }), reason: "Retinoscopy repeated" });
    expect(corrected.status).toBe(201);
    const row = (corrected.body as Record_).rows[0]!;
    expect(row.current.od.sphere).toBe(-2.75);
    expect(row.trail.map((entry) => entry.reason)).toEqual([null, "Retinoscopy repeated"]);
    const audit = await inClinic((tx) => tx.$queryRaw<Array<{ reason: string | null }>>`
      SELECT new_state->>'reason' AS reason FROM audit_logs WHERE entity_type = 'eye_exam_entries' AND action = 'CREATE' ORDER BY created_at, id`);
    expect(audit.map((entry) => entry.reason)).toEqual([null, "Retinoscopy repeated"]);
  });

  test("entries cannot be updated or deleted, for the application's own role", async () => {
    await expect(inClinic((tx) => tx.eyeExamEntry.updateMany({ where: { patientId: clinic.patientId }, data: { reason: "x" } }))).rejects.toThrow();
    await expect(inClinic((tx) => tx.eyeExamEntry.deleteMany({ where: { patientId: clinic.patientId } }))).rejects.toThrow();
  });

  test("PD is one binocular distance of 40-80 mm with an optional near PD; a per-eye 31 is refused, by the API and the database", async () => {
    expect(await save({ visitId, pd: 31, reason: "x" })).toMatchObject({ status: 422, body: { code: "FIELD_OUT_OF_RANGE", params: { fields: ["pd"] } } });
    expect(await save({ visitId, pd: 64, nearPd: 30, reason: "x" })).toMatchObject({ status: 422, body: { code: "FIELD_OUT_OF_RANGE", params: { fields: ["nearPd"] } } });
    expect(await save({ visitId, pd: 30, os: eye({ add: -0.75 }), reason: "x" }))
      .toMatchObject({ status: 422, body: { code: "FIELD_OUT_OF_RANGE", params: { fields: ["os.add", "pd"] } } });
    const saved = await save({ visitId, pd: 64, nearPd: 61, reason: "Binocular PD" });
    expect((saved.body as { rows: Array<{ current: { pd: number; nearPd: number } }> }).rows[0]?.current).toMatchObject({ pd: 64, nearPd: 61 });
    await expect(inClinic((tx) => tx.eyeExamEntry.create({
      data: injected({ id: randomUUID(), patientId: clinic.patientId, visitId, pdMm: 31, recordedByUserId: clinic.userId }),
    }))).rejects.toThrow();
  });
});
