// CHARTS-DESIGN D2 (§4.6, §8): the dental plan's breaks. Events are append-only; reception is refused at the route; a later price
// change leaves the quote and the "done" procedure line unchanged; a tooth outside the dentition is refused; a cancelled item is never charged.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { ClinicalController } from "../../src/modules/clinical/clinical.controller.ts";
import { DentalPlanController } from "../../src/modules/clinical/dental-plan.controller.ts";
import { VisitSectionsController } from "../../src/modules/clinical/visit-sections.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  controllers: [ClinicalController, VisitSectionsController, DentalPlanController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class DentalPlanTestModule {}

type Visit = { appointmentId: string; visitId: string; plan: string; sections: string };
type Item = { id: string; tooth: string; status: string; priceMinor: number; currency: string; serviceId: string; events: { eventType: string; reason: string | null }[] };

describe("charts D2: the dental treatment plan", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let doctorToken = "";
  let receptionToken = "";
  let slot = 0;
  const filling = randomUUID();
  const extraction = randomUUID();

  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (method: string, path: string, body?: unknown, token = doctorToken) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: (text === "" ? null : JSON.parse(text)) as unknown };
  };
  const draft = async (): Promise<Visit> => {
    const appointmentId = randomUUID();
    slot += 1;
    const start = new Date(Date.now() + slot * 30 * 60_000);
    await inClinic((tx) => tx.appointment.create({
      data: injected({
        id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
        scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION",
        arrivedAt: start, waitingStartedAt: start, consultationStartedAt: start, createdBy: clinic.userId, updatedBy: clinic.userId,
      }),
    }));
    const opened = await call("POST", `/appointments/${appointmentId}/visit/draft`);
    expect(opened.status).toBe(201);
    const visitId = (opened.body as { id: string }).id;
    const visit = { appointmentId, visitId, plan: `/appointments/${appointmentId}/visit/${visitId}/dental-plan`, sections: `/appointments/${appointmentId}/visit/${visitId}/sections` };
    expect((await call("POST", `${visit.sections}/open`)).status).toBe(201);
    return visit;
  };
  const plan = async (visit: Visit, tooth: string, serviceId: string) => {
    const result = await call("POST", `${visit.plan}/items`, { tooth, surfaces: ["O"], serviceId });
    expect(result.status).toBe(201);
    return (result.body as Item[]).find((item) => item.tooth === tooth && item.status === "PLANNED" && item.serviceId === serviceId) as Item;
  };
  const items = () => inClinic((tx) => tx.dentalPlanItem.count({ where: { patientId: clinic.patientId } }));
  const setPrice = (serviceId: string, priceMinor: number) => inClinic((tx) => tx.service.update({ where: { id: serviceId }, data: { priceMinor } }));

  beforeAll(async () => {
    clinic = await seedClinic();
    await inClinic(async (tx) => {
      await tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code: "DENTISTRY", position: 1 }) });
      await tx.service.create({ data: injected({ id: filling, nameAr: "حشو", nameEn: "Composite filling", type: "PROCEDURE", durationMinutes: 30, priceMinor: 45_000 }) });
      await tx.service.create({ data: injected({ id: extraction, nameAr: "خلع", nameEn: "Extraction", type: "PROCEDURE", durationMinutes: 20, priceMinor: 35_000 }) });
    });
    doctorToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    receptionToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "RECEPTIONIST" });
    app = await NestFactory.create<NestExpressApplication>(DentalPlanTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("an item is priced from the service when planned, in the clinic's currency, with a PLANNED event", async () => {
    const item = await plan(await draft(), "16", filling);
    expect(item).toMatchObject({ priceMinor: 45_000, currency: "EGP", status: "PLANNED", events: [{ eventType: "PLANNED", reason: null }] });
  });

  test("a tooth outside the visit's dentition is refused, naming it, and nothing is written; the same tooth is accepted once the chart is mixed", async () => {
    const visit = await draft();
    const before = await items();
    expect(await call("POST", `${visit.plan}/items`, { tooth: "55", serviceId: extraction }))
      .toMatchObject({ status: 422, body: { code: "TOOTH_NOT_IN_DENTITION", params: { name: "55" } } });
    expect(await items()).toBe(before);
    expect((await call("PUT", `${visit.sections}/DENTISTRY`, { values: { dental_chart: { dentition: "MIXED", teeth: {} } } })).status).toBe(200);
    expect((await plan(visit, "55", extraction)).priceMinor).toBe(35_000);
  });

  test("a later price change leaves the quote and the procedure line written on \"done\" unchanged", async () => {
    const visit = await draft();
    const item = await plan(visit, "26", filling);
    await setPrice(filling, 60_000);
    try {
      const listed = (await call("GET", visit.plan)).body as Item[];
      expect(listed.find((row) => row.id === item.id)?.priceMinor).toBe(45_000);
      expect((await call("POST", `${visit.plan}/items/${item.id}/done`)).status).toBe(201);
      const line = await inClinic((tx) => tx.dentalPlanItem.findUniqueOrThrow({ where: { id: item.id }, select: { doneProcedure: { select: { unitPriceMinor: true, source: true, visitId: true } } } }));
      expect(line.doneProcedure).toEqual({ unitPriceMinor: 45_000, source: "DOCTOR", visitId: visit.visitId });
    } finally {
      await setPrice(filling, 45_000);
    }
  });

  test("reception is refused at the route, reading or writing the plan", async () => {
    const visit = await draft();
    expect((await call("GET", visit.plan, undefined, receptionToken)).status).toBe(403);
    expect((await call("POST", `${visit.plan}/items`, { tooth: "16", serviceId: filling }, receptionToken)).status).toBe(403);
  });

  test("events are append-only and an item is never deleted, for the application's own role", async () => {
    const item = await plan(await draft(), "36", filling);
    await expect(inClinic((tx) => tx.dentalPlanItemEvent.updateMany({ where: { itemId: item.id }, data: { reason: "rewritten" } }))).rejects.toThrow();
    await expect(inClinic((tx) => tx.dentalPlanItemEvent.deleteMany({ where: { itemId: item.id } }))).rejects.toThrow();
    await expect(inClinic((tx) => tx.dentalPlanItem.delete({ where: { id: item.id } }))).rejects.toThrow();
  });

  test("the database refuses a DONE item whose procedure line does not carry the item's snapshot price", async () => {
    const visit = await draft();
    const item = await plan(visit, "46", filling);
    await expect(inClinic(async (tx) => {
      const line = await tx.visitProcedure.create({ data: injected({ id: randomUUID(), visitId: visit.visitId, serviceId: filling, quantity: 1, unitPriceMinor: 60_000, source: "DOCTOR", recordedByUserId: clinic.userId }) });
      await tx.dentalPlanItem.update({ where: { id: item.id }, data: { status: "DONE", doneVisitId: visit.visitId, doneProcedureId: line.id } });
    })).rejects.toThrow(/dental_plan_items_done_line_matches|snapshot price/);
  });

  test("an item cannot be written straight in as DONE, past the snapshot-price check", async () => {
    const visit = await draft();
    await expect(inClinic(async (tx) => {
      const line = await tx.visitProcedure.create({ data: injected({ id: randomUUID(), visitId: visit.visitId, serviceId: filling, quantity: 1, unitPriceMinor: 1, source: "DOCTOR", recordedByUserId: clinic.userId }) });
      await tx.dentalPlanItem.create({ data: injected({ id: randomUUID(), patientId: clinic.patientId, tooth: "47", serviceId: filling, priceMinor: 45_000, currency: "EGP", status: "DONE", plannedVisitId: visit.visitId, doneVisitId: visit.visitId, doneProcedureId: line.id }) });
    })).rejects.toThrow(/dental_plan_items_born_planned|planned first/);
  });

  test("cancel and re-price need a reason; a done item cannot be cancelled; its line is undone only through the plan, on its own open visit", async () => {
    const visit = await draft();
    const item = await plan(visit, "17", filling);
    expect(await call("POST", `${visit.plan}/items/${item.id}/cancel`, { reason: "   " })).toMatchObject({ status: 422, body: { code: "REASON_REQUIRED" } });
    const repriced = await call("POST", `${visit.plan}/items/${item.id}/reprice`, { priceMinor: 40_000, reason: "Agreed with the patient" });
    expect((repriced.body as Item[]).find((row) => row.id === item.id)?.priceMinor).toBe(40_000);
    expect((await call("POST", `${visit.plan}/items/${item.id}/done`)).status).toBe(201);
    expect(await call("POST", `${visit.plan}/items/${item.id}/cancel`, { reason: "Changed mind" })).toMatchObject({ status: 409, body: { code: "PLAN_ITEM_MOVED_ON" } });
    const lineId = (await inClinic((tx) => tx.dentalPlanItem.findUniqueOrThrow({ where: { id: item.id } }))).doneProcedureId as string;
    expect(await call("DELETE", `/appointments/${visit.appointmentId}/visit/${visit.visitId}/procedures/${lineId}`)).toMatchObject({ status: 409, body: { code: "PROCEDURE_FROM_PLAN" } });
    const reverted = (await call("POST", `${visit.plan}/items/${item.id}/revert`, { reason: "Marked on the wrong tooth" })).body as Item[];
    expect(reverted.find((row) => row.id === item.id)?.events.map((event) => event.eventType)).toEqual(["PLANNED", "REPRICED", "DONE", "REVERTED"]);
    expect(await inClinic((tx) => tx.visitProcedure.count({ where: { id: lineId } }))).toBe(0);
  });

  test("a cancelled item never reaches the charge; a done one does, at its snapshot price", async () => {
    const visit = await draft();
    const kept = await plan(visit, "15", filling);
    const dropped = await plan(visit, "14", extraction);
    expect((await call("POST", `${visit.plan}/items/${dropped.id}/cancel`, { reason: "Tooth can be saved" })).status).toBe(201);
    expect((await call("POST", `${visit.plan}/items/${kept.id}/done`)).status).toBe(201);
    const { revision } = await inClinic((tx) => tx.visit.findUniqueOrThrow({ where: { id: visit.visitId }, select: { revision: true } }));
    expect((await call("POST", `/appointments/${visit.appointmentId}/visit/${visit.visitId}/complete`, { expectedRevision: revision })).status).toBe(201);
    const lines = await inClinic((tx) => tx.visitChargeLine.findMany({ where: { charge: { visitId: visit.visitId } }, select: { serviceId: true, unitPriceMinor: true } }));
    expect(lines.some((line) => line.serviceId === extraction)).toBe(false);
    expect(lines).toContainEqual({ serviceId: filling, unitPriceMinor: 45_000 });
  });
});
