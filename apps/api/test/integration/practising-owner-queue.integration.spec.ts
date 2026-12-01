// Ruled 2026-11-19: an owner who practises acts as the doctor on their own record's rows and as the clinic's owner on the others: they
// start, check in and book their own patients only, and a start on another doctor's patient is refused by URL; a non-practising owner stays read-only.
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ThrottlerModule } from "@nestjs/throttler";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { AppointmentsController } from "../../src/modules/appointments/appointments.controller.ts";
import { bookAppointment, findAvailableSlots, type CallerContext } from "../../src/modules/appointments/appointments.service.ts";
import { AUTH_THROTTLERS } from "../../src/modules/auth/auth-throttle.ts";
import { AuthController } from "../../src/modules/auth/auth.controller.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { QueueController } from "../../src/modules/queue/queue.controller.ts";
import { checkIn } from "../../src/modules/queue/queue.service.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  imports: [ThrottlerModule.forRoot(AUTH_THROTTLERS)],
  controllers: [QueueController, AppointmentsController, AuthController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class OwnerQueueTestModule {}

// A Tuesday at least a week after the real clock, which the booking route reads, so no slot is ever past (a past one is refused first).
const NOW = new Date();
const DATE = (() => {
  const day = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth(), NOW.getUTCDate() + 7));
  while (day.getUTCDay() !== 2) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
})();
const NINE_TO_SIX = { weekday: 2, startTime: new Date(Date.UTC(1970, 0, 1, 9)), endTime: new Date(Date.UTC(1970, 0, 1, 18)), validFrom: new Date(Date.UTC(2026, 0, 1)), validTo: null };

describe("an owner who practises, on the queue (ruled 2026-11-19)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let desk: CallerContext;
  let ownerToken = "";
  let plainOwnerToken = "";
  let colleagueDoctorId = "";
  let setupUser = "";
  const users: string[] = [];
  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(setupUser), fn);

  const slot = async (doctorId: string, index = 0) => {
    const availability = await findAvailableSlots(desk, { doctorId, serviceId: clinic.serviceId, date: DATE, channel: "STAFF", now: NOW });
    if (!availability.ok || availability.slots[index] === undefined) throw new Error("no slot");
    return availability.slots[index]!.token;
  };
  let used = 0;
  const waiting = async (doctorId: string): Promise<string> => {
    const result = await bookAppointment(desk, { slotToken: await slot(doctorId, used++), patientId: clinic.patientId, source: "RECEPTION", complaintSummary: null, bookingNotes: null, now: NOW });
    if (!result.ok) throw new Error(`booking failed: ${result.code}`);
    await checkIn(desk, { appointmentId: result.appointmentId, expectedStatus: "BOOKED", now: new Date() });
    return result.appointmentId;
  };
  const call = async (method: string, path: string, token: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> | null };
  };
  const start = (id: string, token: string) => call("PATCH", `/queue/${id}/start`, token, { expectedStatus: "WAITING" });

  beforeAll(async () => {
    clinic = await seedClinic();
    setupUser = await createTestUser();
    users.push(setupUser);
    desk = { tenantId: clinic.tenantId, actor: actorFor(clinic.userId), role: "RECEPTIONIST", membershipId: clinic.membershipId };
    // The fixture's doctor becomes the clinic's owner, keeping the doctor record: a practising owner on one membership.
    await inClinic((tx) => tx.membership.update({ where: { id: clinic.membershipId }, data: { role: "OWNER" } }));
    await inClinic((tx) => tx.scheduleTemplate.create({ data: injected({ branchId: clinic.branchId, doctorId: clinic.doctorId, ...NINE_TO_SIX }) }));
    const colleagueUser = await createTestUser();
    const plainUser = await createTestUser();
    users.push(colleagueUser, plainUser);
    const colleagueMembership = randomUUID();
    const plainMembership = randomUUID();
    colleagueDoctorId = randomUUID();
    await inClinic(async (tx) => {
      await tx.membership.create({ data: injected({ id: colleagueMembership, userId: colleagueUser, role: "DOCTOR", status: "ACTIVE" }) });
      await tx.membership.create({ data: injected({ id: plainMembership, userId: plainUser, role: "OWNER", status: "ACTIVE" }) });
      await tx.doctor.create({ data: injected({ id: colleagueDoctorId, membershipId: colleagueMembership, specialty: "General", licenseNumber: `L-${colleagueDoctorId.slice(0, 8)}`, title: "Dr." }) });
      await tx.scheduleTemplate.create({ data: injected({ branchId: clinic.branchId, doctorId: colleagueDoctorId, ...NINE_TO_SIX }) });
    });
    ownerToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "OWNER" });
    plainOwnerToken = await issueAccessToken({ sub: plainUser, membershipId: plainMembership, tenantId: clinic.tenantId, role: "OWNER" });
    app = await NestFactory.create<NestExpressApplication>(OwnerQueueTestModule, { logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    for (const id of users) await prisma.user.delete({ where: { id } }).catch(() => undefined);
  });

  test("the practising owner's summary carries booking at own level; a non-practising owner's carries none", async () => {
    const me = (await call("GET", "/auth/me", ownerToken)).body as { permissions: Record<string, string> };
    expect(me.permissions).toMatchObject({ "appointments.write": "own", "appointments.queueActions": "own", "visits.write": "full" });
    const plain = (await call("GET", "/auth/me", plainOwnerToken)).body as { permissions: Record<string, string> };
    expect(plain.permissions).toMatchObject({ "appointments.write": "none", "appointments.queueActions": "none", "visits.write": "none" });
  });

  test("the practising owner starts their own patient, and is refused another doctor's by URL", async () => {
    expect((await start(await waiting(clinic.doctorId), ownerToken))).toMatchObject({ status: 200 });
    expect(await start(await waiting(colleagueDoctorId), ownerToken)).toMatchObject({ status: 403, body: { code: "NOT_PERMITTED" } });
  });

  test("the practising owner books for their own doctor record, and another doctor's slot answers as missing", async () => {
    expect((await call("POST", "/appointments", ownerToken, { slotToken: await slot(clinic.doctorId, 30), patientId: clinic.patientId, source: "RECEPTION" })).status).toBe(201);
    expect(await call("POST", "/appointments", ownerToken, { slotToken: await slot(colleagueDoctorId, 30), patientId: clinic.patientId, source: "RECEPTION" }))
      .toMatchObject({ status: 404, body: { code: "NOT_FOUND" } });
  });

  test("a non-practising owner stays read-only: no start and no booking", async () => {
    expect((await start(await waiting(clinic.doctorId), plainOwnerToken)).status).toBe(403);
    expect((await call("POST", "/appointments", plainOwnerToken, { slotToken: await slot(clinic.doctorId, 20), patientId: clinic.patientId, source: "RECEPTION" })).status).toBe(403);
    expect((await call("GET", `/queue/today?date=${DATE}`, plainOwnerToken)).status).toBe(200);
  });
});
