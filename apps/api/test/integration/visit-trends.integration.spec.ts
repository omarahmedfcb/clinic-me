// CHARTS-DESIGN §6 (T): GET /appointments/:id/trends from real rows. The doctor gets section and vitals series from completed visits only;
// reception is refused at the route and receives no series; another clinic's appointment is 404, never 403.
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
import { VisitTrendsController } from "../../src/modules/clinical/visit-trends.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  controllers: [ClinicalController, VisitSectionsController, VisitTrendsController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class TrendsTestModule {}

const HOUR = 3_600_000;
interface Series { id: string; source: string; unit: string | null; points: Array<{ value: number; visitId: string }> }

describe("T: a patient's trends through an appointment", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  const tokens = { doctor: "", reception: "", otherDoctor: "" };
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

  /** A visit with an internal medicine `bmi` and the given vitals; completed `hoursAgo` hours ago unless left a draft. */
  const visitWith = async (hoursAgo: number, bmi: number, vitals: Record<string, number>, complete = true) => {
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
    const visitId = ((await call("doctor", "POST", `/appointments/${appointmentId}/visit/draft`)).body as { id: string }).id;
    const base = `/appointments/${appointmentId}/visit/${visitId}/sections`;
    await call("doctor", "POST", `${base}/open`);
    expect((await call("doctor", "PUT", `${base}/INTERNAL_MEDICINE`, { values: { bmi } })).status).toBe(200);
    await inClinic(async (tx) => {
      await tx.visit.update({ where: { id: visitId }, data: { vitals, ...(complete ? { status: "COMPLETED", completedAt: new Date(Date.now() - hoursAgo * HOUR) } : {}) } });
      if (complete) await tx.appointment.update({ where: { id: appointmentId }, data: { status: "COMPLETED" } });
    });
    return { appointmentId, visitId };
  };

  beforeAll(async () => {
    clinic = await seedClinic();
    other = await seedClinic();
    await inClinic((tx) => tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code: "INTERNAL_MEDICINE", position: 1 }) }));
    const receptionUserId = await createTestUser();
    const receptionMembershipId = randomUUID();
    await inClinic((tx) => tx.membership.create({ data: injected({ id: receptionMembershipId, userId: receptionUserId, role: "RECEPTIONIST", status: "ACTIVE" }) }));
    tokens.doctor = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    tokens.reception = await issueAccessToken({ sub: receptionUserId, membershipId: receptionMembershipId, tenantId: clinic.tenantId, role: "RECEPTIONIST" });
    tokens.otherDoctor = await issueAccessToken({ sub: other.userId, membershipId: other.membershipId, tenantId: other.tenantId, role: "DOCTOR" });
    app = await NestFactory.create<NestExpressApplication>(TrendsTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await teardownClinic(other);
    await prisma.$disconnect();
  });

  test("the doctor reads every completed visit's numbers, oldest first; a draft's are not plotted", async () => {
    const first = await visitWith(48, 24.1, { weightKg: 70, systolic: 130 });
    const second = await visitWith(24, 24.6, { weightKg: 71.5 });
    const draft = await visitWith(0, 99, { weightKg: 150 }, false);

    const response = await call("doctor", "GET", `/appointments/${second.appointmentId}/trends`);
    expect(response.status).toBe(200);
    const series = (response.body as { series: Series[] }).series;
    const byId = new Map(series.map((s) => [s.id, s]));
    expect(byId.get("vitals:weightKg")?.points.map((p) => p.value)).toEqual([70, 71.5]);
    expect(byId.get("vitals:systolic")?.points.map((p) => p.value)).toEqual([130]);
    const bmi = series.find((s) => s.source === "SECTION" && s.id.startsWith("section:INTERNAL_MEDICINE:bmi:"));
    expect(bmi?.points.map((p) => [p.visitId, p.value])).toEqual([[first.visitId, 24.1], [second.visitId, 24.6]]);
    expect(series.flatMap((s) => s.points).some((p) => p.visitId === draft.visitId)).toBe(false);
  });

  test("reception is refused at the route and receives no series", async () => {
    const visit = await visitWith(12, 25, { weightKg: 72 });
    const response = await call("reception", "GET", `/appointments/${visit.appointmentId}/trends`);
    expect(response.status).toBe(403);
    expect(JSON.stringify(response.body)).not.toContain("series");
  });

  test("another clinic's doctor gets 404 for this clinic's appointment, never 403", async () => {
    const visit = await visitWith(6, 25.2, { weightKg: 72.4 });
    expect((await call("otherDoctor", "GET", `/appointments/${visit.appointmentId}/trends`)).status).toBe(404);
  });
});
