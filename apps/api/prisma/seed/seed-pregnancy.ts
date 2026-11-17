// CHARTS-DESIGN §11.6: a second pregnancy (G2 P1+0) opened by LMP and redated by an 11-week scan, with the override and its reason in the
// trail; six completed antenatal visits with vitals, one row each; and a visit waiting today. Dates count from the reference date only.
import { uuidv7 } from "uuidv7";
import { latinSearchKey } from "../../src/modules/patients/domain/transliterate.ts";
import { eddFromLmp, eddFromScan } from "../../src/modules/obstetrics/pregnancy.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";
import type { ClinicBlueprint } from "./blueprint.ts";
import type { SeededStaff } from "./seed-staff.ts";
import { dateOnly, zonedWallClockToUtc } from "./zoned-time.ts";

const WEEKS = [10, 14, 18, 22, 26, 28];
const TODAY_WEEK = 30;
const SCAN_DAYS = 11 * 7 - 9;

function clinicDate(instant: Date, timeZone: string): { y: number; m: number; d: number } {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant).split("-").map(Number) as [number, number, number];
  return { y, m, d };
}
const plusDays = (y: number, m: number, d: number, days: number) => {
  const day = new Date(Date.UTC(y, m - 1, d + days));
  return { y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate(), iso: day.toISOString().slice(0, 10) };
};

export async function seedPregnancyStory(clinic: ClinicBlueprint, staff: SeededStaff, actor: ActorContext, referenceDate: Date): Promise<void> {
  const story = clinic.pregnancyStory;
  if (story === undefined) return;
  const doctorId = staff.doctorIdByKey.get(story.doctorKey) as string;
  const doctorUserId = staff.userIdByKey.get(story.doctorKey) as string;
  const today = clinicDate(referenceDate, clinic.timezone);
  const lmp = plusDays(today.y, today.m, today.d, -TODAY_WEEK * 7);
  const scan = plusDays(lmp.y, lmp.m, lmp.d, 11 * 7);
  const at = (week: number, hour: number) => {
    const day = plusDays(lmp.y, lmp.m, lmp.d, week * 7);
    return zonedWallClockToUtc(day.y, day.m, day.d, hour, 0, clinic.timezone);
  };

  await withTenant(staff.tenantId, actor, async (tx) => {
    const free = async (day: { y: number; m: number; d: number }) => {
      for (let quarter = 9 * 4; quarter < 22 * 4; quarter += 1) {
        const start = zonedWallClockToUtc(day.y, day.m, day.d, Math.floor(quarter / 4), (quarter % 4) * 15, clinic.timezone);
        const end = new Date(start.getTime() + 20 * 60_000);
        if ((await tx.appointment.count({ where: { doctorId, scheduledStart: { lt: end }, scheduledEnd: { gt: start } } })) === 0) return start;
      }
      throw new Error(`seed-pregnancy: no free 20 minutes for the obstetrician on ${day.y}-${day.m}-${day.d}`);
    };
    const [contactId, patientId, episodeId] = [uuidv7(), uuidv7(), uuidv7()];
    await tx.contact.create({ data: injected({ id: contactId, phoneE164: story.phoneE164, whatsappOptIn: false }) });
    await tx.patient.create({
      data: injected({
        id: patientId, contactId, fullNameAr: story.fullName, fullNameEn: story.fullNameEn, nameSearchLatin: latinSearchKey(story.fullName, story.fullNameEn),
        phoneE164: story.phoneE164, gender: "FEMALE", dateOfBirth: dateOnly(today.y - story.ageYears, 3, 12), nationality: "EG", relationshipToContact: "SELF", status: "ACTIVE",
      }),
    });
    const episode = { patientId, episodeId, lmp: new Date(`${lmp.iso}T00:00:00Z`), gravida: 2, para: 1, abortions: 0, recordedByUserId: doctorUserId };
    await tx.pregnancyEpisodeEntry.create({
      data: injected({ ...episode, id: uuidv7(), edd: new Date(`${eddFromLmp(lmp.iso)}T00:00:00Z`), dating: "LMP", createdAt: at(WEEKS[0]!, 10) }),
    });
    await tx.pregnancyEpisodeEntry.create({
      data: injected({
        ...episode, id: uuidv7(), edd: new Date(`${eddFromScan(scan.iso, SCAN_DAYS)}T00:00:00Z`), dating: "ULTRASOUND", lmpEdd: new Date(`${eddFromLmp(lmp.iso)}T00:00:00Z`),
        scanDate: new Date(`${scan.iso}T00:00:00Z`), scanGestationalDays: SCAN_DAYS, reason: "تأريخ بسونار الأسبوع الحادي عشر", createdAt: at(14, 10),
      }),
    });

    for (const [index, week] of WEEKS.entries()) {
      const [appointmentId, visitId] = [uuidv7(), uuidv7()];
      const start = await free(plusDays(lmp.y, lmp.m, lmp.d, week * 7));
      const end = new Date(start.getTime() + 20 * 60_000);
      await tx.appointment.create({
        data: injected({
          id: appointmentId, branchId: staff.branchId, patientId, doctorId, serviceId: staff.serviceIds[0] as string, quotedPriceMinor: staff.servicePrices[0] as number,
          scheduledStart: start, scheduledEnd: end, status: "COMPLETED", source: "RECEPTION", complaintSummary: "Antenatal follow-up", createdBy: staff.receptionUserId,
          updatedBy: staff.receptionUserId, arrivedAt: start, waitingStartedAt: start, consultationStartedAt: start, consultationEndedAt: end,
        }),
      });
      await tx.visit.create({
        data: injected({
          id: visitId, patientId, doctorId, appointmentId, complaint: "متابعة حمل", diagnosis: "حمل طبيعي", status: "COMPLETED", completedAt: end, createdBy: doctorUserId,
          vitals: { weightKg: 64 + index * 1.2, systolic: 108 + (index % 3) * 2, diastolic: 70 + (index % 2) * 2 },
        }),
      });
      await tx.antenatalEntry.create({
        data: injected({
          id: uuidv7(), patientId, episodeId, visitId, fundalHeightCm: week >= 14 ? week - 1 : null, fetalHeartBpm: 152 - index * 2, fetalHeartNotHeard: false,
          fetalMovement: week >= 18 ? "PRESENT" : "NOT_ASSESSED", urineProtein: "NEGATIVE", urineGlucose: index === 3 ? "TRACE" : "NEGATIVE", oedema: "NONE",
          recordedByUserId: doctorUserId, createdAt: end,
        }),
      });
    }

    const start = await free(today);
    const arrived = new Date(Math.min(start.getTime() - 10 * 60_000, referenceDate.getTime()));
    const appointmentId = uuidv7();
    await tx.appointment.create({
      data: injected({
        id: appointmentId, branchId: staff.branchId, patientId, doctorId, serviceId: staff.serviceIds[0] as string, quotedPriceMinor: staff.servicePrices[0] as number,
        scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "WAITING", source: "RECEPTION", complaintSummary: "Antenatal follow-up",
        createdBy: staff.receptionUserId, updatedBy: staff.receptionUserId, arrivedAt: arrived, waitingStartedAt: arrived,
      }),
    });
    await tx.appointmentEvent.createMany({ data: [
      injected({ id: uuidv7(), appointmentId, eventType: "CREATED", fromStatus: null, toStatus: "BOOKED", actorUserId: staff.receptionUserId, reason: null }),
      injected({ id: uuidv7(), appointmentId, eventType: "STATUS_CHANGED", fromStatus: "BOOKED", toStatus: "WAITING", actorUserId: staff.receptionUserId, reason: null }),
    ] });
  });
}
