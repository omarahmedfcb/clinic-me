// QA 2026-11-28 B4: a new prescription line needs its dose, frequency and duration with units; a line from before keeps reading as written.
import { randomUUID } from "node:crypto";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { AddressInfo } from "node:net";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { ClinicalController } from "../../src/modules/clinical/clinical.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  controllers: [ClinicalController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class DoseTestModule {}

const COMPLETE = {
  medicationName: "AMOXICID 500 MG 12 CAPS.",
  dose: "1", doseUnit: "CAPSULE",
  frequency: "3", frequencyUnit: "PER_DAY",
  duration: "7", durationUnit: "DAYS",
};

describe("a prescription line names its dose, frequency and duration", () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let clinic: ClinicFixture;
  let token = "";
  let appointmentId = "";
  let visitId = "";

  const save = (items: unknown[]): Promise<Response> =>
    fetch(`${baseUrl}/appointments/${appointmentId}/visit/${visitId}/prescription`, {
      method: "PUT",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ items }),
    });

  const storedLines = () =>
    withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.prescriptionItem.findMany({ where: { prescription: { visitId } }, select: { dose: true, doseUnit: true } }),
    );

  beforeAll(async () => {
    clinic = await seedClinic();
    token = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    app = await NestFactory.create<NestExpressApplication>(DoseTestModule, { logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;

    appointmentId = randomUUID();
    const start = new Date(Date.now() - 3 * 60 * 60_000);
    await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.appointment.create({
        data: injected({
          id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
          scheduledStart: start, scheduledEnd: new Date(start.getTime() + 30 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION",
          arrivedAt: start, waitingStartedAt: start, consultationStartedAt: start, createdBy: clinic.userId, updatedBy: clinic.userId, allowOverlap: true,
        }),
      }),
    );
    const opened = await fetch(`${baseUrl}/appointments/${appointmentId}/visit/draft`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
    visitId = ((await opened.json()) as { id: string }).id;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("the QA pass's line, a drug with nothing else, is refused by name and saves nothing", async () => {
    const refused = await save([{ medicationName: COMPLETE.medicationName, dose: "", frequency: "", duration: "" }]);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ code: "PRESCRIPTION_DOSE_REQUIRED", params: { line: 1, fields: ["dose", "frequency", "duration"] } });
    expect(await storedLines()).toEqual([]);
  });

  test("bare numbers without units are refused too, naming the line that lacks them", async () => {
    const refused = await save([COMPLETE, { medicationName: "Paracetamol", dose: "1", frequency: "3", duration: "7" }]);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ code: "PRESCRIPTION_DOSE_REQUIRED", params: { line: 2, fields: ["dose", "frequency", "duration"] } });
  });

  test("a complete line saves, and reads back with its units; as-needed and ongoing take no number", async () => {
    const saved = await save([COMPLETE, { medicationName: "Paracetamol", dose: "0.5", doseUnit: "TABLET", frequency: "", frequencyUnit: "AS_NEEDED", duration: "", durationUnit: "ONGOING" }]);
    expect(saved.status).toBe(200);
    expect(((await saved.json()) as { items: unknown[] }).items).toMatchObject([
      { dose: "1", doseUnit: "CAPSULE", frequency: "3", frequencyUnit: "PER_DAY", duration: "7", durationUnit: "DAYS" },
      { dose: "0.5", doseUnit: "TABLET", frequency: "", frequencyUnit: "AS_NEEDED", duration: "", durationUnit: "ONGOING" },
    ]);
  });

  test("the database refuses a unit without its number, whatever writes the row", async () => {
    const prescription = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.prescription.findFirstOrThrow({ where: { visitId }, select: { id: true } }));
    const write = withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.prescriptionItem.create({
        data: injected({ id: randomUUID(), prescriptionId: prescription.id, medicationName: "x", dose: "", frequency: "3", duration: "7", doseUnit: "TABLET", frequencyUnit: "PER_DAY", durationUnit: "DAYS", sortOrder: 9 }),
      }),
    );
    await expect(write).rejects.toThrow(/prescription_items_dose_unit/);
  });

  test("a line from before units existed is still allowed by the database and reads back with no units", async () => {
    const prescription = await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.prescription.findFirstOrThrow({ where: { visitId }, select: { id: true } }));
    await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.prescriptionItem.create({ data: injected({ id: randomUUID(), prescriptionId: prescription.id, medicationName: "legacy", dose: "1", frequency: "3", duration: "", sortOrder: 8 }) }),
    );
    expect(await storedLines()).toEqual(expect.arrayContaining([{ dose: "1", doseUnit: null }]));
  });
});
