// From #204, approved 2026-11-03: an admin or owner sees "the subscription ends in N days" inside the window; reception does not;
// the renewal date is read only through the asker's own admin membership; and a right password into an expired clinic says why.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ThrottlerModule } from "@nestjs/throttler";
import { uuidv7 } from "uuidv7";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { AUTH_THROTTLERS } from "../../src/modules/auth/auth-throttle.ts";
import { AuthController } from "../../src/modules/auth/auth.controller.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { hashPassword } from "../../src/modules/auth/password.ts";
import { setClinicSuspension } from "../../src/modules/platform/platform-clinics.ts";
import { addDays, daysLeft, localDay, SUBSCRIPTION_EXPIRED_REASON } from "../../src/modules/platform/subscription-dates.ts";
import { subscriptionEndForAdmin } from "../../src/modules/platform/subscription-reads.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withPlatformActor, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestTenant, createTestUser, deleteTestUser, makeOperator } from "./fixtures.ts";

@Module({
  imports: [ThrottlerModule.forRoot(AUTH_THROTTLERS)],
  controllers: [AuthController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class NoticeTestModule {}

const PASSWORD = "notice-password-1";

describe("subscription notices (#204)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let operatorId = "";
  let tenantId = "";
  let endsOn = "";
  const seats: Record<"admin" | "reception", { userId: string; membershipId: string; phone: string; token: string }> = {
    admin: { userId: "", membershipId: "", phone: "", token: "" },
    reception: { userId: "", membershipId: "", phone: "", token: "" },
  };

  const call = async (path: string, init: { method?: string; token?: string; body?: unknown } = {}) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.token === undefined ? {} : { authorization: `Bearer ${init.token}` }), ...(init.body === undefined ? {} : { "content-type": "application/json" }) },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };

  beforeAll(async () => {
    operatorId = await createTestUser();
    await makeOperator(operatorId);
    tenantId = await createTestTenant();
    const hash = await hashPassword(PASSWORD);
    for (const role of ["admin", "reception"] as const) {
      const userId = await createTestUser();
      const membershipId = randomUUID();
      const phone = `+2015${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
      await withTenant(tenantId, actorFor(operatorId), async (tx) => {
        await tx.user.update({ where: { id: userId }, data: { passwordHash: hash, phoneE164: phone, mustChangePassword: false } });
        await tx.membership.create({ data: injected({ id: membershipId, userId, role: role === "admin" ? "ADMIN" : "RECEPTIONIST", status: "ACTIVE" }) });
      });
      seats[role] = { userId, membershipId, phone, token: await issueAccessToken({ sub: userId, membershipId, tenantId, role: role === "admin" ? "ADMIN" : "RECEPTIONIST" }) };
    }
    const timezone = (await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true } })).timezone;
    endsOn = addDays(localDay(new Date(), timezone), 5);
    await withPlatformActor(actorFor(operatorId), (tx) =>
      tx.platformClinicFile.create({ data: { id: uuidv7(), tenantId, accountStatus: "ACTIVE", renewalOn: new Date(`${endsOn}T00:00:00Z`) } }),
    );

    app = await NestFactory.create<NestExpressApplication>(NoticeTestModule, { logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    for (const id of [operatorId, seats.admin.userId, seats.reception.userId]) await deleteTestUser(id).catch(() => undefined);
  });

  test("an admin inside the window is told the last paid day and the days left; reception is told nothing", async () => {
    const timezone = (await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true } })).timezone;
    expect((await call("/auth/me", { token: seats.admin.token })).body["subscriptionNotice"]).toEqual({ endsOn, daysLeft: daysLeft(endsOn, new Date(), timezone) });
    expect((await call("/auth/me", { token: seats.reception.token })).body["subscriptionNotice"]).toBeNull();
  });

  test("the renewal date is read only through the asker's own admin membership", async () => {
    expect(await subscriptionEndForAdmin(seats.admin.userId, seats.admin.membershipId)).toBe(endsOn);
    expect(await subscriptionEndForAdmin(seats.reception.userId, seats.reception.membershipId)).toBeNull();
    expect(await subscriptionEndForAdmin(seats.reception.userId, seats.admin.membershipId)).toBeNull();
  });

  test("a right password into a clinic its expiry stopped is told so; a wrong one, or another suspension, is the usual refusal", async () => {
    await setClinicSuspension(actorFor(operatorId), tenantId, { suspended: true, reason: SUBSCRIPTION_EXPIRED_REASON });
    const expired = await call("/auth/login", { method: "POST", body: { identifier: seats.admin.phone, password: PASSWORD } });
    expect(expired.status).toBe(403);
    expect(expired.body["code"]).toBe("SUBSCRIPTION_EXPIRED");
    expect((await call("/auth/login", { method: "POST", body: { identifier: seats.admin.phone, password: "wrong-password-9" } })).status).toBe(401);

    await withPlatformActor(actorFor(operatorId), (tx) => tx.tenant.update({ where: { id: tenantId }, data: { suspensionReason: "billing dispute" } }));
    expect((await call("/auth/login", { method: "POST", body: { identifier: seats.reception.phone, password: PASSWORD } })).status).toBe(401);
  });
});
