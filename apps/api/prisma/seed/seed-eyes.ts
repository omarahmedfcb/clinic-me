// CHARTS-DESIGN §12.4: a myopic adult seen yearly by the ophthalmologist: three completed examinations, the sphere drifting −2.00 → −2.75 and IOP
// 14–17, each with a spectacle prescription; and a visit waiting today. Dates count from the reference date only; slots never overlap the diary.
import { uuidv7 } from "uuidv7";
import { latinSearchKey } from "../../src/modules/patients/domain/transliterate.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";
import type { ClinicBlueprint } from "./blueprint.ts";
import { firstFreeSlot } from "./free-slot.ts";
import { seedSentSheet } from "./seed-sent-sheet.ts";
import type { SeededStaff } from "./seed-staff.ts";
import { dateOnly } from "./zoned-time.ts";

const YEARS = [
  { yearsAgo: 3, sphere: [-2, -1.75], iop: [14, 15] },
  { yearsAgo: 2, sphere: [-2.25, -2], iop: [15, 15] },
  { yearsAgo: 1, sphere: [-2.75, -2.5], iop: [17, 16] },
] as const;

export async function seedEyeStory(clinic: ClinicBlueprint, staff: SeededStaff, actor: ActorContext, referenceDate: Date): Promise<void> {
  const story = clinic.eyeStory;
  if (story === undefined) return;
  const doctorId = staff.doctorIdByKey.get(story.doctorKey) as string;
  const doctorUserId = staff.userIdByKey.get(story.doctorKey) as string;
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: clinic.timezone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(referenceDate).split("-").map(Number) as [number, number, number];
  const book = async (tx: Parameters<Parameters<typeof withTenant>[2]>[0], patientId: string, day: { y: number; m: number; d: number }, status: "COMPLETED" | "WAITING") => {
    const start = await firstFreeSlot(tx, doctorId, day, clinic.timezone);
    const end = new Date(start.getTime() + 20 * 60_000);
    const arrived = status === "WAITING" ? new Date(Math.min(start.getTime() - 10 * 60_000, referenceDate.getTime())) : start;
    const id = uuidv7();
    await tx.appointment.create({
      data: injected({
        id, branchId: staff.branchId, patientId, doctorId, serviceId: staff.serviceIds[0] as string, quotedPriceMinor: staff.servicePrices[0] as number,
        scheduledStart: start, scheduledEnd: end, status, source: "RECEPTION", complaintSummary: "Eye review", createdBy: staff.receptionUserId, updatedBy: staff.receptionUserId,
        arrivedAt: arrived, waitingStartedAt: arrived, consultationStartedAt: status === "COMPLETED" ? start : null, consultationEndedAt: status === "COMPLETED" ? end : null,
      }),
    });
    await tx.appointmentEvent.createMany({ data: [
      injected({ id: uuidv7(), appointmentId: id, eventType: "CREATED", fromStatus: null, toStatus: "BOOKED", actorUserId: staff.receptionUserId, reason: null }),
      injected({ id: uuidv7(), appointmentId: id, eventType: "STATUS_CHANGED", fromStatus: "BOOKED", toStatus: status, actorUserId: staff.receptionUserId, reason: null }),
    ] });
    return { id, end };
  };

  const sheet = await withTenant(staff.tenantId, actor, async (tx) => {
    const [contactId, patientId] = [uuidv7(), uuidv7()];
    let lastAppointmentId = "";
    await tx.contact.create({ data: injected({ id: contactId, phoneE164: story.phoneE164, whatsappOptIn: false }) });
    await tx.patient.create({
      data: injected({
        id: patientId, contactId, fullNameAr: story.fullName, fullNameEn: story.fullNameEn, nameSearchLatin: latinSearchKey(story.fullName, story.fullNameEn),
        phoneE164: story.phoneE164, gender: story.gender, dateOfBirth: dateOnly(y - story.ageYears, 6, 3), nationality: "EG", relationshipToContact: "SELF", status: "ACTIVE",
      }),
    });
    for (const year of YEARS) {
      const booked = await book(tx, patientId, { y: y - year.yearsAgo, m, d: Math.min(d, 28) }, "COMPLETED");
      lastAppointmentId = booked.id;
      const visitId = uuidv7();
      await tx.visit.create({
        data: injected({ id: visitId, patientId, doctorId, appointmentId: booked.id, complaint: "مراجعة النظارة", diagnosis: "قصر نظر", status: "COMPLETED", completedAt: booked.end, createdBy: doctorUserId }),
      });
      await tx.eyeExamEntry.create({
        data: injected({
          id: uuidv7(), patientId, visitId, rightVaUnaided: "6/36", leftVaUnaided: "6/24", rightVaCorrected: "6/6", leftVaCorrected: "6/6",
          rightIop: year.iop[0], leftIop: year.iop[1], rightSphere: year.sphere[0], leftSphere: year.sphere[1], rightCylinder: -0.5, rightAxis: 180,
          leftCylinder: null, leftAxis: null, pdMm: 63.5, nearPdMm: 60.5, recordedByUserId: doctorUserId, createdAt: booked.end,
        }),
      });
    }
    await book(tx, patientId, { y, m, d }, "WAITING");
    const { membershipId } = await tx.doctor.findUniqueOrThrow({ where: { id: doctorId }, select: { membershipId: true } });
    return { patientId, appointmentId: lastAppointmentId, doctorUserId, doctorMembershipId: membershipId };
  });
  await seedSentSheet(staff.tenantId, sheet, actor, referenceDate);
}
