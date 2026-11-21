// CHARTS-DESIGN §11.0, ruled 2026-11-18, as the API's modules/records/record-rules.ts: one gate, the specialties the admin assigned to the
// doctor. A record shows for every patient; whether it fits the patient is the doctor's judgement.
export const RECORDS = [
  { key: "pregnancy", specialty: "OBGYN" },
  { key: "vaccinations", specialty: "PAEDIATRICS" },
  { key: "eyes", specialty: "OPHTHALMOLOGY" },
  { key: "nutrition", specialty: "NUTRITION" },
  { key: "hearing", specialty: "ENT" },
] as const;
export type RecordKey = (typeof RECORDS)[number]["key"];

/** The records whose buttons this doctor sees, in a fixed order. */
export function shownRecords(specialties: readonly string[]): RecordKey[] {
  return RECORDS.filter((record) => specialties.includes(record.specialty)).map((record) => record.key);
}
