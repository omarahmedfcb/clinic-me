// Release F1 (docs/TEMPLATES-DESIGN.md §3, approved 2026-11-03): the fixed specialties, twelve since NUTRITION (CHARTS-DESIGN §13.6). The database holds the same list as a
// CHECK on doctor_specialties.code; a doctor with two gets two sections, in the order chosen.
export const SPECIALTY_CODES = [
  "DERMATOLOGY",
  "PAEDIATRICS",
  "INTERNAL_MEDICINE",
  "FAMILY_MEDICINE",
  "OBGYN",
  "OPHTHALMOLOGY",
  "ENT",
  "ORTHOPAEDICS",
  "CARDIOLOGY",
  "DENTISTRY",
  "PHYSIOTHERAPY",
  "NUTRITION",
] as const;

export type SpecialtyCode = (typeof SPECIALTY_CODES)[number];
