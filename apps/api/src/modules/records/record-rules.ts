// CHARTS-DESIGN §11.0, ruled 2026-11-18: one gate on the specialty records, the specialties the admin assigned to the doctor. Whether a
// record fits the patient is the doctor's judgement, so there is no age or sex rule. Pure.
export type RecordKind = "pregnancy" | "vaccinations" | "eyes" | "nutrition" | "hearing";

export const RECORD_SPECIALTY: Record<RecordKind, string> = {
  pregnancy: "OBGYN",
  vaccinations: "PAEDIATRICS",
  eyes: "OPHTHALMOLOGY",
  nutrition: "NUTRITION",
  hearing: "ENT",
};

export const mayUse = (kind: RecordKind, specialties: readonly string[]) => specialties.includes(RECORD_SPECIALTY[kind]);
