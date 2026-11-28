// QA 2026-11-28 B1: an adjustment may not take a visit's total below zero, and completion refuses by name rather than a 500.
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
import { ThrottlingModule } from "../../src/common/throttling.module.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  imports: [ThrottlingModule],
  controllers: [ClinicalController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class TotalTestModule {}

let slot = 0;

describe("a visit total never goes below zero", () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let clinic: ClinicFixture;
  let token = "";

  const call = async (method: string, url: string, body?: unknown): Promise<Response> =>
    fetch(`${baseUrl}${url}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const liveVisit = async (): Promise<{ appointmentId: string; visitId: string }> => {
    const appointmentId = randomUUID();
    slot += 1;
    const start = new Date(Date.now() - slot * 24 * 60 * 60_000);
    await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.appointment.create({
        data: injected({
          id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId,
          serviceId: clinic.serviceId, quotedPriceMinor: 15_000, scheduledStart: start,
          scheduledEnd: new Date(start.getTime() + 30 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION",
          arrivedAt: start, waitingStartedAt: start, consultationStartedAt: start,
          createdBy: clinic.userId, updatedBy: clinic.userId, allowOverlap: true,
        }),
      }),
    );
    const draft = await call("POST", `/appointments/${appointmentId}/visit/draft`);
    return { appointmentId, visitId: ((await draft.json()) as { id: string }).id };
  };

  const visitRow = (visitId: string) =>
    withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.visit.findFirstOrThrow({ where: { id: visitId }, select: { status: true, revision: true, priceAdjustmentMinor: true } }),
    );

  beforeAll(async () => {
    clinic = await seedClinic();
    await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      await tx.service.update({ where: { id: clinic.serviceId }, data: { priceMinor: 15_000 } });
      // Unlimited, as the QA pass's doctor was: the cap is not what stops this.
      await tx.doctor.update({
        where: { id: clinic.doctorId },
        data: { mayAdjustPrices: true, priceAdjustmentCapPercent: null, priceAdjustmentCapMinor: null },
      });
    });
    token = await issueAccessToken({ sub: clinic.userId, tenantId: clinic.tenantId, membershipId: clinic.membershipId, role: "DOCTOR" });
    app = await NestFactory.create<NestExpressApplication>(TotalTestModule, { logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("an adjustment past the subtotal is refused by name, with how far it may go, and nothing is written", async () => {
    const { appointmentId, visitId } = await liveVisit();
    const refused = await call("PUT", `/appointments/${appointmentId}/visit/${visitId}/pricing`, { adjustmentMinor: -50_000, reason: null });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ code: "VISIT_TOTAL_BELOW_ZERO", params: { limit: 15_000, actual: 50_000 } });
    expect((await visitRow(visitId)).priceAdjustmentMinor).toBeNull();
  });

  test("the whole subtotal may still be waived: a total of exactly zero is allowed", async () => {
    const { appointmentId, visitId } = await liveVisit();
    const saved = await call("PUT", `/appointments/${appointmentId}/visit/${visitId}/pricing`, { adjustmentMinor: -15_000, reason: null });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ totalMinor: 0 });
  });

  test("a procedure lowered after the adjustment makes completion refuse by name, not 500, and the visit stays a draft", async () => {
    const { appointmentId, visitId } = await liveVisit();
    expect((await call("PUT", `/appointments/${appointmentId}/visit/${visitId}/pricing`, { adjustmentMinor: -10_000, reason: null })).status).toBe(200);
    await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.visitProcedure.updateMany({ where: { visitId }, data: { unitPriceMinor: 4_000 } }),
    );

    const { revision } = await visitRow(visitId);
    const ended = await call("POST", `/appointments/${appointmentId}/visit/${visitId}/complete`, { expectedRevision: revision });
    expect(ended.status).toBe(422);
    expect(await ended.json()).toMatchObject({ code: "VISIT_TOTAL_BELOW_ZERO", params: { limit: 4_000, actual: 10_000 } });
    expect((await visitRow(visitId)).status).toBe("DRAFT");
  });
});
