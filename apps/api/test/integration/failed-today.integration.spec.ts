// HOME-DESIGN Q1: the home screen's failed-message count is today's, in the clinic's own day, and this clinic's alone.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { countFailedToday } from "../../src/modules/whatsapp/failed-today.ts";
import { WhatsAppOutboundController } from "../../src/modules/whatsapp/whatsapp-outbound.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({ controllers: [WhatsAppOutboundController], providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }] })
class OutboundTestModule {}

describe("home: today's failed WhatsApp messages", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  const NOW = new Date("2026-11-15T10:00:00Z");

  const intent = (fixture: ClinicFixture, status: string, failedAt: Date | null) =>
    withTenant(fixture.tenantId, actorFor(fixture.userId), (tx) => tx.outboundMessageIntent.create({
      data: injected({
        id: randomUUID(), patientId: fixture.patientId, kind: "VACCINE_DUE", dedupeKey: `test:${randomUUID()}`, status,
        nextAttemptAt: NOW, failedAt, lastError: status === "FAILED" ? "TEST" : null,
      }),
    }));

  beforeAll(async () => {
    clinic = await seedClinic();
    other = await seedClinic();
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: clinic.tenantId } })).timezone).toBe("Africa/Cairo");
    await intent(clinic, "FAILED", new Date("2026-11-15T08:00:00Z"));
    await intent(clinic, "FAILED", new Date("2026-11-14T22:30:00Z"));
    await intent(clinic, "FAILED", new Date("2026-11-14T21:30:00Z"));
    await intent(clinic, "FAILED", new Date("2026-11-14T20:00:00Z"));
    await intent(clinic, "PENDING", null);
    app = await NestFactory.create<NestExpressApplication>(OutboundTestModule, { logger: false });
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await teardownClinic(other);
    await prisma.$disconnect();
  });

  test("counts FAILED intents whose failure falls in the clinic's today, not the UTC day, and no other status", async () => {
    // 22:30Z on the 14th is 00:30 on the 15th in Cairo (counted); 21:30Z is 23:30 on the 14th (not). A UTC day would say 1, then 3.
    expect(await countFailedToday(clinic.tenantId, actorFor(clinic.userId), NOW)).toEqual({ date: "2026-11-15", failed: 2 });
    expect(await countFailedToday(clinic.tenantId, actorFor(clinic.userId), new Date("2026-11-14T22:45:00Z"))).toEqual({ date: "2026-11-15", failed: 2 });
  });

  test("the route answers with this clinic's count only", async () => {
    // The route reads the real clock, so its row is written now: a fixed date passed only on the day it named (found 2026-11-16).
    await intent(other, "FAILED", new Date());
    const token = await issueAccessToken({ sub: other.userId, membershipId: other.membershipId, tenantId: other.tenantId, role: "RECEPTIONIST" });
    const response = await fetch(`${baseUrl}/whatsapp/outbound/failed-today`, { headers: { authorization: `Bearer ${token}` } });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { failed: number }).failed).toBe(1);
  });
});
