// CHARTS-DESIGN D1–D2: a child in mixed dentition with two completed dental visits and one waiting today. July plans a filling on 54,
// October does it at July's price and plans extracting 85, so the plan, its sheet and its charge have content. Never reads the clock.
import { uuidv7 } from "uuidv7";
import { copyOfDefaults, type FieldDefinition } from "../../src/modules/section-templates/section-fields.ts";
import { latinSearchKey } from "../../src/modules/patients/domain/transliterate.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";
import type { ClinicBlueprint, DentalService } from "./blueprint.ts";
import type { SeededStaff } from "./seed-staff.ts";
import { dateOnly, zonedWallClockToUtc } from "./zoned-time.ts";

const FIRST = {
  dental_chart: { dentition: "MIXED", teeth: {
    "55": { surfaces: { O: ["CARIES"] } }, "54": { surfaces: { M: ["CARIES"], O: ["CARIES"] } },
    "85": { tooth: ["RETAINED_ROOT"] }, "16": { surfaces: { O: ["SEALANT"] } }, "11": { tooth: ["SOUND"] },
  } },
  chief_dental_complaint: "Pain on chewing, lower right", oral_hygiene: "Fair", procedure_done: "Examination and bitewings", next_visit_plan: "Fill 54 and 55",
};
const SECOND = {
  dental_chart: { dentition: "MIXED", teeth: {
    "55": { surfaces: { O: ["FILLED"] } }, "54": { surfaces: { M: ["FILLED"], O: ["FILLED"] } },
    "85": { tooth: ["RETAINED_ROOT", "EXTRACTION_INDICATED"] }, "16": { surfaces: { O: ["SEALANT"] } }, "11": { tooth: ["SOUND"] },
    "36": { surfaces: { O: ["CARIES"] }, note: "Sensitive to cold" },
  } },
  chief_dental_complaint: "Review after fillings", oral_hygiene: "Good", procedure_done: "Composite fillings 54 MO, 55 O", next_visit_plan: "Extract 85; fill 36",
};
const VISITS = [{ daysAgo: 120, values: FIRST, diagnosis: "Dental caries 54, 55; retained root 85" }, { daysAgo: 30, values: SECOND, diagnosis: "Caries 36; retained root 85 for extraction" }];

function clinicDay(instant: Date, timeZone: string, daysAgo: number) {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant).split("-").map(Number) as [number, number, number];
  const day = new Date(Date.UTC(y, m - 1, d - daysAgo));
  return { y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate() };
}

