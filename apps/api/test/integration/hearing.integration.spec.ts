// CHARTS-DESIGN §14 (R4): reception is refused reading and writing; a row comes from the caller's visit in progress; a re-save without a
// reason is refused and a correction is a new entry the audit shows; PTA is computed per ear; the database refuses an off-step threshold.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { HearingController } from "../../src/modules/ent/hearing.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({ controllers: [HearingController], providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }] })
class HearingTestModule {}

const cell = (db: number, extra: Partial<{ masked: boolean; noResponse: boolean }> = {}) => ({ db, masked: false, noResponse: false, ...extra });
const normal = { air: { 250: cell(10), 500: cell(10), 1000: cell(15), 2000: cell(15), 4000: cell(20), 8000: cell(25) }, bone: { 500: cell(5), 1000: cell(10) } };
const sloping = { air: { 250: cell(15), 500: cell(20), 1000: cell(25), 2000: cell(40), 4000: cell(60), 8000: cell(75) }, bone: { 2000: cell(35, { masked: true }) } };
type Row = { visitId: string; current: { ptaRight: { value: number | null; missing: number[] }; ptaLeft: { value: number | null; missing: number[] } }; trail: Array<{ reason: string | null }> };

describe("charts R4: the hearing record", () => {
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
  const base = () => `/patients/${clinic.patientId}/hearing`;
  const save = (body: Record<string, unknown>, token = doctorToken) => call("POST", base(), { audiogram: { right: normal, left: sloping }, ...body }, token);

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
      await tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code: "ENT", position: 1 }) });
    });
    doctorToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    receptionToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "RECEPTIONIST" });
    app = await NestFactory.create<NestExpressApplication>(HearingTestModule, { logger: false });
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
    expect(await call("GET", base(), undefined, receptionToken)).toMatchObject({ status: 403, body: { message: expect.stringContaining("Missing permission: visits.readContent") } });
    expect(await save({ appointmentId }, receptionToken)).toMatchObject({ status: 403, body: { message: expect.stringContaining("Missing permission: visits.write") } });
  });

  test("a row comes only from the caller's visit in progress, with PTA (WHO, 4 frequencies) per ear", async () => {
    expect(await save({ appointmentId: randomUUID() })).toMatchObject({ status: 422, body: { code: "VISIT_NOT_IN_PROGRESS" } });
    const saved = await save({ appointmentId });
    expect(saved.status).toBe(201);
    const row = (saved.body as { rows: Row[] }).rows[0]!;
    expect(row.current.ptaRight).toEqual({ value: 15, missing: [] });
    expect(row.current.ptaLeft).toEqual({ value: 36.3, missing: [] });
  });

  test("every off-range or off-step threshold is reported at once", async () => {
    const refused = await save({ visitId, reason: "x", audiogram: { right: { air: { 1000: cell(-15), 2000: cell(12) } }, left: { bone: { 4000: cell(125) } } } });
    expect(refused).toMatchObject({ status: 422, body: { code: "FIELD_OUT_OF_RANGE", params: { fields: ["right.air.1000", "right.air.2000", "left.bone.4000"] } } });
  });

  test("a re-save without a reason is refused; with one it is a new entry, and the audit shows it with its reason", async () => {
    expect(await save({ appointmentId })).toMatchObject({ status: 422, body: { code: "CORRECTION_REASON_REQUIRED" } });
    const corrected = await save({ visitId, reason: "Repeated with masking", audiogram: { right: normal, left: { ...sloping, air: { ...sloping.air, 4000: cell(110, { noResponse: true }) } } } });
    expect(corrected.status).toBe(201);
    const row = (corrected.body as { rows: Row[] }).rows[0]!;
    expect(row.trail.map((entry) => entry.reason)).toEqual([null, "Repeated with masking"]);
    expect(row.current.ptaLeft).toEqual({ value: null, missing: [4000] });
    const audit = await inClinic((tx) => tx.$queryRaw<Array<{ reason: string | null }>>`
      SELECT new_state->>'reason' AS reason FROM audit_logs WHERE entity_type = 'hearing_entries' AND action = 'CREATE' ORDER BY created_at, id`);
    expect(audit.map((entry) => entry.reason)).toEqual([null, "Repeated with masking"]);
  });

  test("entries cannot be updated or deleted, and the database refuses an off-step threshold itself", async () => {
    await expect(inClinic((tx) => tx.$executeRaw`UPDATE hearing_entries SET reason = 'x'`)).rejects.toThrow();
    await expect(inClinic((tx) => tx.$executeRaw`DELETE FROM hearing_entries`)).rejects.toThrow();
    await expect(inClinic((tx) => tx.hearingEntry.create({ data: injected({
      id: randomUUID(), patientId: clinic.patientId, visitId, audiogram: { right: { air: { 1000: cell(12) } } }, recordedByUserId: clinic.userId,
    }) }))).rejects.toThrow(/hearing_entries_thresholds/);
  });
});
