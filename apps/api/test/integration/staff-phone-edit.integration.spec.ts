// Release item B: a clinic admin changes a user's or a doctor's phone when this clinic is their only one, audited; the
// person signs in with the new number and the same password. A person shared with another clinic is refused (ACCOUNTS-DESIGN rule 5).
import { randomUUID } from "node:crypto";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { AddressInfo } from "node:net";
import cookieParser from "cookie-parser";
import { ThrottlerModule } from "@nestjs/throttler";
import { AUTH_THROTTLERS } from "../../src/modules/auth/auth-throttle.ts";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { MembershipFreshnessInterceptor } from "../../src/common/membership-freshness.interceptor.ts";
import { PasswordChangeInterceptor } from "../../src/common/password-change.interceptor.ts";
import { AuthController } from "../../src/modules/auth/auth.controller.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { hashPassword } from "../../src/modules/auth/password.ts";
import { StaffController } from "../../src/modules/memberships/staff.controller.ts";
import { STORAGE_PROVIDER } from "../../src/modules/attachments/storage/storage-provider.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  imports: [ThrottlerModule.forRoot(AUTH_THROTTLERS)],
  controllers: [StaffController, AuthController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor },
    { provide: APP_INTERCEPTOR, useClass: PasswordChangeInterceptor },
    { provide: APP_INTERCEPTOR, useClass: MembershipFreshnessInterceptor },
    { provide: STORAGE_PROVIDER, useValue: {} },
  ],
})
class PhoneEditTestModule {}

const PASSWORD = "phone-edit-password-1";
const newPhone = (): string => `+2012${String(Math.floor(Math.random() * 100_000_000)).padStart(8, "0")}`;

describe("an admin changes a person's phone", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  let adminUserId = "";
  let adminToken = "";
  const extraUsers: string[] = [];

  const call = (method: string, url: string, body?: unknown, token = adminToken): Promise<Response> =>
    fetch(`${baseUrl}${url}`, {
      method,
      headers: { ...(token === "" ? {} : { authorization: `Bearer ${token}` }), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const addMembership = async (fixture: ClinicFixture, userId: string, role: "ADMIN" | "RECEPTIONIST"): Promise<string> =>
    withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) => {
      const id = randomUUID();
      await tx.membership.create({ data: injected({ id, userId, role, status: "ACTIVE" }) });
      return id;
    });

  const phoneOf = async (userId: string): Promise<string> =>
    (await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { phoneE164: true } })).phoneE164;

  beforeAll(async () => {
    clinic = await seedClinic();
    other = await seedClinic();
    adminUserId = await createTestUser();
    extraUsers.push(adminUserId);
    const adminMembership = await addMembership(clinic, adminUserId, "ADMIN");
    adminToken = await issueAccessToken({ sub: adminUserId, membershipId: adminMembership, tenantId: clinic.tenantId, role: "ADMIN" });
    const hash = await hashPassword(PASSWORD);
    await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) =>
      tx.user.update({ where: { id: clinic.userId }, data: { passwordHash: hash, mustChangePassword: false } }),
    );

    app = await NestFactory.create<NestExpressApplication>(PhoneEditTestModule, { logger: false });
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await teardownClinic(other);
    for (const id of extraUsers) await prisma.user.delete({ where: { id } }).catch(() => undefined);
  });

  test("a doctor's phone is changed, audited in the clinic's trail, and the doctor signs in with it and the same password", async () => {
    const before = await phoneOf(clinic.userId);
    const phone = newPhone();
    const response = await call("PATCH", `/staff/${clinic.membershipId}`, { phone });
    expect(response.status).toBe(200);
    expect(await phoneOf(clinic.userId)).toBe(phone);

    const audit = await withTenant(clinic.tenantId, actorFor(adminUserId), (tx) =>
      tx.auditLog.findMany({ where: { entityType: "users", entityId: clinic.userId, action: "UPDATE" }, select: { actorUserId: true, actorRole: true, newState: true } }),
    );
    expect(audit.some((row) => row.actorUserId === adminUserId && row.actorRole === "ADMIN" && (row.newState as Record<string, unknown>)["phone_e164"] === phone)).toBe(true);

    expect((await call("POST", "/auth/login", { identifier: phone, password: PASSWORD }, "")).status).toBe(200);
    expect((await call("POST", "/auth/login", { identifier: before, password: PASSWORD }, "")).status).toBe(401);
  });

  test("G3: a doctor's name and phone are saved together, from the one screen per person", async () => {
    const phone = newPhone();
    const response = await call("PATCH", `/staff/${clinic.membershipId}`, { fullName: "Renamed", phone });
    expect(response.status).toBe(200);
    expect((await response.json()) as unknown).toMatchObject({ fullName: "Renamed", phoneE164: phone, role: "DOCTOR" });
  });

  test("a person who is also at another clinic is refused, and their phone is unchanged", async () => {
    const shared = await addMembership(clinic, other.userId, "RECEPTIONIST");
    const before = await phoneOf(other.userId);
    const response = await call("PATCH", `/staff/${shared}`, { phone: newPhone() });
    expect(response.status).toBe(422);
    expect(((await response.json()) as { code: string }).code).toBe("PHONE_SHARED");
    expect(await phoneOf(other.userId)).toBe(before);
  });

  test("an operator who also holds a seat here is refused, since the phone is their console login", async () => {
    const operator = await createTestUser();
    extraUsers.push(operator);
    await withTenant(clinic.tenantId, actorFor(clinic.userId), (tx) => tx.user.update({ where: { id: operator }, data: { isPlatformAdmin: true, platformRole: "SUPPORT" } }));
    const seat = await addMembership(clinic, operator, "RECEPTIONIST");
    const response = await call("PATCH", `/staff/${seat}`, { phone: newPhone() });
    expect(((await response.json()) as { code: string }).code).toBe("PHONE_SHARED");
  });

  test("a receptionist of this clinic alone has their phone changed", async () => {
    const person = await createTestUser();
    extraUsers.push(person);
    const seat = await addMembership(clinic, person, "RECEPTIONIST");
    const phone = newPhone();
    expect((await call("PATCH", `/staff/${seat}`, { phone })).status).toBe(200);
    expect(await phoneOf(person)).toBe(phone);
  });
});
