// CHARTS-DESIGN §11 (R1): reception is refused reading as well as writing; a re-save without a reason is refused and a correction is a new
// entry the audit shows; entries cannot be updated or deleted; rows come from the caller's visit in progress; a closed pregnancy takes none.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { PregnancyController } from "../../src/modules/obstetrics/pregnancy.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({ controllers: [PregnancyController], providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }] })
class PregnancyTestModule {}

type Row = { visitId: string; gestationalAge: { weeks: number; days: number }; vitals: { weightKg: number | null }; current: { fundalHeightCm: number | null }; trail: Array<{ reason: string | null }> };
type Episode = { episodeId: string; current: { edd: string; closed: boolean; dating: string }; rows: Row[]; advice: { supportsRedating: boolean } | null };
type Record_ = { episodes: Episode[]; currentVisit: { visitId: string } | null };

describe("charts R1: the pregnancy record", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let doctorToken = "";
  let receptionToken = "";
  let eyeDoctorUser = "";
  let eyeDoctorToken = "";
  let appointmentId = "";
  let visitId = "";
  let episodeId = "";
  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (method: string, path: string, body?: unknown, token = doctorToken) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as unknown };
  };
  const base = () => `/patients/${clinic.patientId}/pregnancy`;
  const open = (input: Record<string, unknown> = {}, token = doctorToken) =>
    call("POST", `${base()}/episodes`, { dating: "LMP", lmp: "2026-03-01", gravida: 2, para: 1, abortions: 0, ...input }, token);
  const row = (input: Record<string, unknown>, token = doctorToken) => call("POST", `${base()}/antenatal`, { episodeId, ...input }, token);

  beforeAll(async () => {
    clinic = await seedClinic();
    appointmentId = randomUUID();
    visitId = randomUUID();
    const start = new Date("2026-06-07T08:00:00Z");
    await inClinic(async (tx) => {
      await tx.patient.update({ where: { id: clinic.patientId }, data: { gender: "FEMALE" } });
      await tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code: "OBGYN", position: 1 }) });
      await tx.appointment.create({
        data: injected({
          id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
          scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION",
          arrivedAt: start, waitingStartedAt: start, consultationStartedAt: start, createdBy: clinic.userId, updatedBy: clinic.userId,
        }),
      });
      await tx.visit.create({ data: injected({ id: visitId, patientId: clinic.patientId, doctorId: clinic.doctorId, appointmentId, status: "DRAFT", vitals: { weightKg: 68.5, systolic: 112 }, createdBy: clinic.userId }) });
    });
    doctorToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    receptionToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "RECEPTIONIST" });
    eyeDoctorUser = await createTestUser();
    const eyeMembership = randomUUID();
    await inClinic(async (tx) => {
      await tx.membership.create({ data: injected({ id: eyeMembership, userId: eyeDoctorUser, role: "DOCTOR", status: "ACTIVE" }) });
      const eyeDoctor = randomUUID();
      await tx.doctor.create({ data: injected({ id: eyeDoctor, membershipId: eyeMembership, title: "Dr.", specialty: "Ophthalmology", licenseNumber: `L-${randomUUID().slice(0, 8)}` }) });
      await tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: eyeDoctor, code: "OPHTHALMOLOGY", position: 1 }) });
    });
    eyeDoctorToken = await issueAccessToken({ sub: eyeDoctorUser, membershipId: eyeMembership, tenantId: clinic.tenantId, role: "DOCTOR" });
    app = await NestFactory.create<NestExpressApplication>(PregnancyTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await deleteTestUser(eyeDoctorUser);
    await prisma.$disconnect();
  });

  test("§11.0: an ophthalmologist is refused the pregnancy record by URL, reading and writing, as a doctor of another specialty", async () => {
    expect(await call("GET", base(), undefined, eyeDoctorToken)).toMatchObject({ status: 403, body: { code: "RECORD_NOT_YOUR_SPECIALTY" } });
    expect(await open({}, eyeDoctorToken)).toMatchObject({ status: 403, body: { code: "RECORD_NOT_YOUR_SPECIALTY" } });
  });

  test("reception is refused at the route, reading as well as writing", async () => {
    expect((await call("GET", base(), undefined, receptionToken)).status).toBe(403);
    expect((await open({}, receptionToken)).status).toBe(403);
    expect((await call("POST", `${base()}/antenatal`, { episodeId: randomUUID(), appointmentId }, receptionToken)).status).toBe(403);
  });

  test("a pregnancy opens with its EDD at LMP + 280 days, and a second open one is refused", async () => {
    const opened = await open();
    expect(opened.status).toBe(201);
    const [episode] = (opened.body as Record_).episodes;
    expect(episode?.current).toMatchObject({ edd: "2026-12-06", closed: false, dating: "LMP" });
    episodeId = episode!.episodeId;
    expect(await open()).toMatchObject({ status: 422, body: { code: "PREGNANCY_ALREADY_OPEN" } });
  });

  test("a row comes only from the caller's visit in progress, with its gestational week computed and its weight read from the visit's vitals", async () => {
    expect(await row({ appointmentId: randomUUID(), fundalHeightCm: 12 })).toMatchObject({ status: 422, body: { code: "VISIT_NOT_IN_PROGRESS" } });
    const saved = await row({ appointmentId, fundalHeightCm: 12, fetalHeartBpm: 150 });
    expect(saved.status).toBe(201);
    const [first] = (saved.body as Record_).episodes[0]!.rows;
    expect(first).toMatchObject({ visitId, gestationalAge: { weeks: 14, days: 0 }, vitals: { weightKg: 68.5 }, current: { fundalHeightCm: 12 } });
    expect((await call("GET", `${base()}?appointmentId=${appointmentId}`)).body).toMatchObject({ currentVisit: { visitId } });
  });

  test("a re-save without a reason is refused; with one it is a new entry, and the audit shows it with its reason", async () => {
    expect(await row({ appointmentId, fundalHeightCm: 13 })).toMatchObject({ status: 422, body: { code: "CORRECTION_REASON_REQUIRED" } });
    const corrected = await row({ visitId, fundalHeightCm: 13, reason: "Remeasured" });
    expect(corrected.status).toBe(201);
    const shown = (corrected.body as Record_).episodes[0]!.rows[0]!;
    expect(shown.current.fundalHeightCm).toBe(13);
    expect(shown.trail.map((entry) => entry.reason)).toEqual([null, "Remeasured"]);
    const audit = await inClinic((tx) => tx.$queryRaw<Array<{ reason: string | null }>>`
      SELECT new_state->>'reason' AS reason FROM audit_logs WHERE entity_type = 'antenatal_entries' AND action = 'CREATE' ORDER BY created_at, id`);
    expect(audit.map((entry) => entry.reason)).toEqual([null, "Remeasured"]);
  });

  test("entries cannot be updated or deleted, for the application's own role", async () => {
    await expect(inClinic((tx) => tx.antenatalEntry.updateMany({ where: { patientId: clinic.patientId }, data: { notes: "x" } }))).rejects.toThrow();
    await expect(inClinic((tx) => tx.pregnancyEpisodeEntry.deleteMany({ where: { patientId: clinic.patientId } }))).rejects.toThrow();
  });

  test("an ultrasound redating keeps the LMP's EDD beside it and advises without deciding; a change needs a reason", async () => {
    const body = { episodeId, dating: "ULTRASOUND", lmp: "2026-03-01", scanDate: "2026-05-17", scanGestationalDays: 9 * 7, gravida: 2, para: 1, abortions: 0 };
    expect(await call("POST", `${base()}/episodes`, body)).toMatchObject({ status: 422, body: { code: "CORRECTION_REASON_REQUIRED" } });
    const redated = await call("POST", `${base()}/episodes`, { ...body, reason: "Dating scan" });
    expect((redated.body as Record_).episodes[0]).toMatchObject({ current: { edd: "2026-12-20", dating: "ULTRASOUND" }, advice: { supportsRedating: true } });
  });

  test("a closed pregnancy takes no new row; the record has no patient rule, so the obstetrician reads it whatever the patient's sex", async () => {
    const closed = await call("POST", `${base()}/episodes`, {
      episodeId, dating: "LMP", lmp: "2026-03-01", gravida: 2, para: 1, abortions: 0, closed: true, outcome: "MISCARRIAGE", outcomeOn: "2026-06-08", reason: "Lost at 14 weeks",
    });
    expect(closed.status).toBe(201);
    const secondVisit = randomUUID();
    await inClinic((tx) => tx.visit.create({ data: injected({ id: secondVisit, patientId: clinic.patientId, doctorId: clinic.doctorId, appointmentId, status: "DRAFT", createdBy: clinic.userId }) }));
    await inClinic((tx) => tx.visit.update({ where: { id: visitId }, data: { status: "COMPLETED", completedAt: new Date() } }));
    expect(await row({ appointmentId, fundalHeightCm: 14 })).toMatchObject({ status: 422, body: { code: "PREGNANCY_CLOSED" } });
    await inClinic((tx) => tx.patient.update({ where: { id: clinic.patientId }, data: { gender: "MALE" } }));
    expect((await call("GET", base())).status).toBe(200);
  });
});
