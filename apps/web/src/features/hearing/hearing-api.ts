// CHARTS-DESIGN §14 (R4): the hearing record as the API returns it, and its save. Mirrors modules/ent/hearing-record.ts.
import type { Audiogram, Pta } from "./hearing-rules.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface HearingState { audiogram: Audiogram; ptaRight: Pta; ptaLeft: Pta; reason: string | null; recordedBy: string; recordedAt: string }
export interface HearingRow { visitId: string; appointmentId: string; date: string; draft: boolean; current: HearingState; trail: HearingState[] }
export interface HearingRecord { patientId: string; rows: HearingRow[]; currentVisit: { visitId: string; appointmentId: string; date: string } | null }
export type Saved = { ok: true; record: HearingRecord } | { ok: false; code: string; params: Record<string, unknown> };

export async function loadHearing(authFetch: AuthFetch, patientId: string, appointmentId?: string): Promise<HearingRecord | null> {
  const response = appointmentId === undefined
    ? await authFetch(`/api/patients/${encodeURIComponent(patientId)}/hearing`)
    : await authFetch(`/api/patients/${encodeURIComponent(patientId)}/hearing?appointmentId=${encodeURIComponent(appointmentId)}`);
  return response.ok ? ((await response.json()) as HearingRecord) : null;
}

export async function saveHearing(authFetch: AuthFetch, patientId: string, input: { appointmentId?: string; visitId?: string; audiogram: Audiogram; reason?: string | null }): Promise<Saved> {
  const response = await authFetch(`/api/patients/${encodeURIComponent(patientId)}/hearing`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return { ok: true, record: body as unknown as HearingRecord };
  return { ok: false, code: typeof body["code"] === "string" ? body["code"] : "INTERNAL", params: (body["params"] as Record<string, unknown>) ?? {} };
}
