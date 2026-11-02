// Clinics are unrelated (BRANCHES-DESIGN, ruled 2026-11-02): one person who is a doctor in two clinics is two doctors. A booking
// in clinic A reaches nothing in clinic B: not its day, not its "busy elsewhere" (a branch idea, inside one clinic), not its slots.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const DAY = "2027-03-24"; // a Wednesday
const AT = "2027-03-24T09:00:00.000Z";

describe("a doctor in two clinics is two doctors", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinicA: ClinicFixture;
  let clinicB: ClinicFixture;
  let doctorInB = "";
  const users: string[] = [];
  const tokens = { a: "", b: "" };

  const as = <T>(clinic: ClinicFixture, work: (tx: TransactionClient) => Promise<T>) => withTenant(clinic.tenantId, actorFor(clinic.userId), work);
  const get = async <T>(token: string, path: string): Promise<T> => {
    const response = await fetch(`${baseUrl}${path}`, { headers: { authorization: `Bearer ${token}` } });
    expect({ path, status: response.status }).toEqual({ path, status: 200 });
    return (await response.json()) as T;
  };
  const workingDay = (doctorId: string, branchId: string) => ({
    id: randomUUID(), doctorId, branchId, weekday: 3, startTime: new Date("1970-01-01T06:00:00Z"), endTime: new Date("1970-01-01T16:00:00Z"), validFrom: new Date("2027-01-01"),
  });
  async function admin(clinic: ClinicFixture): Promise<string> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as(clinic, (tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role: "ADMIN", status: "ACTIVE" }) }));
    return issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role: "ADMIN" });
  }

  beforeAll(async () => {
    process.env["ATTACHMENTS_STORAGE_ROOT"] ??= process.cwd();
    clinicA = await seedClinic();
    clinicB = await seedClinic();
    // The same person as clinic A's doctor, now a doctor in clinic B too: a second membership, a second doctor row.
    doctorInB = randomUUID();
    await as(clinicB, async (tx) => {
      const membershipId = randomUUID();
      await tx.membership.create({ data: injected({ id: membershipId, userId: clinicA.userId, role: "DOCTOR", status: "ACTIVE" }) });
      await tx.doctor.create({ data: injected({ id: doctorInB, membershipId, specialty: "General", licenseNumber: `LIC-${doctorInB.slice(0, 8)}`, title: "Dr." }) });
      await tx.scheduleTemplate.create({ data: injected(workingDay(doctorInB, clinicB.branchId)) });
      // A fixed day, so the horizon is widened to reach it rather than the date chasing the clock.
      await tx.tenant.update({ where: { id: clinicB.tenantId }, data: { bookingHorizonDays: 365 } });
    });
    await as(clinicA, async (tx) => {
      await tx.scheduleTemplate.create({ data: injected(workingDay(clinicA.doctorId, clinicA.branchId)) });
      await tx.appointment.create({ data: injected({ id: randomUUID(), branchId: clinicA.branchId, patientId: clinicA.patientId, doctorId: clinicA.doctorId, serviceId: clinicA.serviceId,
        scheduledStart: new Date(AT), scheduledEnd: new Date("2027-03-24T09:30:00.000Z"), status: "BOOKED", source: "RECEPTION", createdBy: clinicA.userId, updatedBy: clinicA.userId }) });
    });
    tokens.a = await admin(clinicA);
    tokens.b = await admin(clinicB);
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinicA);
    await teardownClinic(clinicB);
    for (const userId of users) await deleteTestUser(userId);
  });

  type Day = { busy: { start: string; elsewhere?: true }[]; free: { start: string; end: string }[] };

  test("the booking is clinic A's: its own day shows it", async () => {
    const day = await get<Day>(tokens.a, `/schedule/day?doctorId=${clinicA.doctorId}&date=${DAY}`);
    expect(day.busy.map((b) => b.start)).toEqual([AT]);
  });

  test("clinic B's day for the same person shows nothing of it, not even as busy elsewhere, and the hour is free", async () => {
    const day = await get<Day>(tokens.b, `/schedule/day?doctorId=${doctorInB}&date=${DAY}`);
    expect(day.busy).toEqual([]);
    expect(day.free.some((f) => f.start <= AT && f.end >= "2027-03-24T09:30:00.000Z")).toBe(true);
  });

  test("clinic B offers the hour for booking", async () => {
    const slots = await get<{ slots: { start?: string; startsAt?: string }[] }>(tokens.b, `/availability?doctorId=${doctorInB}&serviceId=${clinicB.serviceId}&date=${DAY}`);
    expect(slots.slots.some((s) => (s.startsAt ?? s.start) === AT)).toBe(true);
  });
});
