// CHARTS-DESIGN §17: sending a sheet from inside a visit, the visit's sends, and the public link's one sheet. Mirrors the API's shapes.
import type { Refusal } from "../../i18n/refusals.ts";
import type { EyeRecord } from "../eyes/eyes-api.ts";
import type { PregnancyRecord } from "../pregnancy/pregnancy-api.ts";
import type { VaccinationRecord } from "../vaccinations/vaccinations-api.ts";
import type { PlanItem } from "../visits/dental-plan-api.ts";
import type { NutritionRow } from "../nutrition/nutrition-api.ts";
import type { HearingRow } from "../hearing/hearing-api.ts";
import type { PublicVisitDocuments } from "../documents/documents-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type SheetKind = "VACCINATIONS" | "TREATMENT_PLAN" | "ANTENATAL" | "SPECTACLES" | "DIET_PLAN" | "HEARING";
export type SendState = "QUEUED" | "HELD_TEMPLATE" | "HELD_NO_CONNECTION";
export interface SheetSend { id: string; kind: SheetKind; sentAt: string; status: string; state: SendState | "SENT" | "FAILED" | "EXPIRED" }

export type SendResult = { ok: true; id: string; state: SendState } | ({ ok: false } & Refusal);

export async function sendSheet(authFetch: AuthFetch, appointmentId: string, kind: SheetKind): Promise<SendResult> {
  const response = await authFetch("/api/patient-sheets/send", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ appointmentId, kind }),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return { ok: true, id: String(body["id"]), state: body["state"] as SendState };
  return { ok: false, code: typeof body["code"] === "string" ? body["code"] : "INTERNAL", params: (body["params"] as Record<string, unknown>) ?? {} };
}

export async function loadSends(authFetch: AuthFetch, appointmentId: string): Promise<SheetSend[]> {
  const response = await authFetch(`/api/patient-sheets?appointmentId=${encodeURIComponent(appointmentId)}`);
  return response.ok ? ((await response.json()) as SheetSend[]) : [];
}

export type SentPatient = Pick<PublicVisitDocuments["patient"], "patientId" | "fileNumber" | "fullNameAr" | "fullNameEn" | "nameSearchLatin" | "dateOfBirth" | "gender" | "phoneE164">;

/** What the link opens: the sheet's content as sent, and the letterhead read when opened. */
export type PublicSentSheet = Pick<PublicVisitDocuments, "clinic" | "doctor" | "images" | "currency"> & (
  | { kind: "VACCINATIONS"; content: { record: VaccinationRecord; patient: SentPatient; printedOn: string } }
  | { kind: "ANTENATAL"; content: { record: PregnancyRecord; patient: SentPatient; printedOn: string } }
  | { kind: "SPECTACLES"; content: { record: EyeRecord; patient: SentPatient; printedOn: string } }
  | { kind: "TREATMENT_PLAN"; content: { items: PlanItem[]; patient: SentPatient; printedOn: string } }
  | { kind: "DIET_PLAN"; content: { row: NutritionRow | null; ageYears: number | null; patient: SentPatient; printedOn: string } }
  | { kind: "HEARING"; content: { row: HearingRow | null; patient: SentPatient; printedOn: string } }
);

export async function loadSentSheet(token: string, render: boolean): Promise<PublicSentSheet | null> {
  try {
    const response = await fetch(`/api/public/patient-sheets/${encodeURIComponent(token)}${render ? "?render=1" : ""}`, {
      headers: { accept: "application/json" }, referrerPolicy: "no-referrer",
    });
    return response.ok ? ((await response.json()) as PublicSentSheet) : null;
  } catch {
    return null;
  }
}

export const sheetPdfUrl = (token: string): string => `/api/public/patient-sheets/${encodeURIComponent(token)}/pdf`;
