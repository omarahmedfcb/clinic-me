// G3: role change both ways on one membership. A doctor becomes an admin and keeps the doctor record; an admin gains one
// through POST /doctors; nobody holding one becomes reception; the bot's account is not edited here and has no password.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { MembershipFreshnessInterceptor } from "../../src/common/membership-freshness.interceptor.ts";
import { PasswordChangeInterceptor } from "../../src/common/password-change.interceptor.ts";
import { STORAGE_PROVIDER } from "../../src/modules/attachments/storage/storage-provider.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { botUserIdentifier } from "../../src/modules/bot/bot-identifier.ts";
import { DoctorsController } from "../../src/modules/doctors/doctors.controller.ts";
import { StaffController } from "../../src/modules/memberships/staff.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  controllers: [StaffController, DoctorsController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor },
    { provide: APP_INTERCEPTOR, useClass: PasswordChangeInterceptor },
    { provide: APP_INTERCEPTOR, useClass: MembershipFreshnessInterceptor },
    { provide: STORAGE_PROVIDER, useValue: {} },
  ],
})
class PersonRolesTestModule {}

describe("one person, one membership: role change both ways (G3)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let adminToken = "";
  const users: string[] = [];

  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (method: string, url: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
    const response = await fetch(`${baseUrl}${url}`, {
      method,
      headers: { authorization: `Bearer ${adminToken}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json().catch(() => ({}))) as Record<string, unknown> };
  };

  const seat = async (role: "ADMIN" | "DOCTOR" | "RECEPTIONIST", withDoctor: boolean): Promise<{ membershipId: string; doctorId: string | null }> => {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    const doctorId = await inClinic(async (tx) => {
      await tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) });
      if (!withDoctor) return null;
      return (await tx.doctor.create({ data: injected({ membershipId, title: "د.", specialty: "باطنة", licenseNumber: `L-${randomUUID().slice(0, 8)}` }) })).id;
    });
    return { membershipId, doctorId };
  };

  beforeAll(async () => {
    clinic = await seedClinic();
    const adminMembershipId = randomUUID();
    await inClinic((tx) => tx.membership.create({ data: injected({ id: adminMembershipId, userId: clinic.userId, role: "ADMIN", status: "ACTIVE" }) }));
    adminToken = await issueAccessToken({ sub: clinic.userId, membershipId: adminMembershipId, tenantId: clinic.tenantId, role: "ADMIN" });
    app = await NestFactory.create<NestExpressApplication>(PersonRolesTestModule, { logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    for (const id of users) await deleteTestUser(id);
    await prisma.$disconnect();
  });

  test("a doctor becomes an admin and keeps the doctor record, as a practising admin", async () => {
    const doctor = await seat("DOCTOR", true);
    const changed = await call("PATCH", `/staff/${doctor.membershipId}`, { role: "ADMIN" });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ role: "ADMIN", doctorId: doctor.doctorId });
    const record = await inClinic((tx) => tx.doctor.findFirstOrThrow({ where: { membershipId: doctor.membershipId }, select: { id: true, isActive: true } }));
    expect(record).toEqual({ id: doctor.doctorId, isActive: true });
  });

  test("an admin gains a doctor record through POST /doctors and keeps the role", async () => {
    const admin = await seat("ADMIN", false);
    const created = await call("POST", "/doctors", { membershipId: admin.membershipId, title: "د.", specialty: "أطفال", licenseNumber: `L-${randomUUID().slice(0, 8)}` });
    expect(created.status).toBe(201);
    const rows = (await call("GET", "/staff")).body as unknown as { membershipId: string; role: string; doctorId: string | null }[];
    expect(rows.find((row) => row.membershipId === admin.membershipId)).toMatchObject({ role: "ADMIN", doctorId: created.body["id"] });
  });

  test("nobody holding a doctor record becomes reception: a sentence, and the role is unchanged", async () => {
    for (const role of ["DOCTOR", "ADMIN"] as const) {
      const person = await seat(role, true);
      const refused = await call("PATCH", `/staff/${person.membershipId}`, { role: "RECEPTIONIST" });
      expect(refused.status).toBe(422);
      expect(refused.body).toMatchObject({ code: "MEMBERSHIP_CANNOT_PRACTISE" });
      const stored = await inClinic((tx) => tx.membership.findFirstOrThrow({ where: { id: person.membershipId }, select: { role: true } }));
      expect(stored.role).toBe(role);
    }
  });

  describe("the bot's account", () => {
    let bot = { userId: "", membershipId: "" };
    beforeAll(async () => {
      const userId = randomUUID();
      await prisma.user.create({ data: { id: userId, phoneE164: botUserIdentifier(), passwordHash: "bot-credentials-do-not-use-a-password", fullName: "WhatsApp bot", status: "ACTIVE" } });
      users.push(userId);
      const membershipId = randomUUID();
      await inClinic((tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role: "AI_AGENT", status: "ACTIVE" }) }));
      bot = { userId, membershipId };
    });

    test("is listed without a password reset", async () => {
      const rows = (await call("GET", "/staff")).body as unknown as { membershipId: string; canResetPassword: boolean }[];
      expect(rows.find((row) => row.membershipId === bot.membershipId)?.canResetPassword).toBe(false);
    });

    test("refuses a password reset, which would have stopped the bot at the password-change interceptor", async () => {
      const refused = await call("POST", `/staff/${bot.membershipId}/password`);
      expect(refused.status).toBe(422);
      expect(refused.body).toMatchObject({ code: "NOT_EDITABLE_HERE" });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: bot.userId }, select: { mustChangePassword: true, passwordHash: true } });
      expect(user).toEqual({ mustChangePassword: false, passwordHash: "bot-credentials-do-not-use-a-password" });
    });

    test("refuses an edit of its name or role here", async () => {
      for (const body of [{ fullName: "بوت آخر" }, { role: "ADMIN" }]) {
        const refused = await call("PATCH", `/staff/${bot.membershipId}`, body);
        expect(refused.status).toBe(422);
        expect(refused.body).toMatchObject({ code: "NOT_EDITABLE_HERE" });
      }
    });
  });
});
