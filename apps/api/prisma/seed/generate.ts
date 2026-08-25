import { uuidv7 } from "uuidv7";
import type { ClinicBlueprint } from "./blueprint.ts";
import { WORKING_WEEKDAYS } from "./blueprint.ts";
import {
  ADDRESSES,
  BOOKING_NOTES,
  CANCELLATION_REASONS,
  COMPLAINTS,
  FAMILY_NAMES,
  FEMALE_GIVEN_NAMES,
  MALE_GIVEN_NAMES,
} from "./arabic-names.ts";
import type { Prng } from "./prng.ts";
import type { SeededStaff } from "./seed-staff.ts";
import { zonedWallClockToUtc } from "./zoned-time.ts";

/**
 * The pure half of the seed: given a blueprint, a PRNG and a reference date, what patients and
 * appointments exist. No database, no Prisma client, no environment.
 *
 * Split out of seed-clinical.ts on 2026-08-25 for the same reason
 * `modules/appointments/domain/` has zero I/O (CLAUDE.md): these are the functions worth testing
 * directly, and they cannot be tested directly if importing them starts a database client.
 *
 * That was not theoretical. `test/unit/seed-determinism.spec.ts` imported these from
 * seed-clinical.ts, which imports `withTenant` -> `client.ts`, which reads APP_DATABASE_URL at
 * module scope and throws when it is unset. It passed locally, where `apps/api/.env` is loaded by
 * `dotenv/config`, and failed on CI, which has no `.env` -- the exact failure mode PHASE-1.md
 * records three previous instances of. `npm run test:no-dotenv` now reproduces it locally.
 *
 * Nothing here may import from `src/prisma/`. The `SeededStaff` import above is `import type`,
 * which is erased at compile time and creates no runtime dependency; keep it that way.
 */

const APPOINTMENT_HISTORY_DAYS = 90;
const APPOINTMENT_FUTURE_DAYS = 14;
const BOOKING_RATE = 0.55;

/**
 * The share of seeded patients who have an English name recorded at all.
 *
 * Deliberately a minority. Most Egyptian clinics record Arabic only -- an English name turns up
 * when someone copied it off a passport -- so a seed where half the patients had one would let a
 * screen that only renders `full_name_en` look fine in review and then be empty in production.
 * The majority of NULLs is the case worth testing against (SCHEMA-DECISIONS.md D19).
 */
const ENGLISH_NAME_RATE = 0.2;

export interface GeneratedPatient {
  id: string;
  contactId: string;
  fullName: string;
  /** The Latin spelling a human would have entered, or null -- which is the common case. */
  fullNameEn: string | null;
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
    const parts = rng.chance(0.8) ? [given, fathersName, family] : [given, family];

    // Built from the same name parts, so the two columns describe one person. A patient whose
    // Arabic name is محمد أحمد الشناوي is Mohamed Ahmed El Shennawy and never someone else.
    const hasEnglishName = rng.chance(ENGLISH_NAME_RATE);

    patients.push({
      id: uuidv7(),
      contactId: uuidv7(),
      fullName: parts.map((part) => part.ar).join(" "),
      fullNameEn: hasEnglishName ? parts.map((part) => part.en).join(" ") : null,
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
