// CHARTS-DESIGN §13.5: an adult seen monthly by the nutrition doctor: four completed visits, weight 96 → 89 kg toward 80, each with a food-built
// plan resolved from the shared list as a save would; a visit waiting today; a shared and a private diet template. Dates count from the reference date.
import { uuidv7 } from "uuidv7";
import { resolvePlan } from "../../src/modules/nutrition/food-lines.ts";
import type { PlanInput, PlanInputLine } from "../../src/modules/nutrition/plan-input.ts";
import { latinSearchKey } from "../../src/modules/patients/domain/transliterate.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";
import type { ClinicBlueprint } from "./blueprint.ts";
import { firstFreeSlot } from "./free-slot.ts";
import type { SeededStaff } from "./seed-staff.ts";
import { dateOnly } from "./zoned-time.ts";

const MONTHS = [
  { monthsAgo: 4, weightKg: 96, waistCm: 108 },
  { monthsAgo: 3, weightKg: 94, waistCm: 106 },
  { monthsAgo: 2, weightKg: 91, waistCm: 103 },
  { monthsAgo: 1, weightKg: 89, waistCm: 101 },
] as const;
const HEIGHT_CM = 165;
const portion = (foodRef: string, quantity = 1): PlanInputLine => ({ foodRef, quantity, unit: "PORTION" });
const PLAN: PlanInput = {
  meals: {
    BREAKFAST: [portion("F:GR001"), portion("F:DA001"), portion("F:FR002")],
    SNACK_AM: [portion("F:FR001"), portion("F:NT005")],
    LUNCH: [portion("F:PR001"), portion("F:GR006"), portion("F:VG029")],
    SNACK_PM: [portion("F:DA006")],
    DINNER: [portion("F:DA007"), portion("F:GR004", 2), portion("F:VG002")],
  },
  fluids: "8 أكواب ماء يوميًا على الأقل، وكوب ينسون بدون سكر بعد العشاء.",
  avoid: "السكريات والحلويات والمقليات والمشروبات الغازية والعصائر المحلاة.",
};

export async function seedNutritionStory(clinic: ClinicBlueprint, staff: SeededStaff, actor: ActorContext, referenceDate: Date): Promise<void> {
  const story = clinic.nutritionStory;
  if (story === undefined) return;
  const doctorId = staff.doctorIdByKey.get(story.doctorKey) as string;
  const doctorUserId = staff.userIdByKey.get(story.doctorKey) as string;
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: clinic.timezone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(referenceDate).split("-").map(Number) as [number, number, number];
  const monthBack = (monthsAgo: number) => {
    const at = new Date(Date.UTC(y, m - 1 - monthsAgo, Math.min(d, 28)));
    return { y: at.getUTCFullYear(), m: at.getUTCMonth() + 1, d: at.getUTCDate() };
  };

  await withTenant(staff.tenantId, actor, async (tx) => {
    const book = async (patientId: string, day: { y: number; m: number; d: number }, status: "COMPLETED" | "WAITING") => {
      const start = await firstFreeSlot(tx, doctorId, day, clinic.timezone);
      const end = new Date(start.getTime() + 20 * 60_000);
      const arrived = status === "WAITING" ? new Date(Math.min(start.getTime() - 10 * 60_000, referenceDate.getTime())) : start;
      const id = uuidv7();
      await tx.appointment.create({
        data: injected({
          id, branchId: staff.branchId, patientId, doctorId, serviceId: staff.serviceIds[0] as string, quotedPriceMinor: staff.servicePrices[0] as number,
          scheduledStart: start, scheduledEnd: end, status, source: "RECEPTION", complaintSummary: "متابعة التغذية", createdBy: staff.receptionUserId, updatedBy: staff.receptionUserId,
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
        phoneE164: story.phoneE164, gender: story.gender, dateOfBirth: dateOnly(y - story.ageYears, 3, 14), nationality: "EG", relationshipToContact: "SELF", status: "ACTIVE",
      }),
    });
    const resolved = await resolvePlan(tx, PLAN);
    if ("missing" in resolved) throw new Error(`seedNutritionStory: the plan names foods the list does not hold (${resolved.missing.join(", ")}).`);
    const plan = JSON.parse(JSON.stringify(resolved.plan));
    for (const month of MONTHS) {
      const booked = await book(patientId, monthBack(month.monthsAgo), "COMPLETED");
      const visitId = uuidv7();
      await tx.visit.create({
        data: injected({
          id: visitId, patientId, doctorId, appointmentId: booked.id, complaint: "متابعة إنقاص الوزن", diagnosis: "سمنة", status: "COMPLETED", completedAt: booked.end,
          createdBy: doctorUserId, vitals: { weightKg: month.weightKg, heightCm: HEIGHT_CM },
        }),
      });
      await tx.nutritionEntry.create({
        data: injected({ id: uuidv7(), patientId, visitId, waistCm: month.waistCm, bodyFatPct: null, targetWeightKg: 80, plan, recordedByUserId: doctorUserId, createdAt: booked.end }),
      });
    }
    await book(patientId, { y, m, d }, "WAITING");
    await tx.dietTemplate.create({ data: injected({ id: uuidv7(), name: "رجيم 1500 سعر", authorUserId: doctorUserId, private: false, plan, createdAt: referenceDate, updatedAt: referenceDate }) });
    await tx.dietTemplate.create({ data: injected({ id: uuidv7(), name: "رجيم خاص لمرضى السكر", authorUserId: doctorUserId, private: true, plan, createdAt: referenceDate, updatedAt: referenceDate }) });
  });
}
