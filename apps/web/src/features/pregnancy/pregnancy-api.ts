// CHARTS-DESIGN §11 (R1): mirrors apps/api/src/modules/obstetrics/pregnancy.controller.ts. A refusal comes back as its code and params,
// rendered by i18n/refusals.ts; a failed read is null, never an empty record.
type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export const OUTCOMES = ["LIVE_BIRTH", "STILLBIRTH", "MISCARRIAGE", "ECTOPIC", "TERMINATION"] as const;
export const DELIVERY_MODES = ["VAGINAL", "ASSISTED_VAGINAL", "CAESAREAN"] as const;
export const MOVEMENTS = ["PRESENT", "REDUCED", "ABSENT", "NOT_ASSESSED"] as const;
export const DIPSTICK = ["NEGATIVE", "TRACE", "PLUS_1", "PLUS_2", "PLUS_3", "PLUS_4"] as const;
export const OEDEMA = ["NONE", "PLUS_1", "PLUS_2", "PLUS_3"] as const;

export interface GestationalAge { totalDays: number; weeks: number; days: number }
export interface EpisodeState {
  lmp: string | null; edd: string; dating: "LMP" | "ULTRASOUND"; lmpEdd: string | null; scanDate: string | null; scanGestationalDays: number | null;
  gravida: number; para: number; abortions: number; closed: boolean; outcome: string | null; outcomeOn: string | null; deliveryMode: string | null;
  reason: string | null; recordedBy: string; recordedAt: string;
}
export interface AntenatalState {
  fundalHeightCm: number | null; fetalHeartBpm: number | null; fetalHeartNotHeard: boolean; fetalMovement: string | null;
  urineProtein: string | null; urineGlucose: string | null; oedema: string | null; notes: string | null; reason: string | null; recordedBy: string; recordedAt: string;
}
export interface AntenatalRow {
  visitId: string; appointmentId: string; date: string; draft: boolean; gestationalAge: GestationalAge;
  vitals: { weightKg: number | null; systolic: number | null; diastolic: number | null }; current: AntenatalState; trail: AntenatalState[];
}
export interface Episode {
  episodeId: string; current: EpisodeState; trail: EpisodeState[]; gestationalAgeToday: GestationalAge | null;
  advice: { differenceDays: number; thresholdDays: number; supportsRedating: boolean } | null; rows: AntenatalRow[];
}
export interface PregnancyRecord {
  patientId: string; sex: string | null; today: string; episodes: Episode[]; currentVisit: { visitId: string; appointmentId: string; date: string } | null;
}

export interface EpisodeInput {
  episodeId?: string; lmp: string | null; dating: "LMP" | "ULTRASOUND"; scanDate: string | null; scanGestationalDays: number | null;
  gravida: number; para: number; abortions: number; closed: boolean; outcome: string | null; outcomeOn: string | null; deliveryMode: string | null; reason?: string;
}
export interface AntenatalInput {
  episodeId: string; appointmentId?: string; visitId?: string; fundalHeightCm: number | null; fetalHeartBpm: number | null; fetalHeartNotHeard: boolean;
  fetalMovement: string | null; urineProtein: string | null; urineGlucose: string | null; oedema: string | null; notes: string | null; reason?: string;
}

export type Saved = { ok: true; record: PregnancyRecord } | { ok: false; code: string; params?: Record<string, unknown> };

export async function loadPregnancy(authFetch: AuthFetch, patientId: string, appointmentId?: string): Promise<PregnancyRecord | null> {
  try {
    const response = await authFetch(`/api/patients/${patientId}/pregnancy?appointmentId=${appointmentId ?? ""}`);
    return response.ok ? ((await response.json()) as PregnancyRecord) : null;
  } catch {
    return null;
  }
}

async function post(authFetch: AuthFetch, path: string, body: unknown): Promise<Saved> {
  const response = await authFetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const parsed = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return { ok: true, record: parsed as unknown as PregnancyRecord };
  return { ok: false, code: typeof parsed["code"] === "string" ? parsed["code"] : "INTERNAL", params: (parsed["params"] as Record<string, unknown>) ?? {} };
}

export const saveEpisode = (authFetch: AuthFetch, patientId: string, input: EpisodeInput) => post(authFetch, `/api/patients/${patientId}/pregnancy/episodes`, input);
export const saveAntenatal = (authFetch: AuthFetch, patientId: string, input: AntenatalInput) => post(authFetch, `/api/patients/${patientId}/pregnancy/antenatal`, input);

export const ga = (age: GestationalAge) => `${age.weeks}+${age.days}`;
