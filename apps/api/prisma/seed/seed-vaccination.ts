// CHARTS-DESIGN V: a 14-month-old whose record holds every dose to 9 months (two given at a MoH office), MMR 1 and the first polio
// booster overdue, and an optional PCV dose whose next-dose reminder waits for a template. Waiting today; never reads the clock.
import { uuidv7 } from "uuidv7";
import { latinSearchKey } from "../../src/modules/patients/domain/transliterate.ts";
import { dueDate, SCHEDULE } from "../../src/modules/vaccinations/schedule.ts";
import { scheduleVaccineReminder } from "../../src/modules/vaccinations/vaccine-reminders.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";
import type { ClinicBlueprint } from "./blueprint.ts";
import type { SeededStaff } from "./seed-staff.ts";
import { dateOnly, zonedWallClockToUtc } from "./zoned-time.ts";

const GIVEN = ["HEPB_0", "BCG", "OPV_1", "HEXA_1", "OPV_2", "HEXA_2", "OPV_3", "HEXA_3", "OPV_4"];
const AT_MOH_OFFICE = new Set(["HEPB_0", "BCG"]);

function clinicDay(instant: Date, timeZone: string, daysAgo: number) {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant).split("-").map(Number) as [number, number, number];
  const day = new Date(Date.UTC(y, m - 1, d - daysAgo));
  return { y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate(), iso: day.toISOString().slice(0, 10) };
}

export async function seedVaccinationStory(clinic: ClinicBlueprint, staff: SeededStaff, actor: ActorContext, referenceDate: Date): Promise<void> {
  const story = clinic.vaccinationStory;
  if (story === undefined) return;
  const doctorId = staff.doctorIdByKey.get(story.doctorKey) as string;
  const doctorUserId = staff.userIdByKey.get(story.doctorKey) as string;
  const today = clinicDay(referenceDate, clinic.timezone, 0);
  const birth = new Date(Date.UTC(today.y, today.m - 1 - story.ageMonths, Math.min(today.d, 28))).toISOString().slice(0, 10);
  const [by, bm, bd] = birth.split("-").map(Number) as [number, number, number];

  await withTenant(staff.tenantId, actor, async (tx) => {
    const [contactId, patientId] = [uuidv7(), uuidv7()];
    await tx.contact.create({ data: injected({ id: contactId, phoneE164: story.phoneE164, whatsappOptIn: true }) });
    await tx.patient.create({
      data: injected({
        id: patientId, contactId, fullNameAr: story.fullName, fullNameEn: story.fullNameEn, nameSearchLatin: latinSearchKey(story.fullName, story.fullNameEn),
        phoneE164: story.phoneE164, gender: story.gender, dateOfBirth: dateOnly(by, bm, bd), nationality: "EG", relationshipToContact: "CHILD", status: "ACTIVE",
      }),
    });
    await tx.consent.create({
      data: injected({ id: uuidv7(), patientId, purpose: "WHATSAPP_COMMS", granted: true, grantedAt: referenceDate, capturedByUserId: staff.receptionUserId, source: "DESK_VERBAL", evidence: { method: "seed" } }),
    });

    for (const code of GIVEN) {
      const dose = SCHEDULE.compulsory.find((candidate) => candidate.code === code)!;
      const on = dueDate(birth, dose.at);
      const entry = (givenOn: string, createdAt: string, reason: string | null) => tx.vaccinationEntry.create({
        data: injected({
          id: uuidv7(), patientId, doseKey: code, scheduleVersion: SCHEDULE.header.version, kind: "COMPULSORY", vaccineName: dose.nameEn,
          dueOn: null, given: true, givenOn: new Date(`${givenOn}T00:00:00Z`), givenAt: AT_MOH_OFFICE.has(code) ? "MOH_OFFICE" : "THIS_CLINIC",
          nextDoseOn: null, reason, recordedByUserId: doctorUserId, createdAt: new Date(`${on}T${createdAt}:00Z`),
        }),
      });
      if (code === "BCG") await entry(dueDate(on, { days: 1 }), "09:00", null);
      await entry(on, code === "BCG" ? "10:00" : "09:00", code === "BCG" ? "تاريخ مقروء خطأ من كارت التطعيم" : null);
    }
    const pcvNext = clinicDay(referenceDate, clinic.timezone, -3).iso;
    await tx.vaccinationEntry.create({
      data: injected({
        id: uuidv7(), patientId, doseKey: "opt:PCV_3", scheduleVersion: SCHEDULE.header.version, kind: "OPTIONAL", vaccineName: "Pneumococcal (PCV), Dose 3",
        dueOn: null, given: true, givenOn: new Date(`${dueDate(birth, { months: 6 })}T00:00:00Z`), givenAt: "THIS_CLINIC",
        nextDoseOn: new Date(`${pcvNext}T00:00:00Z`), recordedByUserId: doctorUserId,
      }),
    });
    await scheduleVaccineReminder(tx, { patientId, doseKey: "opt:PCV_3", nextDoseOn: pcvNext, timeZone: clinic.timezone });

    const start = zonedWallClockToUtc(today.y, today.m, today.d, 12, 0, clinic.timezone);
    const appointmentId = uuidv7();
    const arrived = new Date(Math.min(start.getTime() - 10 * 60_000, referenceDate.getTime()));
    await tx.appointment.create({
      data: injected({
        id: appointmentId, branchId: staff.branchId, patientId, doctorId, serviceId: staff.serviceIds[0] as string, quotedPriceMinor: staff.servicePrices[0] as number,
        scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "WAITING", source: "RECEPTION", complaintSummary: "Vaccination review",
        createdBy: staff.receptionUserId, updatedBy: staff.receptionUserId, arrivedAt: arrived, waitingStartedAt: arrived,
      }),
    });
    await tx.appointmentEvent.createMany({ data: [
      injected({ id: uuidv7(), appointmentId, eventType: "CREATED", fromStatus: null, toStatus: "BOOKED", actorUserId: staff.receptionUserId, reason: null }),
      injected({ id: uuidv7(), appointmentId, eventType: "STATUS_CHANGED", fromStatus: "BOOKED", toStatus: "WAITING", actorUserId: staff.receptionUserId, reason: null }),
    ] });
  });
}
