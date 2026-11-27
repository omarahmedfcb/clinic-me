// SCHEDULE-DESIGN §1.3 (Q7, Q8, Q11): «إجازة اليوم». One action blocks a doctor's whole day through the ordinary exception write and cancels
// every live booking on it with «إجازة الطبيب», queueing each patient the day-off notice only where it can go (connected, opted in).
import type { RefusalParams } from "../../common/refusals.ts";
import { withTenant, type TransactionClient } from "../../prisma/with-tenant.ts";
import { changeStatusInTx } from "../appointments/appointments.service.ts";
import { transition } from "../appointments/domain/transition.ts";
import { addDays, calendarDayIn, instantsForLocal } from "../appointments/domain/zoned-time.ts";
import { queueDayOffNotice } from "../whatsapp/booking-messages.ts";
import { hasWhatsAppConsent } from "../whatsapp/outbound-messages.ts";
import { addExceptionIn, resolveWritableDoctor, type ScheduleCaller } from "./schedules.service.ts";

export const DAY_OFF_REASON = "إجازة الطبيب";

export interface DayOffSummary { date: string; to: string; days: number; bookings: number; willMessage: number; cannotMessage: number; connected: boolean }
export interface DayOffOutcome { date: string; to: string; days: number; cancelled: number; messaged: number; notMessaged: number; connected: boolean }
/** Ruled 2026-11-26: «حجز إجازة» takes a start and an end date; a range longer than this is refused rather than blocked by mistake. */
export const MAX_LEAVE_DAYS = 62;

function leaveDays(from: string, to: string): string[] | null {
  if (to < from) return null;
  const days = [from];
  while (days[days.length - 1]! < to) {
    days.push(addDays(days[days.length - 1]!, 1));
    if (days.length > MAX_LEAVE_DAYS) return null;
  }
  return days;
}

type Refused = { ok: false; code: "NOT_FOUND" | "DAY_OFF_IN_PAST" | "SCOPE_TOO_NARROW" | "INVALID_FIELD" | string; params: RefusalParams };

async function dayBookings(tx: TransactionClient, doctorId: string, date: string, timeZone: string, now: Date) {
  const start = instantsForLocal(date, 0, timeZone)[0] ?? new Date(`${date}T00:00:00Z`);
  const end = instantsForLocal(addDays(date, 1), 0, timeZone)[0] ?? new Date(start.getTime() + 86_400_000);
  const rows = await tx.appointment.findMany({
    where: { doctorId, scheduledStart: { gte: start, lt: end }, status: { notIn: ["CANCELLED", "NO_SHOW", "COMPLETED"] } },
    select: { id: true, status: true, scheduledStart: true, patientId: true, source: true, cancellationReason: true },
    orderBy: { scheduledStart: "asc" },
  });
  // Only what may still be cancelled: a patient already with the doctor is not undone by a day off.
  return rows.filter((row) => transition(row.status, "CANCEL", { reason: DAY_OFF_REASON, now, scheduledStart: row.scheduledStart }).ok);
}

async function prepare(tx: TransactionClient, caller: ScheduleCaller, doctorId: string, date: string, to: string, now: Date) {
  const days = leaveDays(date, to);
  if (days === null) return { ok: false as const, code: "INVALID_FIELD", params: { field: "endsOn" } as RefusalParams };
  const doctor = await resolveWritableDoctor(tx, caller, doctorId);
  if (doctor === null) return { ok: false as const, code: "NOT_FOUND", params: { resource: "doctor" } as RefusalParams };
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { timezone: true, whatsappPhoneNumberId: true } });
  if (date < calendarDayIn(now, tenant.timezone)) return { ok: false as const, code: "DAY_OFF_IN_PAST", params: { at: date } };
  const bookings = [];
  for (const day of days) bookings.push(...(await dayBookings(tx, doctor.id, day, tenant.timezone, now)));
  const connected = tenant.whatsappPhoneNumberId !== null;
  const reachable = new Set<string>();
  if (connected) for (const booking of bookings) if (await hasWhatsAppConsent(tx, booking.patientId)) reachable.add(booking.id);
  return { ok: true as const, doctorId: doctor.id, days, bookings, connected, reachable };
}

export async function previewDayOff(caller: ScheduleCaller, doctorId: string, date: string, now: Date, to = date): Promise<{ ok: true; value: DayOffSummary } | Refused> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const ready = await prepare(tx, caller, doctorId, date, to, now);
    if (!ready.ok) return ready;
    return {
      ok: true as const,
      value: { date, to, days: ready.days.length, bookings: ready.bookings.length, willMessage: ready.reachable.size,
        cannotMessage: ready.bookings.length - ready.reachable.size, connected: ready.connected },
    };
  });
}

export async function declareDayOff(caller: ScheduleCaller, doctorId: string, date: string, now: Date, to = date): Promise<{ ok: true; value: DayOffOutcome } | Refused> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const ready = await prepare(tx, caller, doctorId, date, to, now);
    if (!ready.ok) return ready;
    for (const day of ready.days) {
      const blocked = await addExceptionIn(tx, caller, {
        doctorId: ready.doctorId, date: day, type: "BLOCKED", startTime: null, endTime: null, reason: DAY_OFF_REASON, branchId: null, scope: null,
      });
      if (!blocked.ok) throw new LeaveRefused(blocked);
    }
    let messaged = 0;
    let cancelled = 0;
    for (const booking of ready.bookings) {
      const done = await changeStatusInTx(tx, caller, booking, "CANCEL", { reason: DAY_OFF_REASON, now });
      if (!done.ok) continue;
      cancelled += 1;
      if (ready.reachable.has(booking.id)) {
        await queueDayOffNotice(tx, booking, now);
        messaged += 1;
      }
    }
    return { ok: true as const, value: { date, to, days: ready.days.length, cancelled, messaged, notMessaged: cancelled - messaged, connected: ready.connected } };
  }).catch((error: unknown) => {
    if (error instanceof LeaveRefused) return error.refusal;
    throw error;
  });
}

/** Thrown out of the transaction so a day refused mid-range rolls back the days already blocked. */
class LeaveRefused extends Error {
  constructor(readonly refusal: Refused) { super(refusal.code); }
}
