// Ruled 2026-11-14: a generated visit reads like its doctor's specialty, so no dentist sees "knee pain". The booking complaint is checked
// here on the pure generator; the visit's diagnosis, plan and notes take the same list in seed-clinical.ts.
import { COMPLAINTS } from "../../prisma/seed/arabic-names.ts";
import { CLINICS, SEED_REFERENCE_DATE, type ClinicBlueprint } from "../../prisma/seed/blueprint.ts";
import { phrasesFor, SPECIALTIES_WITH_PHRASES } from "../../prisma/seed/clinical-phrases.ts";
import { generateAppointments, generatePatients } from "../../prisma/seed/generate.ts";
import { Prng } from "../../prisma/seed/prng.ts";
import type { SeededStaff } from "../../prisma/seed/seed-staff.ts";

function fakeStaff(clinic: ClinicBlueprint): SeededStaff {
  const doctorKeys = clinic.staff.filter((member) => member.doctor !== undefined).map((member) => member.key);
  return {
    tenantId: "00000000-0000-7000-8000-000000000000",
    userIdByKey: new Map(clinic.staff.map((member, index) => [member.key, `user-${index}`])),
    doctorIdByKey: new Map(doctorKeys.map((key, index) => [key, `doctor-${index}`])),
    doctorKeys,
    serviceIds: clinic.services.map((_service, index) => `service-${index}`),
    serviceDurations: clinic.services.map((service) => service.durationMinutes),
    servicePrices: clinic.services.map((service) => service.priceMinor),
    receptionUserId: "user-reception",
    branchId: "branch-default",
  };
}

describe("generated visits read like their doctor's specialty", () => {
  test("every specialty a seeded doctor holds has its own phrases", () => {
    const held = [...new Set(CLINICS.flatMap((clinic) => clinic.staff.flatMap((member) => member.doctor?.specialties ?? [])))];
    expect(held.filter((code) => !SPECIALTIES_WITH_PHRASES.includes(code))).toEqual([]);
  });

  test.each(CLINICS.map((clinic) => [clinic.slug, clinic] as const))("%s: every booking's complaint comes from its own doctor's list", (_slug, clinic) => {
    const staff = fakeStaff(clinic);
    const rng = new Prng(clinic.randomSeed);
    const appointments = generateAppointments(clinic, staff, rng, generatePatients(clinic, rng, 60_000_000), SEED_REFERENCE_DATE);
    const specialtyOf = new Map(staff.doctorKeys.map((key) => [staff.doctorIdByKey.get(key), clinic.staff.find((m) => m.key === key)?.doctor?.specialties[0]]));
    const strays = appointments.filter((a) => !phrasesFor(specialtyOf.get(a.doctorId)).complaints.includes(a.complaintSummary));
    expect(appointments.length).toBeGreaterThan(0);
    expect(strays.map((a) => `${specialtyOf.get(a.doctorId)}: ${a.complaintSummary}`)).toEqual([]);
  });

  test("the demo clinic's dentist has the seven dental procedures, each named in Arabic and English and priced", () => {
    const story = CLINICS.find((c) => c.dentalStory !== undefined)?.dentalStory;
    expect(story?.services.map((s) => s.nameEn)).toEqual([
      "Composite filling", "Primary tooth extraction", "Permanent tooth extraction", "Scaling and polishing", "Root canal treatment", "Crown (zirconia)", "Fissure sealant",
    ]);
    for (const service of story?.services ?? []) {
      expect(/[؀-ۿ]/.test(service.nameAr)).toBe(true);
      expect(Number.isInteger(service.priceMinor) && service.priceMinor > 0).toBe(true);
    }
  });

  test("the dentist is booked, and never with a family-medicine complaint such as knee pain", () => {
    const clinic = CLINICS.find((c) => c.staff.some((m) => m.doctor?.specialties.includes("DENTISTRY"))) as ClinicBlueprint;
    const staff = fakeStaff(clinic);
    const rng = new Prng(clinic.randomSeed);
    const appointments = generateAppointments(clinic, staff, rng, generatePatients(clinic, rng, 60_000_000), SEED_REFERENCE_DATE);
    const dentist = staff.doctorIdByKey.get(clinic.staff.find((m) => m.doctor?.specialties.includes("DENTISTRY"))?.key as string);
    const dental = appointments.filter((a) => a.doctorId === dentist).map((a) => a.complaintSummary);
    expect(dental.length).toBeGreaterThan(0);
    expect(dental.filter((complaint) => (COMPLAINTS as readonly string[]).includes(complaint))).toEqual([]);
  });
});
