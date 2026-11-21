// Release D (ruled 2026-11-02): an ADMIN or OWNER may also be a doctor in the same clinic, on one membership. The tests are
// the seven guards the founder approved as the list; guards 3 and 6 are the existing suites, which pass unedited.
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ThrottlerModule } from "@nestjs/throttler";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { resolveReadableDoctorId } from "../../src/common/doctor-scope.ts";
import { bookAppointment, findAvailableSlots, type CallerContext } from "../../src/modules/appointments/appointments.service.ts";
import { AUTH_THROTTLERS } from "../../src/modules/auth/auth-throttle.ts";
import { AuthController } from "../../src/modules/auth/auth.controller.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { ClinicalController } from "../../src/modules/clinical/clinical.controller.ts";
import { createDoctor } from "../../src/modules/doctors/doctors.service.ts";
import { checkIn } from "../../src/modules/queue/queue.service.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  imports: [ThrottlerModule.forRoot(AUTH_THROTTLERS)],
  controllers: [ClinicalController, AuthController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class AdminDoctorTestModule {}

const DATE = "2026-09-01";
const NOW = new Date("2026-08-25T06:00:00Z");
const NINE_TO_SIX = { weekday: 2, startTime: new Date(Date.UTC(1970, 0, 1, 9)), endTime: new Date(Date.UTC(1970, 0, 1, 18)), validFrom: new Date(Date.UTC(2026, 0, 1)), validTo: null };

describe("an admin or owner who is also a doctor (release D)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let desk: CallerContext;
  let adminDoctorToken = "";
  let plainAdminToken = "";
  let colleagueToken = "";
  let colleagueDoctorId = "";
  const users: string[] = [];

  const as = (userId: string) => actorFor(userId);
  let setupUser = "";
  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, as(setupUser), fn);

  const seat = async (role: "ADMIN" | "OWNER" | "DOCTOR" | "RECEPTIONIST"): Promise<{ userId: string; membershipId: string }> => {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await inClinic((tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }));
    return { userId, membershipId };
  };

  const book = async (doctorId: string): Promise<string> => {
    const availability = await findAvailableSlots(desk, { doctorId, serviceId: clinic.serviceId, date: DATE, channel: "STAFF", now: NOW });
    if (!availability.ok || availability.slots[0] === undefined) throw new Error("no slot");
    const result = await bookAppointment(desk, { slotToken: availability.slots[0].token, patientId: clinic.patientId, source: "RECEPTION", complaintSummary: null, bookingNotes: null, now: NOW });
    if (!result.ok) throw new Error(`booking failed: ${result.code}`);
    return result.appointmentId;
  };
  const arrived = async (doctorId: string): Promise<string> => {
    const id = await book(doctorId);
    await checkIn(desk, { appointmentId: id, expectedStatus: "BOOKED", now: new Date() });
    return id;
  };

  const get = async (path: string, token: string) => {
    const response = await fetch(`${baseUrl}${path}`, { headers: { authorization: `Bearer ${token}` } });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };

  beforeAll(async () => {
    clinic = await seedClinic();
    setupUser = await createTestUser();
    users.push(setupUser);
    desk = { tenantId: clinic.tenantId, actor: as(clinic.userId), role: "RECEPTIONIST", membershipId: clinic.membershipId };
    // The fixture's doctor becomes the clinic's admin, keeping the doctor record: one person, one membership.
    await inClinic((tx) => tx.membership.update({ where: { id: clinic.membershipId }, data: { role: "ADMIN" } }));
    await inClinic((tx) => tx.scheduleTemplate.create({ data: injected({ branchId: clinic.branchId, doctorId: clinic.doctorId, ...NINE_TO_SIX }) }));

    const colleague = await seat("DOCTOR");
    colleagueDoctorId = randomUUID();
    await inClinic(async (tx) => {
      await tx.doctor.create({ data: injected({ id: colleagueDoctorId, membershipId: colleague.membershipId, specialty: "General", licenseNumber: `L-${colleagueDoctorId.slice(0, 8)}`, title: "Dr." }) });
      await tx.scheduleTemplate.create({ data: injected({ branchId: clinic.branchId, doctorId: colleagueDoctorId, ...NINE_TO_SIX }) });
    });

    const plain = await seat("ADMIN");
    colleagueToken = await issueAccessToken({ sub: colleague.userId, membershipId: colleague.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    adminDoctorToken = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "ADMIN" });
    plainAdminToken = await issueAccessToken({ sub: plain.userId, membershipId: plain.membershipId, tenantId: clinic.tenantId, role: "ADMIN" });

    app = await NestFactory.create<NestExpressApplication>(AdminDoctorTestModule, { logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    for (const id of users) await prisma.user.delete({ where: { id } }).catch(() => undefined);
  });

  test("guard 1: an admin with no doctor record is refused clinical content at the route; with one, it is served", async () => {
    const id = await arrived(clinic.doctorId);
    expect((await get(`/appointments/${id}/clinical-history`, plainAdminToken)).status).toBe(403);
    expect((await get(`/appointments/${id}/clinical-summary`, plainAdminToken)).status).toBe(403);
    expect((await get(`/appointments/${id}/clinical-history`, adminDoctorToken)).status).toBe(200);
  });

  test("guard 2: the presence gate holds for the admin-doctor: a booked patient is NOT_PRESENT, a colleague's arrived one is refused", async () => {
    const booked = await book(clinic.doctorId);
    const history = await get(`/appointments/${booked}/clinical-history`, adminDoctorToken);
    expect(history.status).toBe(409);
    expect(history.body["code"]).toBe("NOT_PRESENT");

    const colleagues = await arrived(colleagueDoctorId);
    expect((await get(`/appointments/${colleagues}/clinical-history`, adminDoctorToken)).status).not.toBe(200);
  });

  test("the record is read fresh: an archived doctor record closes clinical content on the next request", async () => {
    const id = await arrived(clinic.doctorId);
    await inClinic((tx) => tx.doctor.update({ where: { id: clinic.doctorId }, data: { isActive: false } }));
    try {
      expect((await get(`/appointments/${id}/clinical-history`, adminDoctorToken)).status).toBe(403);
    } finally {
      await inClinic((tx) => tx.doctor.update({ where: { id: clinic.doctorId }, data: { isActive: true } }));
    }
  });

  test("/auth/me shows the union to the admin-doctor and nothing new to a plain admin", async () => {
    const me = await get("/auth/me", adminDoctorToken);
    expect(me.body["role"]).toBe("ADMIN");
    expect(me.body["practisingDoctorId"]).toBe(clinic.doctorId);
    expect((me.body["permissions"] as Record<string, string>)["visits.readContent"]).toBe("full");
    expect((me.body["permissions"] as Record<string, string>)["users.manage"]).toBe("full");
    const plain = await get("/auth/me", plainAdminToken);
    expect((plain.body["permissions"] as Record<string, string>)["visits.readContent"]).toBe("none");
  });

  test("/auth/me says whether the membership holds a doctor record, whatever its role, which is what addresses a person as «د.»", async () => {
    expect((await get("/auth/me", adminDoctorToken)).body["holdsDoctorRecord"]).toBe(true);
    expect((await get("/auth/me", colleagueToken)).body["holdsDoctorRecord"]).toBe(true);
    expect((await get("/auth/me", plainAdminToken)).body["holdsDoctorRecord"]).toBe(false);
    await inClinic((tx) => tx.doctor.update({ where: { id: colleagueDoctorId }, data: { isActive: false } }));
    try {
      expect((await get("/auth/me", colleagueToken)).body["holdsDoctorRecord"]).toBe(false);
    } finally {
      await inClinic((tx) => tx.doctor.update({ where: { id: colleagueDoctorId }, data: { isActive: true } }));
    }
  });

  test("guard 4: the admin-doctor's admin reads stay clinic-wide; a plain doctor stays pinned to themselves", async () => {
    const asAdmin = await inClinic((tx) => resolveReadableDoctorId(tx, { role: "ADMIN", membershipId: clinic.membershipId }, colleagueDoctorId));
    expect(asAdmin).toBe(colleagueDoctorId);
    const colleagueMembership = await inClinic((tx) => tx.doctor.findFirstOrThrow({ where: { id: colleagueDoctorId }, select: { membershipId: true } }));
    const asDoctor = await inClinic((tx) => resolveReadableDoctorId(tx, { role: "DOCTOR", membershipId: colleagueMembership.membershipId }, clinic.doctorId));
    expect(asDoctor).toBeNull();
  });

  test("guard 7: a doctor record attaches only to a doctor, an admin or the owner, in the service and in the database", async () => {
    const reception = await seat("RECEPTIONIST");
    const refused = await createDoctor({ tenantId: clinic.tenantId, actor: as(setupUser) }, { membershipId: reception.membershipId, specialty: "General", licenseNumber: "L-R", title: "Dr." });
    expect(refused).toMatchObject({ ok: false, code: "MEMBERSHIP_CANNOT_PRACTISE" });

    await expect(
      inClinic((tx) => tx.doctor.create({ data: injected({ membershipId: reception.membershipId, specialty: "General", licenseNumber: "L-R2", title: "Dr." }) })),
    ).rejects.toThrow(/DOCTOR, ADMIN or OWNER/);
    await expect(inClinic((tx) => tx.membership.update({ where: { id: clinic.membershipId }, data: { role: "RECEPTIONIST" } }))).rejects.toThrow(/DOCTOR, ADMIN or OWNER/);
  });

  test("an owner whose queue actions come from the record checks in their own patients only", async () => {
    const owner = await seat("OWNER");
    const ownerDoctorId = randomUUID();
    await inClinic(async (tx) => {
      await tx.doctor.create({ data: injected({ id: ownerDoctorId, membershipId: owner.membershipId, specialty: "General", licenseNumber: `L-${ownerDoctorId.slice(0, 8)}`, title: "Dr." }) });
      await tx.scheduleTemplate.create({ data: injected({ branchId: clinic.branchId, doctorId: ownerDoctorId, ...NINE_TO_SIX }) });
    });
    const ownerCaller: CallerContext = { tenantId: clinic.tenantId, actor: as(owner.userId), role: "OWNER", membershipId: owner.membershipId };

    const colleagues = await book(colleagueDoctorId);
    expect(await checkIn(ownerCaller, { appointmentId: colleagues, expectedStatus: "BOOKED", now: new Date() })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    const own = await book(ownerDoctorId);
    expect(await checkIn(ownerCaller, { appointmentId: own, expectedStatus: "BOOKED", now: new Date() })).toMatchObject({ ok: true });
  });
});
