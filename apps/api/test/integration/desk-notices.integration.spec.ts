// The desk's reschedule and cancel each queue a notice for the patient; the bot's do not (that patient was just answered in the chat),
// and a doctor's day off keeps its own message instead of also sending a cancellation.
import { randomUUID } from "node:crypto";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { bookAppointment, changeAppointmentStatus, findAvailableSlots, rescheduleAppointment, type CallerContext } from "../../src/modules/appointments/appointments.service.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const DAY_MS = 86_400_000;
const iso = (at: Date) => at.toISOString().slice(0, 10);
const BASE = new Date(Date.now() + 3 * DAY_MS);
const WEEKDAY = BASE.getUTCDay();
const dateN = (n: number) => iso(new Date(BASE.getTime() + 7 * n * DAY_MS));

describe("the desk's reschedule and cancel notices", () => {
  let clinic: ClinicFixture;
  const users: string[] = [];
  const callers = {} as Record<"reception" | "bot", CallerContext>;
  const as = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);

  async function member(role: "RECEPTIONIST" | "AI_AGENT"): Promise<CallerContext> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as((tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }));
    return { tenantId: clinic.tenantId, actor: actorFor(userId), role, membershipId };
  }

  /** Two non-overlapping slots on the date, and a booking in the first. */
  async function bookedWithSpare(date: string) {
    const offered = await findAvailableSlots(callers.reception, { doctorId: clinic.doctorId, serviceId: clinic.serviceId, date, channel: "STAFF", now: new Date() });
    if (!offered.ok) throw new Error(`no slots: ${offered.code}`);
    const apart: typeof offered.slots = [];
    for (const slot of offered.slots) if (apart.every((taken) => slot.start >= taken.end)) apart.push(slot);
    const [first, second] = apart;
    if (first === undefined || second === undefined) throw new Error("fewer than two slots");
    const booked = await bookAppointment(callers.reception, { slotToken: first.token, patientId: clinic.patientId, source: "RECEPTION", now: new Date() });
    if (!booked.ok) throw new Error(`unbooked: ${booked.code}`);
    return { appointmentId: booked.appointmentId, spare: second.token };
  }
  const intents = (appointmentId: string, kind: string) => as((tx) => tx.outboundMessageIntent.findMany({ where: { appointmentId, kind } }));

  beforeAll(async () => {
    clinic = await seedClinic();
    await as(async (tx) => {
      await tx.tenant.update({ where: { id: clinic.tenantId }, data: { bookingHorizonDays: 120, timezone: "Africa/Cairo" } });
      await tx.scheduleTemplate.create({
        data: injected({ id: randomUUID(), branchId: clinic.branchId, doctorId: clinic.doctorId, weekday: WEEKDAY,
          startTime: new Date("1970-01-01T08:00:00Z"), endTime: new Date("1970-01-01T12:00:00Z"), validFrom: new Date("2020-01-01") }),
      });
    });
    callers.reception = await member("RECEPTIONIST");
    callers.bot = await member("AI_AGENT");
  });

  afterAll(async () => {
    await teardownClinic(clinic);
    for (const userId of users) await deleteTestUser(userId);
  });

  test("a desk reschedule queues one notice for the new time; the bot's reschedule queues none", async () => {
    const desk = await bookedWithSpare(dateN(1));
    const moved = await rescheduleAppointment(callers.reception, desk.appointmentId, desk.spare, new Date(), { notifyPatient: true });
    expect(moved.ok).toBe(true);
    const [notice, ...rest] = await intents(desk.appointmentId, "BOOKING_RESCHEDULED");
    expect(rest).toEqual([]);
    expect(notice?.appointmentStart).toEqual(moved.ok ? moved.start : null);

    const chat = await bookedWithSpare(dateN(2));
    expect((await rescheduleAppointment(callers.bot, chat.appointmentId, chat.spare, new Date())).ok).toBe(true);
    expect(await intents(chat.appointmentId, "BOOKING_RESCHEDULED")).toEqual([]);
  });

  test("a desk cancellation queues one notice; the bot's cancellation queues none", async () => {
    const desk = await bookedWithSpare(dateN(3));
    const cancelled = await changeAppointmentStatus(callers.reception, desk.appointmentId, "CANCEL", { reason: "طلب المريض", now: new Date(), notifyPatient: true });
    expect(cancelled.ok).toBe(true);
    expect(await intents(desk.appointmentId, "BOOKING_CANCELLED")).toHaveLength(1);

    const chat = await bookedWithSpare(dateN(4));
    expect((await changeAppointmentStatus(callers.bot, chat.appointmentId, "CANCEL", { reason: "طلب المريض", now: new Date() })).ok).toBe(true);
    expect(await intents(chat.appointmentId, "BOOKING_CANCELLED")).toEqual([]);
  });
});
