// CHARTS-DESIGN D1 (§4.4–4.5, §8): a new dental chart opens as the patient's latest completed one; each visit stores its
// own whole chart, so correcting one never changes another; an unknown tooth or condition is refused at the route.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { ClinicalController } from "../../src/modules/clinical/clinical.controller.ts";
import { VisitSectionsController } from "../../src/modules/clinical/visit-sections.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  controllers: [ClinicalController, VisitSectionsController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class DentalChartTestModule {}

type Visit = { appointmentId: string; visitId: string; base: string };

const CHART_A = { dentition: "MIXED", teeth: { "55": { surfaces: { O: ["CARIES"] } }, "16": { tooth: ["SOUND"] } } };
const CHART_B = { dentition: "MIXED", teeth: { "55": { surfaces: { O: ["FILLED"] } }, "16": { tooth: ["SOUND"] }, "85": { tooth: ["RETAINED_ROOT"] } } };
const CHART_C = { dentition: "PERMANENT", teeth: { "36": { tooth: ["CROWN"] } } };

describe("charts D1: the dental chart across a patient's visits", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let token = "";
  let slot = 0;

  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (method: string, path: string, body?: unknown) => {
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
    return { appointmentId, visitId, base: `/appointments/${appointmentId}/visit/${visitId}/sections` };
  };
  const open = async (visit: Visit) => {
    const [section] = (await call("POST", `${visit.base}/open`)).body as Array<{ values: Record<string, unknown> }>;
    return section?.values;
  };
  const complete = (visit: Visit, minutesAgo: number) =>
    inClinic((tx) => tx.visit.update({ where: { id: visit.visitId }, data: { status: "COMPLETED", completedAt: new Date(Date.now() - minutesAgo * 60_000) } }));
  const stored = (visit: Visit) =>
    inClinic(async (tx) => (await tx.visitSpecialtySection.findFirstOrThrow({ where: { visitId: visit.visitId, code: "DENTISTRY" } })).fieldValues);

  let first: Visit;
  let second: Visit;

  beforeAll(async () => {
    clinic = await seedClinic();
    await inClinic((tx) => tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code: "DENTISTRY", position: 1 }) }));
    token = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    app = await NestFactory.create<NestExpressApplication>(DentalChartTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("a patient's first dental visit opens an empty chart", async () => {
    first = await draft();
    expect(await open(first)).toEqual({});
    expect((await call("PUT", `${first.base}/DENTISTRY`, { values: { dental_chart: CHART_A } })).status).toBe(200);
    await complete(first, 120);
  });

  test("the next visit opens with the latest completed chart, stored whole on the new visit", async () => {
    second = await draft();
    expect(await open(second)).toEqual({ dental_chart: CHART_A });
    expect(await stored(second)).toEqual({ dental_chart: CHART_A });
    expect((await call("PUT", `${second.base}/DENTISTRY`, { values: { dental_chart: CHART_B } })).status).toBe(200);
    await complete(second, 60);
  });

  test("an unfinished draft is never the source; the latest completed visit is", async () => {
    const unfinished = await draft();
    await open(unfinished);
    expect((await call("PUT", `${unfinished.base}/DENTISTRY`, { values: { dental_chart: CHART_C } })).status).toBe(200);
    expect(await open(await draft())).toEqual({ dental_chart: CHART_B });
  });

  test("correcting the first visit's chart leaves the second visit's chart, and what opens next, unchanged", async () => {
    const corrected = { dentition: "MIXED", teeth: { "55": { surfaces: { O: ["CARIES", "FRACTURED"] } } } };
    const amended = await call("POST", `${first.base}/DENTISTRY/amend`, { values: { dental_chart: corrected }, reason: "Fracture seen on the radiograph" });
    expect(amended.status).toBe(201);
    expect(await stored(first)).toEqual({ dental_chart: corrected });
    expect(await stored(second)).toEqual({ dental_chart: CHART_B });
    expect(await open(await draft())).toEqual({ dental_chart: CHART_B });
  });

  test.each([
    ["an unknown condition", { dentition: "PERMANENT", teeth: { "16": { tooth: ["DECAYED"] } } }],
    ["a tooth outside FDI", { dentition: "PERMANENT", teeth: { "19": { tooth: ["MISSING"] } } }],
    ["a primary tooth in a permanent chart", { dentition: "PERMANENT", teeth: { "55": { tooth: ["MISSING"] } } }],
  ])("%s is refused at the route, naming the chart, and nothing is written", async (_name, chart) => {
    const visit = await draft();
    const before = await open(visit);
    expect(await call("PUT", `${visit.base}/DENTISTRY`, { values: { dental_chart: chart } }))
      .toMatchObject({ status: 422, body: { code: "SECTION_VALUE_INVALID", params: { name: "dental_chart" } } });
    expect(await stored(visit)).toEqual(before);
  });
});