export async function seedDentalStory(clinic: ClinicBlueprint, staff: SeededStaff, actor: ActorContext, referenceDate: Date): Promise<void> {
  const story = clinic.dentalStory;
  if (story === undefined) return;
  const doctorId = staff.doctorIdByKey.get(story.doctorKey) as string;
  const doctorUserId = staff.userIdByKey.get(story.doctorKey) as string;
  const [serviceId, price] = [staff.serviceIds[0] as string, staff.servicePrices[0] as number];
  const slot = (daysAgo: number) => {
    const day = clinicDay(referenceDate, clinic.timezone, daysAgo);
    const start = zonedWallClockToUtc(day.y, day.m, day.d, 14, 0, clinic.timezone);
    return { start, end: new Date(start.getTime() + 30 * 60_000) };
  };
  const today = clinicDay(referenceDate, clinic.timezone, 0);

  await withTenant(staff.tenantId, actor, async (tx) => {
    const template = await tx.specialtyTemplate.findFirstOrThrow({ where: { code: "DENTISTRY" }, orderBy: { version: "desc" } });
    const fields = copyOfDefaults(template.fields as unknown as FieldDefinition[]);
    const { currency } = await tx.tenant.findUniqueOrThrow({ where: { id: staff.tenantId }, select: { currency: true } });
    const serviceIdByKey = new Map<string, string>();
    for (const { key, ...service } of story.services) {
      const id = uuidv7();
      serviceIdByKey.set(key, id);
      await tx.service.create({ data: injected({ id, ...service, type: "PROCEDURE" }) });
    }
    const procedure = (key: DentalService["key"]) => ({ id: serviceIdByKey.get(key) as string, ...(story.services.find((s) => s.key === key) as DentalService) });
    const [filling, extraction, sealant] = [procedure("filling"), procedure("primaryExtraction"), procedure("sealant")];
    const [fillingId, extractionId] = [filling.id, extraction.id];
    const contactId = uuidv7();
    const patientId = uuidv7();
    await tx.contact.create({ data: injected({ id: contactId, phoneE164: story.phoneE164, whatsappOptIn: true }) });
    await tx.patient.create({
      data: injected({
        id: patientId, contactId, fullNameAr: story.fullName, fullNameEn: story.fullNameEn, nameSearchLatin: latinSearchKey(story.fullName, story.fullNameEn),
        phoneE164: story.phoneE164, gender: story.gender, dateOfBirth: dateOnly(today.y - story.ageYears, today.m, Math.min(today.d, 28)),
        nationality: "EG", relationshipToContact: "CHILD", status: "ACTIVE",
      }),
    });

    const appointment = async (daysAgo: number, status: "COMPLETED" | "WAITING") => {
      const { start, end } = slot(daysAgo);
      const id = uuidv7();
      const arrived = new Date(Math.min(start.getTime() - 10 * 60_000, referenceDate.getTime()));
      await tx.appointment.create({
        data: injected({
          id, branchId: staff.branchId, patientId, doctorId, serviceId, quotedPriceMinor: price, scheduledStart: start, scheduledEnd: end, status, source: "RECEPTION",
          complaintSummary: "Dental review", createdBy: staff.receptionUserId, updatedBy: staff.receptionUserId, arrivedAt: arrived, waitingStartedAt: arrived,
          consultationStartedAt: status === "COMPLETED" ? start : null, consultationEndedAt: status === "COMPLETED" ? end : null,
        }),
      });
      await tx.appointmentEvent.createMany({ data: [
        injected({ id: uuidv7(), appointmentId: id, eventType: "CREATED", fromStatus: null, toStatus: "BOOKED", actorUserId: staff.receptionUserId, reason: null }),
        injected({ id: uuidv7(), appointmentId: id, eventType: "STATUS_CHANGED", fromStatus: "BOOKED", toStatus: status, actorUserId: staff.receptionUserId, reason: null }),
      ] });
      return { id, end };
    };
    const planItem = async (visitId: string, at: Date, tooth: string, surfaces: string[], service: string, priceMinor: number) => {
      const id = uuidv7();
      await tx.dentalPlanItem.create({ data: injected({ id, patientId, tooth, surfaces, serviceId: service, priceMinor, currency, plannedVisitId: visitId, createdAt: at }) });
      await tx.dentalPlanItemEvent.create({ data: injected({ id: uuidv7(), itemId: id, visitId, eventType: "PLANNED", toStatus: "PLANNED", priceMinorAfter: priceMinor, actorUserId: doctorUserId, createdAt: at }) });
      return id;
    };

    let fillingItem = "";
    for (const [index, visit] of VISITS.entries()) {
      const booked = await appointment(visit.daysAgo, "COMPLETED");
      const visitId = uuidv7();
      await tx.visit.create({
        data: injected({
          id: visitId, patientId, doctorId, appointmentId: booked.id, complaint: visit.values.chief_dental_complaint, diagnosis: visit.diagnosis,
          treatmentPlan: visit.values.next_visit_plan, status: "COMPLETED", completedAt: booked.end, createdBy: doctorUserId,
        }),
      });
      await tx.visitSpecialtySection.create({
        data: injected({ id: uuidv7(), visitId, doctorId, code: "DENTISTRY", basedOnVersion: template.version, fieldsAsUsed: fields as never, fieldValues: visit.values as never }),
      });
      await tx.visitProcedure.create({ data: injected({ id: uuidv7(), visitId, serviceId, quantity: 1, unitPriceMinor: price, source: "RECEPTION", recordedByUserId: staff.receptionUserId }) });
      let extra = 0;
      if (index === 0) fillingItem = await planItem(visitId, booked.end, "54", ["M", "O"], fillingId, filling.priceMinor);
      if (index === 1) {
        const lineId = uuidv7();
        await tx.visitProcedure.create({ data: injected({ id: lineId, visitId, serviceId: fillingId, quantity: 1, unitPriceMinor: filling.priceMinor, source: "DOCTOR", recordedByUserId: doctorUserId }) });
        await tx.dentalPlanItem.update({ where: { id: fillingItem }, data: { status: "DONE", doneVisitId: visitId, doneProcedureId: lineId } });
        await tx.dentalPlanItemEvent.create({ data: injected({ id: uuidv7(), itemId: fillingItem, visitId, eventType: "DONE", fromStatus: "PLANNED", toStatus: "DONE", priceMinorAfter: filling.priceMinor, actorUserId: doctorUserId, createdAt: booked.end }) });
        await planItem(visitId, booked.end, "85", [], extractionId, extraction.priceMinor);
        await planItem(visitId, booked.end, "46", ["O"], sealant.id, sealant.priceMinor);
        extra = filling.priceMinor;
      }
      const chargeId = uuidv7();
      await tx.visitCharge.create({ data: injected({ id: chargeId, visitId, patientId, subtotalMinor: price + extra, discountMinor: 0, status: "SETTLED" }) });
      await tx.payment.create({
        data: injected({
          id: uuidv7(), patientId, appointmentId: booked.id, visitId, chargeId, amountMinor: price + extra, method: "CASH", status: "PAID",
          collectedByUserId: staff.receptionUserId, paidAt: booked.end, confirmationMethod: "CASH",
        }),
      });
    }
    await appointment(0, "WAITING");
  });
}
