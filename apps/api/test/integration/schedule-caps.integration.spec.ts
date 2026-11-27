// SCHEDULE-DESIGN: every break the brief names, against real rows. A cap of 1 on one weekday; each case its own date on that weekday.
// The chatbot is refused at the cap, the desk books pending (holding its slot), the doctor is free; approve, decline and start each do exactly their part.
import { randomUUID } from "node:crypto";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { prisma } from "../../src/prisma/client.ts";
import { bookAppointment, changeAppointmentStatus, findAvailableSlots, type CallerContext } from "../../src/modules/appointments/appointments.service.ts";
import { decideBooking, DECLINED_REASON, listPendingBookings } from "../../src/modules/appointments/booking-approval.ts";
import { checkIn, startConsultation } from "../../src/modules/queue/queue.moves.ts";
import { declareDayOff, previewDayOff, DAY_OFF_REASON } from "../../src/modules/schedules/day-off.ts";
import { sendIntent, type OutboundDeps } from "../../src/modules/whatsapp/outbound-messages.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const DAY_MS = 86_400_000;
const iso = (at: Date) => at.toISOString().slice(0, 10);
const BASE = new Date(Date.now() + 3 * DAY_MS);
const WEEKDAY = BASE.getUTCDay();
const dateN = (n: number) => iso(new Date(BASE.getTime() + 7 * n * DAY_MS));

