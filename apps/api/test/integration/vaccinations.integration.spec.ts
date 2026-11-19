// CHARTS-DESIGN V (§5, §8): entries cannot be updated or deleted; reception reads and is refused at the route when it writes; an optional
// row is never overdue; a VACCINE_DUE reminder waits, unsent, while no template is configured, and a changed date or a given dose retires it.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { VaccinationsController } from "../../src/modules/vaccinations/vaccinations.controller.ts";
import { sendIntent, type OutboundDeps } from "../../src/modules/whatsapp/outbound-messages.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({ controllers: [VaccinationsController], providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }] })
class VaccinationsTestModule {}

type Row = { doseKey: string; kind: string; overdue: boolean; current: { given: boolean; nextDoseOn: string | null; recordedBy: string } | null; trail: Array<{ reason: string | null }> };
type Record_ = { rows: Row[]; overdueCount: number };

describe("charts V: the vaccination record", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let doctorToken = "";
  let receptionToken = "";
  const sends: unknown[] = [];
  const deps: OutboundDeps = {
    sendTemplate: async (...args) => { sends.push(args); return { externalMessageId: "x" }; },
    sendText: async (...args) => { sends.push(args); return { externalMessageId: "x" }; },
  };
  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (method: string, path: string, body?: unknown, token = doctorToken) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as unknown };
  };
  const base = () => `/patients/${clinic.patientId}/vaccinations`;
  const save = (input: Record<string, unknown>, token = doctorToken) =>
    call("POST", `${base()}/entries`, { dueOn: null, given: false, givenOn: null, givenAt: null, nextDoseOn: null, ...input }, token);
  const intents = () => inClinic((tx) => tx.outboundMessageIntent.findMany({ where: { patientId: clinic.patientId, kind: "VACCINE_DUE" }, orderBy: { createdAt: "asc" } }));

  beforeAll(async () => {
    delete process.env["WHATSAPP_VACCINE_DUE_TEMPLATE"];
    clinic = await seedClinic();
    await inClinic(async (tx) => {
      await tx.patient.update({ where: { id: clinic.patientId }, data: { dateOfBirth: new Date("2025-09-14T00:00:00Z") } });
      await tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code: "PAEDIATRICS", position: 1 }) });
      await tx.consent.create({
        data: injected({ id: randomUUID(), patientId: clinic.patientId, purpose: "WHATSAPP_COMMS", granted: true, grantedAt: new Date(), capturedByUserId: clinic.userId, source: "WHATSAPP_CHAT", evidence: {} }),
      });
    });
    doctorToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    receptionToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "RECEPTIONIST" });
    app = await NestFactory.create<NestExpressApplication>(VaccinationsTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("reception sees no clinical record, this one included (ruled 2026-11-18): refused reading and writing; the paediatrician reads it", async () => {
    expect((await call("GET", base(), undefined, receptionToken)).status).toBe(403);
    expect((await save({ doseKey: "OPV_1", given: true, givenOn: "2025-11-14", givenAt: "THIS_CLINIC" }, receptionToken)).status).toBe(403);
    const read = await call("GET", base());
    expect(read.status).toBe(200);
    expect((read.body as Record_).rows.length).toBeGreaterThan(10);
  });

  test("a doctor's save is a new entry, and its next dose becomes a reminder 7 days before at 10:00 in the clinic's zone", async () => {
    const saved = await save({ doseKey: "OPV_1", given: true, givenOn: "2025-11-14", givenAt: "MOH_OFFICE", nextDoseOn: "2026-01-14" });
    expect(saved.status).toBe(201);
    expect((saved.body as Record_).rows.find((row) => row.doseKey === "OPV_1")).toMatchObject({ overdue: false, current: { given: true, nextDoseOn: "2026-01-14" } });
    const [intent] = await intents();
    expect(intent).toMatchObject({ kind: "VACCINE_DUE", appointmentId: null, status: "PENDING", dedupeKey: `vaccine:${clinic.patientId}:OPV_1:2026-01-14` });
    expect(intent?.nextAttemptAt.toISOString()).toBe("2026-01-07T08:00:00.000Z");
  });

  test("entries cannot be updated or deleted, for the application's own role", async () => {
    await expect(inClinic((tx) => tx.vaccinationEntry.updateMany({ where: { patientId: clinic.patientId }, data: { given: false } }))).rejects.toThrow();
    await expect(inClinic((tx) => tx.vaccinationEntry.deleteMany({ where: { patientId: clinic.patientId } }))).rejects.toThrow();
  });

  test("with no template configured the reminder waits: neither sent nor failed, and marked for the console", async () => {
    const [intent] = await intents();
    const outcome = await sendIntent(intent!.id, clinic.tenantId, new Date("2026-01-07T08:01:00Z"), deps);
    expect(outcome).toEqual({ result: "waiting" });
    expect(sends).toHaveLength(0);
    expect(await inClinic((tx) => tx.outboundMessageIntent.findUniqueOrThrow({ where: { id: intent!.id } }))).toMatchObject({ status: "PENDING", lastError: "TEMPLATE_NOT_CONFIGURED" });
  });

  test("a changed next-dose date retires the old reminder; the next dose given skips the new one", async () => {
    await save({ doseKey: "OPV_1", given: true, givenOn: "2025-11-14", givenAt: "MOH_OFFICE", nextDoseOn: "2026-01-20", reason: "Next dose moved" });
    const [old, fresh] = await intents();
    expect(old).toMatchObject({ status: "SKIPPED", skippedReason: "SUPERSEDED" });
    expect(fresh).toMatchObject({ status: "PENDING", dedupeKey: `vaccine:${clinic.patientId}:OPV_1:2026-01-20` });
    await save({ doseKey: "OPV_2", given: true, givenOn: "2026-01-15", givenAt: "THIS_CLINIC" });
    expect(await sendIntent(fresh!.id, clinic.tenantId, new Date("2026-01-13T08:01:00Z"), deps)).toEqual({ result: "skipped", reason: "ALREADY_GIVEN" });
  });

  test("Q5: re-saving a saved dose is a correction and needs a reason, kept in the trail; a first save needs none", async () => {
    expect((await save({ doseKey: "BCG", given: true, givenOn: "2025-10-14", givenAt: "MOH_OFFICE" })).status).toBe(201);
    const refused = await save({ doseKey: "BCG", given: true, givenOn: "2025-10-15", givenAt: "MOH_OFFICE", reason: "  " });
    expect(refused).toMatchObject({ status: 422, body: { code: "CORRECTION_REASON_REQUIRED" } });
    const corrected = (await save({ doseKey: "BCG", given: true, givenOn: "2025-10-15", givenAt: "MOH_OFFICE", reason: "Date misread from the card" })).body as Record_;
    expect(corrected.rows.find((row) => row.doseKey === "BCG")?.trail.map((entry) => entry.reason)).toEqual([null, "Date misread from the card"]);
  });

  test("an optional row is never overdue; an unknown dose and a nameless other vaccine are refused", async () => {
    const record = (await save({ doseKey: "opt:PCV_1", dueOn: "2025-11-14" })).body as Record_;
    expect(record.rows.find((row) => row.doseKey === "opt:PCV_1")).toMatchObject({ kind: "OPTIONAL", overdue: false });
    expect(await save({ doseKey: "NOT_A_DOSE" })).toMatchObject({ status: 422, body: { code: "UNKNOWN_VACCINE_DOSE" } });
    expect(await save({ doseKey: `opt:other:${randomUUID()}`, vaccineName: " " })).toMatchObject({ status: 422, body: { code: "VACCINE_NAME_REQUIRED" } });
  });
});
