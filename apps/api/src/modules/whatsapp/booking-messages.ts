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
