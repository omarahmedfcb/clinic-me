// Ruled 2026-11-19 (the #303 preview): a doctor narrowed to some services is offered, listed and booked for only those, through the
// real routes; an un-narrowed doctor still offers all; a doctor edits only their own list.
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { AppointmentsController } from "../../src/modules/appointments/appointments.controller.ts";
import { findAvailableSlots, type CallerContext } from "../../src/modules/appointments/appointments.service.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { ScheduleSettingsController } from "../../src/modules/schedules/schedule-settings.controller.ts";
import { ServicesController } from "../../src/modules/services/services.controller.ts";
import { listServices } from "../../src/modules/services/services.service.ts";
import { executeWebchatTool } from "../../src/modules/webchat/webchat-tools.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({
  controllers: [AppointmentsController, ScheduleSettingsController, ServicesController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }],
})
class DoctorServicesTestModule {}

const DAY_MS = 86_400_000;
const DATE = new Date(Date.now() + 7 * DAY_MS).toISOString().slice(0, 10);
const WEEKDAY = new Date(`${DATE}T00:00:00Z`).getUTCDay();

describe("the services a doctor offers (ruled 2026-11-19)", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let otherServiceId = "";
  let colleagueDoctorId = "";
  const users: string[] = [];
  const tokens = {} as Record<"admin" | "reception" | "doctor", string>;
  let bot: CallerContext;
  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);

  const seat = async (role: "ADMIN" | "RECEPTIONIST" | "AI_AGENT" | "DOCTOR") => {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await inClinic((tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }));
    return { userId, membershipId, token: await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role }) };
  };
  const call = async (method: string, path: string, token: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> & unknown[] };
  };
  const narrow = (doctorId: string, serviceIds: string[]) => call("PUT", `/doctors/${doctorId}/schedule/services`, tokens.admin, { serviceIds });
  const availability = (doctorId: string, serviceId: string) =>
    call("GET", `/availability?doctorId=${doctorId}&serviceId=${serviceId}&date=${DATE}`, tokens.reception);
  const listed = async (doctorId: string) => ((await call("GET", `/services?doctorId=${doctorId}`, tokens.reception)).body as unknown as { id: string }[]).map((s) => s.id);

  beforeAll(async () => {
    clinic = await seedClinic();
    otherServiceId = randomUUID();
    colleagueDoctorId = randomUUID();
    const colleague = await seat("DOCTOR");
    await inClinic(async (tx) => {
      await tx.tenant.update({ where: { id: clinic.tenantId }, data: { bookingHorizonDays: 120, timezone: "Africa/Cairo" } });
      await tx.service.create({ data: injected({ id: otherServiceId, nameAr: "Other", nameEn: "Other", type: "CONSULTATION", durationMinutes: 20, priceMinor: 10000 }) });
      await tx.doctor.create({ data: injected({ id: colleagueDoctorId, membershipId: colleague.membershipId, specialty: "General", licenseNumber: `L-${colleagueDoctorId.slice(0, 8)}`, title: "Dr." }) });
      for (const doctorId of [clinic.doctorId, colleagueDoctorId]) {
        await tx.scheduleTemplate.create({
          data: injected({ id: randomUUID(), branchId: clinic.branchId, doctorId, weekday: WEEKDAY,
            startTime: new Date("1970-01-01T08:00:00Z"), endTime: new Date("1970-01-01T12:00:00Z"), validFrom: new Date("2020-01-01") }),
        });
      }
    });
    tokens.admin = (await seat("ADMIN")).token;
    tokens.reception = (await seat("RECEPTIONIST")).token;
    tokens.doctor = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    const botSeat = await seat("AI_AGENT");
    bot = { tenantId: clinic.tenantId, actor: actorFor(botSeat.userId), role: "AI_AGENT", membershipId: botSeat.membershipId };

    app = await NestFactory.create<NestExpressApplication>(DoctorServicesTestModule, { logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await inClinic((tx) => tx.doctorService.deleteMany()).catch(() => undefined);
    await teardownClinic(clinic);
    for (const id of users) await deleteTestUser(id).catch(() => undefined);
    await prisma.$disconnect();
  });

  afterEach(async () => {
    await inClinic((tx) => tx.doctorService.deleteMany());
  });

  test("an un-narrowed doctor offers every service: listed, offered slots, and shown as offering all", async () => {
    expect((await listed(clinic.doctorId)).sort()).toEqual([clinic.serviceId, otherServiceId].sort());
    expect((await availability(clinic.doctorId, otherServiceId)).status).toBe(200);
    const view = await call("GET", `/doctors/${clinic.doctorId}/schedule/services`, tokens.admin);
    expect(view.body).toMatchObject({ offersAll: true });
  });

  test("a narrowed doctor's booking list and the chatbot's list carry only their services", async () => {
    expect((await narrow(clinic.doctorId, [clinic.serviceId])).status).toBe(200);
    expect(await listed(clinic.doctorId)).toEqual([clinic.serviceId]);
    expect((await listServices(bot, new Date(), clinic.doctorId)).map((s) => s.id)).toEqual([clinic.serviceId]);
    const session = { id: randomUUID(), updatedAt: Date.now(), slots: { tenantId: clinic.tenantId, botMembershipId: bot.membershipId, botUserId: bot.actor.userId } };
    const webchat = (await executeWebchatTool(session as never, "list_services", JSON.stringify({ doctorId: clinic.doctorId }))) as { services: { id: string }[] };
    expect(webchat.services.map((s) => s.id)).toEqual([clinic.serviceId]);
    expect((await listed(colleagueDoctorId)).sort()).toEqual([clinic.serviceId, otherServiceId].sort());
    const caps = await call("GET", `/doctors/${clinic.doctorId}/schedule/caps`, tokens.admin);
    expect((caps.body["services"] as { id: string }[]).map((s) => s.id)).toEqual([clinic.serviceId]);
  });

  test("slots and a booking for a service the doctor does not offer are refused by URL", async () => {
    const before = await findAvailableSlots(bot, { doctorId: clinic.doctorId, serviceId: otherServiceId, date: DATE, channel: "PATIENT", now: new Date() });
    if (!before.ok || before.slots[0] === undefined) throw new Error("no slot before narrowing");
    await narrow(clinic.doctorId, [clinic.serviceId]);

    const slots = await availability(clinic.doctorId, otherServiceId);
    expect(slots.status).toBe(422);
    expect(slots.body["code"]).toBe("SERVICE_NOT_OFFERED_BY_DOCTOR");
    const booked = await call("POST", "/appointments", tokens.reception, { slotToken: before.slots[0].token, patientId: clinic.patientId, source: "RECEPTION" });
    expect(booked.status).toBe(422);
    expect(booked.body["code"]).toBe("SERVICE_NOT_OFFERED_BY_DOCTOR");
    expect(await inClinic((tx) => tx.appointment.count({ where: { serviceId: otherServiceId } }))).toBe(0);
    expect((await findAvailableSlots(bot, { doctorId: clinic.doctorId, serviceId: otherServiceId, date: DATE, channel: "PATIENT", now: new Date() })).ok).toBe(false);
  });

  test("a doctor edits their own list, never a colleague's; an empty list restores every service", async () => {
    expect((await call("PUT", `/doctors/${clinic.doctorId}/schedule/services`, tokens.doctor, { serviceIds: [otherServiceId] })).status).toBe(200);
    expect(await listed(clinic.doctorId)).toEqual([otherServiceId]);
    expect((await call("PUT", `/doctors/${colleagueDoctorId}/schedule/services`, tokens.doctor, { serviceIds: [otherServiceId] })).status).toBe(404);
    expect((await call("GET", `/doctors/${colleagueDoctorId}/schedule/services`, tokens.reception)).status).toBe(403);
    expect((await narrow(clinic.doctorId, [])).body).toMatchObject({ offersAll: true });
    expect((await listed(clinic.doctorId)).length).toBe(2);
  });

  test("a service of another clinic, or an unknown one, is refused and changes nothing", async () => {
    const refused = await narrow(clinic.doctorId, [randomUUID()]);
    expect(refused.status).toBe(400);
    expect(refused.body["code"]).toBe("INVALID_FIELD");
    expect(await inClinic((tx) => tx.doctorService.count())).toBe(0);
  });
});
