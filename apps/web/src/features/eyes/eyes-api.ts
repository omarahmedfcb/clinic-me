// CHARTS-DESIGN §12 (R2): mirrors apps/api/src/modules/ophthalmology/eye.controller.ts. A failed read is null, never an empty record;
// a refusal comes back as its code and params, rendered by i18n/refusals.ts.
type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export const VISUAL_ACUITY = ["6/4", "6/5", "6/6", "6/7.5", "6/9", "6/12", "6/18", "6/24", "6/36", "6/60", "5/60", "4/60", "3/60", "2/60", "1/60", "CF", "HM", "PL", "NPL"] as const;

export interface EyeSide {
  vaUnaided: string | null; vaCorrected: string | null; vaPinhole: string | null; iop: number | null;
  sphere: number | null; cylinder: number | null; axis: number | null; add: number | null;
}
/** `od` the right eye, `os` the left, as an optician writes them; PD is binocular, once for both eyes (2026-11-18). */
export interface EyeState { od: EyeSide; os: EyeSide; pd: number | null; nearPd: number | null; reason: string | null; recordedBy: string; recordedAt: string }
export interface EyeRow { visitId: string; appointmentId: string; date: string; draft: boolean; current: EyeState; trail: EyeState[] }
export interface EyeRecord { patientId: string; rows: EyeRow[]; currentVisit: { visitId: string; appointmentId: string; date: string } | null }
export interface EyeInput { appointmentId?: string; visitId?: string; od: EyeSide; os: EyeSide; pd: number | null; nearPd: number | null; reason?: string }
export type Saved = { ok: true; record: EyeRecord } | { ok: false; code: string; params?: Record<string, unknown> };

export const EMPTY_SIDE: EyeSide = { vaUnaided: null, vaCorrected: null, vaPinhole: null, iop: null, sphere: null, cylinder: null, axis: null, add: null };
export const hasRx = (side: EyeSide) => side.sphere !== null || side.cylinder !== null || side.add !== null;

/** A power as an optician reads it: signed, two decimals, Latin digits. */
export const diopter = (value: number | null) => (value === null ? "" : `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}`);

export async function loadEyes(authFetch: AuthFetch, patientId: string, appointmentId?: string): Promise<EyeRecord | null> {
  try {
    const response = await authFetch(`/api/patients/${patientId}/eyes?appointmentId=${appointmentId ?? ""}`);
    return response.ok ? ((await response.json()) as EyeRecord) : null;
  } catch {
    return null;
  }
}

export async function saveEyes(authFetch: AuthFetch, patientId: string, input: EyeInput): Promise<Saved> {
  const response = await authFetch(`/api/patients/${patientId}/eyes`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
  const parsed = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return { ok: true, record: parsed as unknown as EyeRecord };
  return { ok: false, code: typeof parsed["code"] === "string" ? parsed["code"] : "INTERNAL", params: (parsed["params"] as Record<string, unknown>) ?? {} };
}
