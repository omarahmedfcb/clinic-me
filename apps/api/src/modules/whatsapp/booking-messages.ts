// SCHEDULE-DESIGN Q1, Q11: the confirmation a desk booking (or the doctor's approval of one) owes the patient, and the notice a day off
// owes each cancelled booking. Queued as intents inside the caller's transaction; the worker holds them until their template is named.
import { uuidv7 } from "uuidv7";
import type { Prisma } from "../../generated/prisma/client.ts";
import { injected } from "../../prisma/injected.ts";
import type { TransactionClient } from "../../prisma/with-tenant.ts";

export async function queueBookingConfirmation(
  tx: TransactionClient,
  appointment: { id: string; scheduledStart: Date },
  now: Date,
): Promise<void> {
  await tx.outboundMessageIntent.createMany({
    data: [injected<Prisma.OutboundMessageIntentCreateManyInput>({
      id: uuidv7(), appointmentId: appointment.id, kind: "BOOKING_CONFIRMED", dedupeKey: `confirmed:${appointment.id}`,
      nextAttemptAt: now, expiresAt: appointment.scheduledStart, appointmentStart: appointment.scheduledStart,
    })],
    skipDuplicates: true,
  });
}

export async function queueDayOffNotice(
  tx: TransactionClient,
  appointment: { id: string; scheduledStart: Date },
  now: Date,
): Promise<string> {
  const id = uuidv7();
  await tx.outboundMessageIntent.createMany({
    data: [injected<Prisma.OutboundMessageIntentCreateManyInput>({
      id, appointmentId: appointment.id, kind: "DOCTOR_DAY_OFF", dedupeKey: `day-off:${appointment.id}`,
      nextAttemptAt: now, appointmentStart: appointment.scheduledStart,
    })],
    skipDuplicates: true,
  });
  return id;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * The desk moved a booking to a new time. One notice per new time: a second move is a different notice, and the first, if still unsent,
 * is closed as stale when it is due (its appointment no longer starts when it said). It expires when the new slot begins.
 */
export async function queueRescheduleNotice(
  tx: TransactionClient,
  appointment: { id: string; scheduledStart: Date },
  now: Date,
): Promise<void> {
  await tx.outboundMessageIntent.createMany({
    data: [injected<Prisma.OutboundMessageIntentCreateManyInput>({
      id: uuidv7(), appointmentId: appointment.id, kind: "BOOKING_RESCHEDULED",
      dedupeKey: `rescheduled:${appointment.id}:${Math.floor(appointment.scheduledStart.getTime() / MINUTE_MS)}`,
      nextAttemptAt: now, expiresAt: appointment.scheduledStart, appointmentStart: appointment.scheduledStart,
    })],
    skipDuplicates: true,
  });
}

/** The desk cancelled a booking. A cancellation is terminal, so one per appointment; it expires when the cancelled slot would have begun. */
export async function queueCancellationNotice(
  tx: TransactionClient,
  appointment: { id: string; scheduledStart: Date },
  now: Date,
): Promise<void> {
  await tx.outboundMessageIntent.createMany({
    data: [injected<Prisma.OutboundMessageIntentCreateManyInput>({
      id: uuidv7(), appointmentId: appointment.id, kind: "BOOKING_CANCELLED", dedupeKey: `cancelled:${appointment.id}`,
      nextAttemptAt: now, expiresAt: appointment.scheduledStart, appointmentStart: appointment.scheduledStart,
    })],
    skipDuplicates: true,
  });
}

/** How long after being marked absent a patient can still usefully be told: the next morning is late, the next week is noise. */
export const NO_SHOW_FOLLOWUP_TTL_MS = 12 * HOUR_MS;

/** A patient marked absent. A human marks it (the queue never does), so this is sent once per appointment. */
export async function queueNoShowFollowup(
  tx: TransactionClient,
  appointment: { id: string; scheduledStart: Date },
  now: Date,
): Promise<void> {
  await tx.outboundMessageIntent.createMany({
    data: [injected<Prisma.OutboundMessageIntentCreateManyInput>({
      id: uuidv7(), appointmentId: appointment.id, kind: "NO_SHOW_FOLLOWUP", dedupeKey: `no-show:${appointment.id}`,
      nextAttemptAt: now, expiresAt: new Date(now.getTime() + NO_SHOW_FOLLOWUP_TTL_MS), appointmentStart: appointment.scheduledStart,
    })],
    skipDuplicates: true,
  });
}
