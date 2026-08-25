import { uuidv7 } from "uuidv7";
import type { Prisma } from "../../src/generated/prisma/client.ts";
import { type Injectable, injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";
import type { ClinicBlueprint } from "./blueprint.ts";
import { WORKING_WEEKDAYS } from "./blueprint.ts";
import {
  ADDRESSES,
  BOOKING_NOTES,
  CANCELLATION_REASONS,
  COMPLAINTS,
  DIAGNOSES,
  DOCTOR_NOTES,
  FAMILY_NAMES,
  FEMALE_GIVEN_NAMES,
  MALE_GIVEN_NAMES,
  TREATMENT_PLANS,
} from "./arabic-names.ts";
import { Prng } from "./prng.ts";
import type { SeededStaff } from "./seed-staff.ts";
import { zonedWallClockToUtc } from "./zoned-time.ts";

/**
 * Volume data: patients, and three months of appointments with the visits and payments that
 * follow from them.
 *
 * Everything here is written inside withTenant() with the system actor, in chunks. The chunking is
 * not cosmetic -- see CHUNK_SIZE below.
 */

/**
 * Rows per transaction.
 *
 * withTenant() wraps its callback in `prisma.$transaction()`, whose default timeout is five
 * seconds. Seeding a clinic in one call comfortably exceeds that: each insert also fires the audit
 * trigger, so the real write volume is roughly double the row count. Rather than widen the
 * timeout -- which would mean changing withTenant()'s signature for the benefit of a dev script,
 * and weakening a limit that exists to stop production transactions holding locks -- the seed
 * fits itself to the guarantee and commits in batches.
 *
 * The trade-off is honest and worth stating: a failure midway leaves a partially seeded clinic
 * rather than nothing. That is acceptable precisely because seeding is not reversible anyway (see
 * index.ts), and the recovery for both cases is identical: reset the database and re-run.
 */
const CHUNK_SIZE = 150;

const APPOINTMENT_HISTORY_DAYS = 90;
const APPOINTMENT_FUTURE_DAYS = 14;
const BOOKING_RATE = 0.55;

async function inChunks<T>(
  items: readonly T[],
  tenantId: string,
  actor: ActorContext,
  write: (tx: Parameters<Parameters<typeof withTenant>[2]>[0], batch: T[]) => Promise<void>,
): Promise<void> {
  for (let start = 0; start < items.length; start += CHUNK_SIZE) {
    const batch = items.slice(start, start + CHUNK_SIZE);
    await withTenant(tenantId, actor, async (tx) => {
      await write(tx, batch);
    });
  }
}

export interface GeneratedPatient {
  id: string;
  contactId: string;
  fullName: string;
  phoneE164: string;
  gender: string;
  address: string;
}

export function generatePatients(clinic: ClinicBlueprint, rng: Prng, phoneBase: number): GeneratedPatient[] {
  const patients: GeneratedPatient[] = [];
  for (let index = 0; index < clinic.patientCount; index += 1) {
    const isMale = rng.chance(0.5);
    const given = rng.pick(isMale ? MALE_GIVEN_NAMES : FEMALE_GIVEN_NAMES);
    const fathersName = rng.pick(MALE_GIVEN_NAMES);
    const family = rng.pick(FAMILY_NAMES);
    // A minority of Egyptian records carry only two name parts; including some keeps column
    // widths honest rather than uniformly long.
    const fullName = rng.chance(0.8) ? `${given} ${fathersName} ${family}` : `${given} ${family}`;

    patients.push({
      id: uuidv7(),
      contactId: uuidv7(),
      fullName,
      phoneE164: `+2010${String(phoneBase + index).padStart(8, "0")}`,
      gender: isMale ? "MALE" : "FEMALE",
      address: rng.pick(ADDRESSES),
    });
  }
  return patients;
}

export interface GeneratedAppointment {
  id: string;
  patientId: string;
  doctorId: string;
  serviceId: string;
  servicePriceMinor: number;
  scheduledStart: Date;
  scheduledEnd: Date;
  status: "BOOKED" | "CONFIRMED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";
  source: "WHATSAPP" | "RECEPTION" | "WALK_IN" | "ONLINE";
  complaintSummary: string;
  bookingNotes: string | null;
  cancellationReason: string | null;
}

/**
 * Walks the calendar day by day, doctor by doctor, filling each working shift with back-to-back
 * candidate slots and booking some of them.
 *
 * Slots advance by the chosen service's own duration and skip the doctor's break, so two
 * appointments for the same doctor can never overlap. That is not a stylistic choice: `appointments`
 * carries an exclusion constraint (`no_double_booking`, on tenant + doctor + time range) which
 * rejects an overlapping pair outright. Generating times randomly and hoping would fail the seed
 * partway through, unpredictably.
 */
export function generateAppointments(
  clinic: ClinicBlueprint,
  staff: SeededStaff,
  rng: Prng,
  patients: readonly GeneratedPatient[],
  referenceDate: Date,
): GeneratedAppointment[] {
  const appointments: GeneratedAppointment[] = [];
  const firstDay = new Date(referenceDate.getTime() - APPOINTMENT_HISTORY_DAYS * 86_400_000);
  const lastDay = new Date(referenceDate.getTime() + APPOINTMENT_FUTURE_DAYS * 86_400_000);

  for (const doctorKey of staff.doctorKeys) {
    const doctorId = staff.doctorIdByKey.get(doctorKey);
    const member = clinic.staff.find((candidate) => candidate.key === doctorKey);
    if (doctorId === undefined || member?.doctor === undefined) continue;
    const { shift, break: lunch } = member.doctor;

    for (let day = new Date(firstDay); day <= lastDay; day = new Date(day.getTime() + 86_400_000)) {
      const weekday = day.getUTCDay();
      if (!WORKING_WEEKDAYS.includes(weekday as (typeof WORKING_WEEKDAYS)[number])) continue;

      const year = day.getUTCFullYear();
      const month = day.getUTCMonth() + 1;
      const date = day.getUTCDate();

      let minutes = shift.startHour * 60 + shift.startMinute;
      const shiftEnd = shift.endHour * 60 + shift.endMinute;
      const breakStart = lunch.startHour * 60 + lunch.startMinute;
      const breakEnd = lunch.endHour * 60 + lunch.endMinute;

      while (minutes < shiftEnd) {
        const serviceIndex = rng.int(0, staff.serviceIds.length - 1);
        const duration = staff.serviceDurations[serviceIndex] ?? 30;
        const price = staff.servicePrices[serviceIndex] ?? 0;
        const serviceId = staff.serviceIds[serviceIndex];
        const slotEnd = minutes + duration;

        if (minutes < breakEnd && slotEnd > breakStart) {
          minutes = breakEnd;
          continue;
        }
        if (slotEnd > shiftEnd || serviceId === undefined) break;

        if (rng.chance(BOOKING_RATE)) {
          const scheduledStart = zonedWallClockToUtc(
            year, month, date, Math.floor(minutes / 60), minutes % 60, clinic.timezone,
          );
          const scheduledEnd = new Date(scheduledStart.getTime() + duration * 60_000);
          const isPast = scheduledEnd < referenceDate;
          const status = isPast
            ? rng.weighted([["COMPLETED", 72], ["CANCELLED", 16], ["NO_SHOW", 12]] as const)
            : rng.weighted([["BOOKED", 60], ["CONFIRMED", 40]] as const);
          const patient = rng.pick(patients);

          appointments.push({
            id: uuidv7(),
            patientId: patient.id,
            doctorId,
            serviceId,
            servicePriceMinor: price,
            scheduledStart,
            scheduledEnd,
            status,
            source: rng.weighted([["WHATSAPP", 45], ["RECEPTION", 35], ["WALK_IN", 15], ["ONLINE", 5]] as const),
            complaintSummary: rng.pick(COMPLAINTS),
            bookingNotes: rng.chance(0.35) ? rng.pick(BOOKING_NOTES) : null,
            cancellationReason: status === "CANCELLED" ? rng.pick(CANCELLATION_REASONS) : null,
          });
        }
        minutes = slotEnd;
      }
    }
  }

  return appointments;
}

export interface ClinicalTotals {
  patients: number;
  appointments: number;
  visits: number;
  payments: number;
}

export async function seedClinical(
  clinic: ClinicBlueprint,
  staff: SeededStaff,
  actor: ActorContext,
  referenceDate: Date,
  phoneBase: number,
): Promise<ClinicalTotals> {
  const rng = new Prng(clinic.randomSeed);
  const { tenantId, receptionUserId } = staff;

  const patients = generatePatients(clinic, rng, phoneBase);

  await inChunks(patients, tenantId, actor, async (tx, batch) => {
    await tx.contact.createMany({
      data: batch.map((patient) =>
        injected({
          id: patient.contactId,
          phoneE164: patient.phoneE164,
          whatsappOptIn: true,
        }),
      ),
    });
  });

  await inChunks(patients, tenantId, actor, async (tx, batch) => {
    await tx.patient.createMany({
      data: batch.map((patient) =>
        injected({
          id: patient.id,
          contactId: patient.contactId,
          // Seeded names are Arabic. full_name_en and name_search_latin stay NULL until the seed
          // rewrite (SCHEMA-DECISIONS.md D19); name_search_ar is generated by Postgres.
          fullNameAr: patient.fullName,
          phoneE164: patient.phoneE164,
          gender: patient.gender,
          address: patient.address,
          relationshipToContact: "SELF",
          status: "ACTIVE",
        }),
      ),
    });
  });

  const appointments = generateAppointments(clinic, staff, rng, patients, referenceDate);

  await inChunks(appointments, tenantId, actor, async (tx, batch) => {
    await tx.appointment.createMany({
      data: batch.map((appointment) =>
        injected({
          id: appointment.id,
          patientId: appointment.patientId,
          doctorId: appointment.doctorId,
          serviceId: appointment.serviceId,
          scheduledStart: appointment.scheduledStart,
          scheduledEnd: appointment.scheduledEnd,
          status: appointment.status,
          source: appointment.source,
          complaintSummary: appointment.complaintSummary,
          bookingNotes: appointment.bookingNotes,
          cancellationReason: appointment.cancellationReason,
          createdBy: receptionUserId,
          updatedBy: receptionUserId,
          arrivedAt: appointment.status === "COMPLETED" ? appointment.scheduledStart : null,
          consultationStartedAt: appointment.status === "COMPLETED" ? appointment.scheduledStart : null,
          consultationEndedAt: appointment.status === "COMPLETED" ? appointment.scheduledEnd : null,
        }),
      ),
    });
  });

  // One CREATED event per appointment, plus a STATUS_CHANGED for anything that moved off BOOKED.
  // appointment_events is append-only (D5), so these can never be edited or removed afterwards.
  const events = appointments.flatMap((appointment): Injectable<Prisma.AppointmentEventCreateManyInput>[] => {
    const created: Injectable<Prisma.AppointmentEventCreateManyInput> = {
      id: uuidv7(),
      appointmentId: appointment.id,
      eventType: "CREATED" as const,
      fromStatus: null,
      toStatus: "BOOKED" as const,
      actorUserId: receptionUserId,
      reason: null as string | null,
    };
    if (appointment.status === "BOOKED") return [created];
    return [
      created,
      {
        id: uuidv7(),
        appointmentId: appointment.id,
        eventType: "STATUS_CHANGED" as const,
        fromStatus: "BOOKED" as const,
        toStatus: appointment.status,
        actorUserId: receptionUserId,
        reason: appointment.cancellationReason,
      },
    ];
  });

  await inChunks(events, tenantId, actor, async (tx, batch) => {
    await tx.appointmentEvent.createMany({ data: batch.map((event) => injected(event)) });
  });

  const completed = appointments.filter((appointment) => appointment.status === "COMPLETED");

  const visits = completed.map((appointment) => {
    const doctorUserKey = staff.doctorKeys.find((key) => staff.doctorIdByKey.get(key) === appointment.doctorId);
    const createdBy = (doctorUserKey && staff.userIdByKey.get(doctorUserKey)) ?? receptionUserId;
    const followUpDays = rng.chance(0.45) ? rng.pick([7, 14, 30, 60]) : null;
    return {
      id: uuidv7(),
      appointment,
      // `id` is deliberately absent here and supplied at the write below, from the id generated
      // alongside this row -- payments reference it, so it has to exist before the visit is
      // written. Injectable<> makes it optional rather than requiring a placeholder value.
      row: {
        patientId: appointment.patientId,
        doctorId: appointment.doctorId,
        appointmentId: appointment.id,
        complaint: appointment.complaintSummary,
        examination: rng.pick(DOCTOR_NOTES),
        diagnosis: rng.pick(DIAGNOSES),
        treatmentPlan: rng.pick(TREATMENT_PLANS),
        doctorNotes: rng.chance(0.6) ? rng.pick(DOCTOR_NOTES) : null,
        followUpIntervalDays: followUpDays,
        followUpDate: followUpDays === null
          ? null
          : new Date(appointment.scheduledEnd.getTime() + followUpDays * 86_400_000),
        status: "COMPLETED" as const,
        completedAt: appointment.scheduledEnd,
        createdBy,
      } satisfies Injectable<Prisma.VisitCreateManyInput>,
    };
  });

  await inChunks(visits, tenantId, actor, async (tx, batch) => {
    await tx.visit.createMany({
      data: batch.map((visit) => injected({ ...visit.row, id: visit.id })),
    });
  });

  // Money is integer minor units throughout (CLAUDE.md). remainingMinor is a Postgres GENERATED
  // column and is deliberately absent -- the tenant-scoping extension rejects any write to it.
  const payments = visits.map((visit): Injectable<Prisma.PaymentCreateManyInput> => {
    const price = visit.appointment.servicePriceMinor;
    const discount = rng.chance(0.15) ? Math.round((price * rng.int(10, 30)) / 100 / 500) * 500 : 0;
    const amountDue = price - discount;
    const status = rng.weighted([["PAID", 75], ["PARTIAL", 15], ["UNPAID", 10]] as const);
    const amountPaid = status === "PAID" ? amountDue : status === "PARTIAL" ? Math.round(amountDue / 2 / 500) * 500 : 0;
    const method = rng.weighted([["CASH", 70], ["INSTAPAY", 15], ["CARD", 10], ["MOBILE_WALLET", 5]] as const);

    return {
      id: uuidv7(),
      patientId: visit.appointment.patientId,
      appointmentId: visit.appointment.id,
      visitId: visit.id,
      servicePriceMinor: price,
      discountAmountMinor: discount,
      discountReason: discount > 0 ? "خصم متابعة" : null,
      amountDueMinor: amountDue,
      amountPaidMinor: amountPaid,
      method,
      status,
      collectedByUserId: amountPaid > 0 ? receptionUserId : null,
      paidAt: amountPaid > 0 ? visit.appointment.scheduledEnd : null,
      confirmationMethod: amountPaid > 0 && method === "CASH" ? ("CASH" as const) : null,
    };
  });

  await inChunks(payments, tenantId, actor, async (tx, batch) => {
    await tx.payment.createMany({ data: batch.map((payment) => injected(payment)) });
  });

  return {
    patients: patients.length,
    appointments: appointments.length,
    visits: visits.length,
    payments: payments.length,
  };
}
