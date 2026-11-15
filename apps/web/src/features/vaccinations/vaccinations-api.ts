// CHARTS-DESIGN §5 (V): the vaccination record's client, mirroring apps/api/src/modules/vaccinations. Every save answers with the whole
// record, so the overdue count and each row's trail are always the server's.
type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type Place = "THIS_CLINIC" | "MOH_OFFICE" | "ELSEWHERE";
export const PLACES: Place[] = ["THIS_CLINIC", "MOH_OFFICE", "ELSEWHERE"];

export interface ScheduledDose { code: string; series: string; abbr: string; nameEn: string; nameAr: string; doseEn: string; doseAr: string }
export interface EntryState {
  doseKey: string; kind: "COMPULSORY" | "OPTIONAL"; vaccineName: string; dueOn: string | null; given: boolean; givenOn: string | null;
  givenAt: Place | null; nextDoseOn: string | null; reason: string | null; recordedBy: string; recordedAt: string;
}
export interface RecordRow {
  doseKey: string; kind: "COMPULSORY" | "OPTIONAL"; dose: ScheduledDose | null; vaccineName: string; dueOn: string | null;
  suggestedNextDoseOn: string | null; overdue: boolean; current: EntryState | null; trail: EntryState[];
}
export interface VaccinationRecord {
  patientId: string;
  dateOfBirth: string | null;
  schedule: { source: string; publication: string; version: string; citation: string };
  optionalVaccines: ScheduledDose[];
  rows: RecordRow[];
  overdueCount: number;
}
export interface EntryInput {
  doseKey: string; vaccineName?: string; dueOn: string | null; given: boolean; givenOn: string | null; givenAt: Place | null; nextDoseOn: string | null; reason?: string;
}
export type SaveResult = { ok: true; record: VaccinationRecord } | { ok: false; code: string; params: Record<string, unknown> };

export async function loadVaccinations(authFetch: AuthFetch, patientId: string): Promise<VaccinationRecord | null> {
  const response = await authFetch(`/api/patients/${patientId}/vaccinations`);
  return response.ok ? ((await response.json()) as VaccinationRecord) : null;
}

export async function saveVaccination(authFetch: AuthFetch, patientId: string, input: EntryInput): Promise<SaveResult> {
  const response = await authFetch(`/api/patients/${patientId}/vaccinations/entries`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  });
  const body = (await response.json().catch(() => null)) as unknown;
  if (response.ok) return { ok: true, record: body as VaccinationRecord };
  const refused = body as { code?: string; params?: Record<string, unknown> } | null;
  return { ok: false, code: refused?.code ?? "INTERNAL", params: refused?.params ?? {} };
}
