// CHARTS-DESIGN §14.6: an adult seen by the ENT doctor a year apart, the left ear's high frequencies falling (a sloping loss), the right
// near normal; masking on the left bone, a no-response at 8 kHz the second year; and a visit waiting today. Dates count from the reference date.
import { uuidv7 } from "uuidv7";
import { audiogramProblems } from "../../src/modules/ent/hearing.ts";
import { latinSearchKey } from "../../src/modules/patients/domain/transliterate.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";
import type { ClinicBlueprint } from "./blueprint.ts";
import { firstFreeSlot } from "./free-slot.ts";
import type { SeededStaff } from "./seed-staff.ts";
import { dateOnly } from "./zoned-time.ts";

const cell = (db: number, extra: Partial<{ masked: boolean; noResponse: boolean }> = {}) => ({ db, masked: false, noResponse: false, ...extra });
const YEARS = [
  { monthsAgo: 13, right: [10, 10, 15, 15, 20, 25], left: [15, 15, 20, 35, 50, 60] },
  { monthsAgo: 1, right: [10, 15, 15, 20, 25, 30], left: [15, 20, 25, 40, 60, 110] },
] as const;
const FREQUENCIES = [250, 500, 1000, 2000, 4000, 8000] as const;

const audiogramOf = (year: (typeof YEARS)[number]) => audiogramProblems({
  right: { air: Object.fromEntries(FREQUENCIES.map((f, i) => [f, cell(year.right[i]!)])), bone: { 500: cell(5), 1000: cell(10), 2000: cell(10) } },
  left: {
    air: Object.fromEntries(FREQUENCIES.map((f, i) => [f, cell(year.left[i]!, i === 5 && year.left[i]! >= 110 ? { noResponse: true } : {})])),
    bone: { 500: cell(10, { masked: true }), 1000: cell(15, { masked: true }), 2000: cell(30, { masked: true }), 4000: cell(45, { masked: true }) },
  },
});

export async function seedHearingStory(clinic: ClinicBlueprint, staff: SeededStaff, actor: ActorContext, referenceDate: Date): Promise<void> {
  const story = clinic.hearingStory;
  if (story === undefined) return;
  const doctorId = staff.doctorIdByKey.get(story.doctorKey) as string;
  const doctorUserId = staff.userIdByKey.get(story.doctorKey) as string;
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: clinic.timezone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(referenceDate).split("-").map(Number) as [number, number, number];

  await withTenant(staff.tenantId, actor, async (tx) => {
    const book = async (patientId: string, day: { y: number; m: number; d: number }, status: "COMPLETED" | "WAITING") => {
      const start = await firstFreeSlot(tx, doctorId, day, clinic.timezone);
      const end = new Date(start.getTime() + 20 * 60_000);
      const arrived = status === "WAITING" ? new Date(Math.min(start.getTime() - 10 * 60_000, referenceDate.getTime())) : start;
      const id = uuidv7();
      await tx.appointment.create({
        data: injected({
          id, branchId: staff.branchId, patientId, doctorId, serviceId: staff.serviceIds[0] as string, quotedPriceMinor: staff.servicePrices[0] as number,
          scheduledStart: start, scheduledEnd: end, status, source: "RECEPTION", complaintSummary: "ضعف السمع", createdBy: staff.receptionUserId, updatedBy: staff.receptionUserId,
          arrivedAt: arrived, waitingStartedAt: arrived, consultationStartedAt: status === "COMPLETED" ? start : null, consultationEndedAt: status === "COMPLETED" ? end : null,
        }),
      });
      await tx.appointmentEvent.createMany({ data: [
        injected({ id: uuidv7(), appointmentId: id, eventType: "CREATED", fromStatus: null, toStatus: "BOOKED", actorUserId: staff.receptionUserId, reason: null }),
        injected({ id: uuidv7(), appointmentId: id, eventType: "STATUS_CHANGED", fromStatus: "BOOKED", toStatus: status, actorUserId: staff.receptionUserId, reason: null }),
      ] });
      return { id, end };
    };

    const [contactId, patientId] = [uuidv7(), uuidv7()];
    await tx.contact.create({ data: injected({ id: contactId, phoneE164: story.phoneE164, whatsappOptIn: false }) });
    await tx.patient.create({
      data: injected({
        id: patientId, contactId, fullNameAr: story.fullName, fullNameEn: story.fullNameEn, nameSearchLatin: latinSearchKey(story.fullName, story.fullNameEn),
        phoneE164: story.phoneE164, gender: story.gender, dateOfBirth: dateOnly(y - story.ageYears, 8, 21), nationality: "EG", relationshipToContact: "SELF", status: "ACTIVE",
      }),
    });
    for (const year of YEARS) {
      const checked = audiogramOf(year);
      if (checked.audiogram === null) throw new Error(`seedHearingStory: an invalid threshold (${checked.fields.join(", ")}).`);
      const at = new Date(Date.UTC(y, m - 1 - year.monthsAgo, Math.min(d, 28)));
      const booked = await book(patientId, { y: at.getUTCFullYear(), m: at.getUTCMonth() + 1, d: at.getUTCDate() }, "COMPLETED");
      const visitId = uuidv7();
      await tx.visit.create({
        data: injected({ id: visitId, patientId, doctorId, appointmentId: booked.id, complaint: "ضعف السمع في الأذن اليسرى", diagnosis: "ضعف سمع حسي عصبي", status: "COMPLETED", completedAt: booked.end, createdBy: doctorUserId }),
      });
      await tx.hearingEntry.create({
        data: injected({ id: uuidv7(), patientId, visitId, audiogram: JSON.parse(JSON.stringify(checked.audiogram)), recordedByUserId: doctorUserId, createdAt: booked.end }),
      });
    }
    await book(patientId, { y, m, d }, "WAITING");
  });
}
