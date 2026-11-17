// F4's correction screen (ruled 2026-11-10): the doctor's own completed visit, under the visit's amendment rule, corrected in
// one save with one reason. One revision row per record that really changed; a refusal anywhere writes nothing at all.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { ClinicalController } from "../../src/modules/clinical/clinical.controller.ts";
import { VisitCorrectionController } from "../../src/modules/clinical/visit-correction.controller.ts";
import { VisitSectionsController } from "../../src/modules/clinical/visit-sections.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  controllers: [ClinicalController, VisitSectionsController, VisitCorrectionController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class CorrectionTestModule {}

const HOUR = 3_600_000;

describe("F4: correcting a completed visit, its text and its specialty section, in one save", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  const tokens = { doctor: "", colleague: "", reception: "" };
  const users: string[] = [];
  let slot = 0;

  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (who: keyof typeof tokens, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[who]}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: (text === "" ? null : JSON.parse(text)) as Record<string, unknown> };
  };

  /** The fixture doctor's visit with an internal medicine section, completed `hoursAgo` hours ago, the patient gone home. */
  const completed = async (hoursAgo: number) => {
    const appointmentId = randomUUID();
    slot += 1;
    const start = new Date(Date.now() - (200 + slot) * HOUR);
    await inClinic((tx) => tx.appointment.create({
      data: injected({
        id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
        scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION",
        arrivedAt: start, waitingStartedAt: start, consultationStartedAt: start, createdBy: clinic.userId, updatedBy: clinic.userId,
      }),
    }));
    const visitId = String((await call("doctor", "POST", `/appointments/${appointmentId}/visit/draft`)).body["id"]);
    await call("doctor", "POST", `/appointments/${appointmentId}/visit/${visitId}/sections/open`);
    await call("doctor", "PUT", `/appointments/${appointmentId}/visit/${visitId}/sections/INTERNAL_MEDICINE`, { values: { bmi: 10 } });
    await inClinic(async (tx) => {
      await tx.visit.update({ where: { id: visitId }, data: { status: "COMPLETED", completedAt: new Date(Date.now() - hoursAgo * HOUR), diagnosis: "Viral URTI" } });
      await tx.appointment.update({ where: { id: appointmentId }, data: { status: "COMPLETED" } });
    });
    return { visitId, path: `/appointments/${appointmentId}/visit/${visitId}/correction` };
  };

  const trail = async (visitId: string) => inClinic(async (tx) => ({
    visit: await tx.visitRevision.count({ where: { visitId } }),
    section: await tx.visitSpecialtySectionRevision.count({ where: { visitId } }),
  }));
  const correction = (reason: string) => ({ reason, changes: { diagnosis: "Acute otitis media" }, sections: { INTERNAL_MEDICINE: { bmi: 10.5 } } });

  beforeAll(async () => {
    clinic = await seedClinic();
    await inClinic((tx) => tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code: "INTERNAL_MEDICINE", position: 1 }) }));
    tokens.doctor = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    for (const role of ["DOCTOR", "RECEPTIONIST"] as const) {
      const userId = await createTestUser();
      users.push(userId);
      const membershipId = randomUUID();
      await inClinic(async (tx) => {
        await tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) });
        if (role === "DOCTOR") await tx.doctor.create({ data: injected({ membershipId, title: "Dr.", specialty: "Paediatrics", licenseNumber: `L-${randomUUID().slice(0, 8)}` }) });
      });
      tokens[role === "DOCTOR" ? "colleague" : "reception"] = await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role });
    }
    app = await NestFactory.create<NestExpressApplication>(CorrectionTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    for (const id of users) await deleteTestUser(id);
    await prisma.$disconnect();
  });

  test("within the rule, one save corrects the text and the section with one reason: one revision row for each", async () => {
    const { visitId, path } = await completed(2);
    expect((await call("doctor", "GET", path)).body).toEqual({ allowed: true, closed: null });
    const saved = await call("doctor", "POST", path, correction("Otoscopy on review"));
    expect(saved).toEqual({ status: 201, body: { visitRevisions: 1, sectionRevisions: 1 } });
    expect(await trail(visitId)).toEqual({ visit: 1, section: 1 });
    const visit = await inClinic((tx) => tx.visit.findUniqueOrThrow({ where: { id: visitId }, select: { diagnosis: true } }));
    expect(visit.diagnosis).toBe("Acute otitis media");
  });

  test("a save with no reason is refused, and nothing is written", async () => {
    const { visitId, path } = await completed(2);
    expect(await call("doctor", "POST", path, correction("  "))).toMatchObject({ status: 422, body: { code: "REASON_REQUIRED" } });
    expect(await trail(visitId)).toEqual({ visit: 0, section: 0 });
  });

  test("outside the rule (past 24 hours, the patient not back) the screen is told why, and a save is refused", async () => {
    const { visitId, path } = await completed(25);
    expect((await call("doctor", "GET", path)).body).toEqual({ allowed: false, closed: "OUTSIDE_RULE" });
    expect(await call("doctor", "POST", path, correction("Late"))).toMatchObject({ status: 409, body: { code: "NOT_PRESENT" } });
    expect(await trail(visitId)).toEqual({ visit: 0, section: 0 });
  });

  test("another doctor's visit is never theirs to correct, on the screen or either amend route, even within the window", async () => {
    const { visitId, path } = await completed(2);
    expect((await call("colleague", "GET", path)).body).toEqual({ allowed: false, closed: "NOT_YOUR_VISIT" });
    expect(await call("colleague", "POST", path, correction("Not mine"))).toMatchObject({ status: 403, body: { code: "NOT_YOUR_VISIT" } });
    const visitPath = path.replace(/\/correction$/, "");
    expect(await call("colleague", "POST", `${visitPath}/amend`, { reason: "Not mine", diagnosis: "x" })).toMatchObject({ status: 403, body: { code: "NOT_YOUR_VISIT" } });
    expect(await call("colleague", "POST", `${visitPath}/sections/INTERNAL_MEDICINE/amend`, { reason: "Not mine", values: { bmi: 11 } })).toMatchObject({ status: 403, body: { code: "NOT_YOUR_VISIT" } });
    expect(await trail(visitId)).toEqual({ visit: 0, section: 0 });
  });

  test("reception is refused at the route, for asking and for saving", async () => {
    const { path } = await completed(2);
    expect((await call("reception", "GET", path)).status).toBe(403);
    expect((await call("reception", "POST", path, correction("Desk"))).status).toBe(403);
  });

  test("a refused section field rolls back the text corrected in the same save", async () => {
    const { visitId, path } = await completed(2);
    const refused = await call("doctor", "POST", path, { reason: "Both", changes: { diagnosis: "Changed" }, sections: { INTERNAL_MEDICINE: { lesion_site: "x" } } });
    expect(refused).toMatchObject({ status: 422, body: { code: "UNKNOWN_SECTION_FIELD" } });
    expect(await trail(visitId)).toEqual({ visit: 0, section: 0 });
    expect((await inClinic((tx) => tx.visit.findUniqueOrThrow({ where: { id: visitId }, select: { diagnosis: true } }))).diagnosis).toBe("Viral URTI");
  });

  test("vitals join the correction (CHARTS-DESIGN Q3): one revision row holding the previous vitals and the reason; the same vitals again write nothing", async () => {
    const { visitId, path } = await completed(2);
    await inClinic((tx) => tx.visit.update({ where: { id: visitId }, data: { vitals: { weightKg: 67, systolic: 110 } } }));
    const saved = await call("doctor", "POST", path, { reason: "Weight misread", changes: {}, sections: {}, vitals: { weightKg: 76, systolic: 110 } });
    expect(saved).toEqual({ status: 201, body: { visitRevisions: 1, sectionRevisions: 0 } });
    const revision = await inClinic((tx) => tx.visitRevision.findFirstOrThrow({ where: { visitId } }));
    expect(revision).toMatchObject({ changedFields: ["vitals"], previousValues: { vitals: { weightKg: 67, systolic: 110 } }, reason: "Weight misread" });
    expect((await inClinic((tx) => tx.visit.findUniqueOrThrow({ where: { id: visitId }, select: { vitals: true } }))).vitals).toEqual({ weightKg: 76, systolic: 110 });
    expect((await call("doctor", "POST", path, { reason: "Again", changes: {}, sections: {}, vitals: { systolic: 110, weightKg: 76 } })).body).toEqual({ visitRevisions: 0, sectionRevisions: 0 });
    expect((await call("reception", "POST", path, { reason: "x", changes: {}, sections: {}, vitals: { weightKg: 1 } })).status).toBe(403);
  });

  test("a save that changes nothing writes no revision", async () => {
    const { visitId, path } = await completed(2);
    expect((await call("doctor", "POST", path, { reason: "Checked", changes: { diagnosis: "Viral URTI" }, sections: { INTERNAL_MEDICINE: { bmi: 10 } } })).body)
      .toEqual({ visitRevisions: 0, sectionRevisions: 0 });
    expect(await trail(visitId)).toEqual({ visit: 0, section: 0 });
  });
});