describe("SCHEDULE-DESIGN: daily caps, the doctor's approval, and the day off", () => {
  let clinic: ClinicFixture;
  let quiet: ClinicFixture;
  const users: string[] = [];
  const callers = {} as Record<"doctor" | "reception" | "bot" | "otherReception", CallerContext>;
  const sends: unknown[][] = [];
  const deps: OutboundDeps = {
    sendTemplate: async (...args) => { sends.push(args); return { externalMessageId: `wamid.${randomUUID()}` }; },
    sendText: async (...args) => { sends.push(args); return { externalMessageId: `wamid.${randomUUID()}` }; },
  };
  const as = <T>(fixture: ClinicFixture, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(fixture.tenantId, actorFor(fixture.userId), fn);

  async function member(fixture: ClinicFixture, role: "RECEPTIONIST" | "AI_AGENT" | "ADMIN"): Promise<CallerContext> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as(fixture, (tx) => tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) }));
    return { tenantId: fixture.tenantId, actor: actorFor(userId), role, membershipId };
  }
  const setCap = (cap: number) => as(clinic, (tx) => tx.doctorServiceCap.updateMany({ where: { doctorId: clinic.doctorId }, data: { cap } }));
  const staffSlots = async (date: string) => {
    const offered = await findAvailableSlots(callers.reception, { doctorId: clinic.doctorId, serviceId: clinic.serviceId, date, channel: "STAFF", now: new Date() });
    if (!offered.ok) throw new Error(`no slots: ${offered.code}`);
    // One after another, never overlapping: the slot guard would otherwise refuse the second for the wrong reason.
    const apart: typeof offered.slots = [];
    for (const slot of offered.slots) if (apart.every((taken) => slot.start >= taken.end)) apart.push(slot);
    return apart;
  };
  const book = (caller: CallerContext, token: string) =>
    bookAppointment(caller, { slotToken: token, patientId: clinic.patientId, source: "RECEPTION", now: new Date() });
  const confirmations = (appointmentId: string) =>
    as(clinic, (tx) => tx.outboundMessageIntent.findMany({ where: { appointmentId, kind: "BOOKING_CONFIRMED" } }));

  beforeAll(async () => {
    process.env["WHATSAPP_ACCESS_TOKEN"] = "test-token";
    process.env["BOT_CREDENTIAL_ID"] = "test-credential";
    process.env["BOT_CREDENTIAL_SECRET"] = "test-secret";
    delete process.env["WHATSAPP_BOOKING_CONFIRMED_TEMPLATE"];
    clinic = await seedClinic();
    quiet = await seedClinic();
    for (const fixture of [clinic, quiet]) {
      await as(fixture, async (tx) => {
        await tx.tenant.update({ where: { id: fixture.tenantId }, data: { bookingHorizonDays: 120, timezone: "Africa/Cairo" } });
        await tx.scheduleTemplate.create({
          data: injected({ id: randomUUID(), branchId: fixture.branchId, doctorId: fixture.doctorId, weekday: WEEKDAY,
            startTime: new Date("1970-01-01T08:00:00Z"), endTime: new Date("1970-01-01T12:00:00Z"), validFrom: new Date("2020-01-01") }),
        });
      });
    }
    await as(clinic, async (tx) => {
      await tx.tenant.update({ where: { id: clinic.tenantId }, data: { whatsappPhoneNumberId: `pn-${randomUUID()}` } });
      await tx.doctorServiceCap.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, branchId: clinic.branchId, weekday: WEEKDAY, serviceId: clinic.serviceId, cap: 1 }) });
      await tx.consent.create({ data: injected({ id: randomUUID(), patientId: clinic.patientId, purpose: "WHATSAPP_COMMS", granted: true, grantedAt: new Date(), capturedByUserId: clinic.userId, source: "WHATSAPP_CHAT", evidence: {} }) });
    });
    callers.doctor = { tenantId: clinic.tenantId, actor: actorFor(clinic.userId), role: "DOCTOR", membershipId: clinic.membershipId };
    callers.reception = await member(clinic, "RECEPTIONIST");
    callers.otherReception = await member(clinic, "RECEPTIONIST");
    callers.bot = await member(clinic, "AI_AGENT");
  });

  afterAll(async () => {
    delete process.env["WHATSAPP_BOOKING_CONFIRMED_TEMPLATE"];
    await teardownClinic(clinic);
    await teardownClinic(quiet);
    for (const userId of users) await deleteTestUser(userId);
    await prisma.$disconnect();
  });

  test("a chatbot booking beyond the cap is refused, offered the next days with room, and is never shown the full day", async () => {
    const date = dateN(0);
    const [first, second] = await staffSlots(date);
    expect(await book(callers.reception, first!.token)).toMatchObject({ ok: true, pendingApproval: false });
    const botOffer = await findAvailableSlots(callers.bot, { doctorId: clinic.doctorId, serviceId: clinic.serviceId, date, channel: "PATIENT", now: new Date() });
    expect(botOffer).toMatchObject({ ok: true, slots: [] });
    const refused = await bookAppointment(callers.bot, { slotToken: second!.token, patientId: clinic.patientId, source: "WHATSAPP", now: new Date() });
    expect(refused).toMatchObject({ ok: false, code: "SERVICE_DAY_CAP_REACHED", params: { at: date, limit: 1 } });
    expect(refused.ok ? [] : refused.params.days?.[0]).toBe(dateN(1));
  });

  test("a reception booking beyond the cap is created pending, notifies the doctor, holds its slot against the chatbot, and confirms nothing", async () => {
    const [first, second] = await staffSlots(dateN(1));
    const ordinary = await book(callers.reception, first!.token);
    const pending = await book(callers.reception, second!.token);
    expect(ordinary).toMatchObject({ ok: true, pendingApproval: false });
    expect(pending).toMatchObject({ ok: true, pendingApproval: true });
    if (!ordinary.ok || !pending.ok) throw new Error("unbooked");
    expect(await confirmations(ordinary.appointmentId)).toHaveLength(1);
    expect(await confirmations(pending.appointmentId)).toHaveLength(0);
    expect(await as(clinic, (tx) => tx.notification.count({ where: { kind: "BOOKING_PENDING_APPROVAL", appointmentId: pending.appointmentId } }))).toBe(1);
    expect((await listPendingBookings(callers.doctor, new Date())).find((row) => row.appointmentId === pending.appointmentId))
      .toMatchObject({ requestedByName: "Test User" });
    await setCap(10);
    try {
      expect(await bookAppointment(callers.bot, { slotToken: second!.token, patientId: clinic.patientId, source: "WHATSAPP", now: new Date() }))
        .toMatchObject({ ok: false, code: "SLOT_TAKEN" });
    } finally {
      await setCap(1);
    }
  });

  test("a doctor's own booking beyond the cap is accepted as an ordinary booking", async () => {
    const [first, second] = await staffSlots(dateN(2));
    await book(callers.reception, first!.token);
    expect(await book(callers.doctor, second!.token)).toMatchObject({ ok: true, pendingApproval: false });
  });

  test("approve clears the wait and queues the confirmation; decline cancels, tells the desk, confirms nothing; only the doctor decides", async () => {
    const [first, second, third] = await staffSlots(dateN(3));
    await book(callers.reception, first!.token);
    const toApprove = await book(callers.reception, second!.token);
    const toDecline = await book(callers.reception, third!.token);
    if (!toApprove.ok || !toDecline.ok) throw new Error("unbooked");
    expect(await decideBooking(callers.otherReception, toApprove.appointmentId, "APPROVE", new Date())).toMatchObject({ ok: false, code: "NOT_APPOINTMENT_DOCTOR" });

    expect(await decideBooking(callers.doctor, toApprove.appointmentId, "APPROVE", new Date())).toEqual({ ok: true });
    const approved = await as(clinic, (tx) => tx.appointment.findUniqueOrThrow({ where: { id: toApprove.appointmentId } }));
    expect({ status: approved.status, pending: approved.pendingApprovalSince }).toEqual({ status: "BOOKED", pending: null });
    expect(await confirmations(toApprove.appointmentId)).toHaveLength(1);
    expect(await decideBooking(callers.doctor, toApprove.appointmentId, "APPROVE", new Date())).toMatchObject({ ok: false, code: "BOOKING_NOT_PENDING" });

    expect(await decideBooking(callers.doctor, toDecline.appointmentId, "DECLINE", new Date())).toEqual({ ok: true });
    const declined = await as(clinic, (tx) => tx.appointment.findUniqueOrThrow({ where: { id: toDecline.appointmentId } }));
    expect({ status: declined.status, reason: declined.cancellationReason }).toEqual({ status: "CANCELLED", reason: DECLINED_REASON });
    expect(await confirmations(toDecline.appointmentId)).toHaveLength(0);
    expect(await as(clinic, (tx) => tx.notification.count({ where: { kind: "BOOKING_DECLINED", appointmentId: toDecline.appointmentId } }))).toBe(1);
  });

  test("a cancelled booking frees its place: the next desk booking is ordinary again", async () => {
    const [first, second] = await staffSlots(dateN(4));
    const taken = await book(callers.reception, first!.token);
    if (!taken.ok) throw new Error("unbooked");
    expect(await changeAppointmentStatus(callers.reception, taken.appointmentId, "CANCEL", { reason: "patient asked", now: new Date() })).toMatchObject({ ok: true });
    expect(await book(callers.reception, second!.token)).toMatchObject({ ok: true, pendingApproval: false });
  });

  test("Q5: a pending patient can be checked in and stays pending; starting the visit approves it", async () => {
    const start = new Date(Date.now() + 5 * 60_000);
    const id = randomUUID();
    await as(clinic, (tx) => tx.appointment.create({
      data: injected({ id, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
        scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "BOOKED", source: "RECEPTION",
        pendingApprovalSince: new Date(), createdBy: clinic.userId, updatedBy: clinic.userId, allowOverlap: true }),
    }));
    expect(await checkIn(callers.reception, { appointmentId: id, expectedStatus: "BOOKED", now: new Date() })).toMatchObject({ ok: true });
    const arrived = await as(clinic, (tx) => tx.appointment.findUniqueOrThrow({ where: { id } }));
    expect({ status: arrived.status, pending: arrived.pendingApprovalSince !== null }).toEqual({ status: "WAITING", pending: true });
    expect(await startConsultation(callers.doctor, { appointmentId: id, expectedStatus: "WAITING", now: new Date() })).toMatchObject({ ok: true });
    expect((await as(clinic, (tx) => tx.appointment.findUniqueOrThrow({ where: { id } }))).pendingApprovalSince).toBeNull();
  });

  test("a reception booking's confirmation is sent only once its template is named in the environment", async () => {
    const [slot] = await staffSlots(dateN(5));
    const booked = await book(callers.reception, slot!.token);
    if (!booked.ok) throw new Error("unbooked");
    const [intent] = await confirmations(booked.appointmentId);
    sends.length = 0;
    expect(await sendIntent(intent!.id, clinic.tenantId, new Date(), deps)).toEqual({ result: "waiting" });
    expect(sends).toHaveLength(0);
    process.env["WHATSAPP_BOOKING_CONFIRMED_TEMPLATE"] = "booking_confirmed_as_approved";
    expect(await sendIntent(intent!.id, clinic.tenantId, new Date(), deps)).toEqual({ result: "sent" });
    expect(sends).toHaveLength(1);
    expect((sends[0]![2] as { name: string }).name).toBe("booking_confirmed_as_approved");
    delete process.env["WHATSAPP_BOOKING_CONFIRMED_TEMPLATE"];
  });

  test("a day off with no WhatsApp connection still blocks the day, cancels its bookings, and says nobody was messaged", async () => {
    const admin = await member(quiet, "ADMIN");
    const date = dateN(6);
    const ids = [randomUUID(), randomUUID()];
    await as(quiet, (tx) => tx.appointment.createMany({
      data: ids.map((id, i) => injected({ id, branchId: quiet.branchId, patientId: quiet.patientId, doctorId: quiet.doctorId, serviceId: quiet.serviceId,
        scheduledStart: new Date(`${date}T0${8 + i}:00:00Z`), scheduledEnd: new Date(`${date}T0${8 + i}:20:00Z`), status: "BOOKED", source: "RECEPTION",
        createdBy: quiet.userId, updatedBy: quiet.userId })),
    }));
    expect(await previewDayOff(admin, quiet.doctorId, date, new Date())).toEqual({ ok: true, value: { date, to: date, days: 1, bookings: 2, willMessage: 0, cannotMessage: 2, connected: false } });
    expect(await declareDayOff(admin, quiet.doctorId, date, new Date())).toEqual({ ok: true, value: { date, to: date, days: 1, cancelled: 2, messaged: 0, notMessaged: 2, connected: false } });
    const blocked = await as(quiet, (tx) => tx.scheduleException.findFirst({ where: { doctorId: quiet.doctorId, date: new Date(`${date}T00:00:00Z`), type: "BLOCKED", startTime: null } }));
    expect(blocked?.reason).toBe(DAY_OFF_REASON);
    const rows = await as(quiet, (tx) => tx.appointment.findMany({ where: { id: { in: ids } }, select: { status: true, cancellationReason: true } }));
    expect(rows).toEqual([{ status: "CANCELLED", cancellationReason: DAY_OFF_REASON }, { status: "CANCELLED", cancellationReason: DAY_OFF_REASON }]);
    expect(await as(quiet, (tx) => tx.outboundMessageIntent.count({ where: { appointmentId: { in: ids } } }))).toBe(0);
    expect(await declareDayOff(admin, quiet.doctorId, iso(new Date(Date.now() - 2 * DAY_MS)), new Date())).toMatchObject({ ok: false, code: "DAY_OFF_IN_PAST" });
  });

  // Ruled 2026-11-26: «حجز إجازة» books leave from a start date to an end date, every day blocked and every booking cancelled, at once.
  test("leave over a range of days blocks each day and cancels the bookings on all of them, in one action", async () => {
    const admin = await member(quiet, "ADMIN");
    const from = dateN(8);
    const to = iso(new Date(new Date(`${from}T00:00:00Z`).getTime() + 2 * DAY_MS));
    const ids = [randomUUID(), randomUUID()];
    await as(quiet, (tx) => tx.appointment.createMany({
      data: [from, to].map((date, i) => injected({ id: ids[i]!, branchId: quiet.branchId, patientId: quiet.patientId, doctorId: quiet.doctorId, serviceId: quiet.serviceId,
        scheduledStart: new Date(`${date}T09:00:00Z`), scheduledEnd: new Date(`${date}T09:20:00Z`), status: "BOOKED", source: "RECEPTION", createdBy: quiet.userId, updatedBy: quiet.userId })),
    }));
    expect(await previewDayOff(admin, quiet.doctorId, from, new Date(), to)).toEqual({ ok: true, value: { date: from, to, days: 3, bookings: 2, willMessage: 0, cannotMessage: 2, connected: false } });
    expect(await declareDayOff(admin, quiet.doctorId, from, new Date(), to)).toEqual({ ok: true, value: { date: from, to, days: 3, cancelled: 2, messaged: 0, notMessaged: 2, connected: false } });
    const blocked = await as(quiet, (tx) => tx.scheduleException.findMany({
      where: { doctorId: quiet.doctorId, date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) }, type: "BLOCKED", startTime: null }, select: { reason: true } }));
    expect(blocked).toEqual([{ reason: DAY_OFF_REASON }, { reason: DAY_OFF_REASON }, { reason: DAY_OFF_REASON }]);
    expect(await as(quiet, (tx) => tx.appointment.count({ where: { id: { in: ids }, status: "CANCELLED", cancellationReason: DAY_OFF_REASON } }))).toBe(2);
    expect(await previewDayOff(admin, quiet.doctorId, to, new Date(), from)).toMatchObject({ ok: false, code: "INVALID_FIELD", params: { field: "endsOn" } });
    const far = iso(new Date(new Date(`${from}T00:00:00Z`).getTime() + 70 * DAY_MS));
    expect(await previewDayOff(admin, quiet.doctorId, from, new Date(), far)).toMatchObject({ ok: false, code: "INVALID_FIELD", params: { field: "endsOn" } });
  });

  test("a day off with a connection messages each opted-in patient once, through the held day-off notice", async () => {
    const date = dateN(7);
    const [slot] = await staffSlots(date);
    const booked = await book(callers.reception, slot!.token);
    if (!booked.ok) throw new Error("unbooked");
    const admin = await member(clinic, "ADMIN");
    expect(await declareDayOff(admin, clinic.doctorId, date, new Date())).toEqual({ ok: true, value: { date, to: date, days: 1, cancelled: 1, messaged: 1, notMessaged: 0, connected: true } });
    expect(await as(clinic, (tx) => tx.outboundMessageIntent.count({ where: { appointmentId: booked.appointmentId, kind: "DOCTOR_DAY_OFF" } }))).toBe(1);
  });
});
