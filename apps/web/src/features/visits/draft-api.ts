// The visit draft endpoints. Q2, Q4, Q7, Q17.
// A stale save is an outcome the screen must show, never an error it can retry through.

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface VisitDraft {
  id: string;
  appointmentId: string;
  revision: number;
  complaint: string | null;
  medicalHistory: string | null;
  examination: string | null;
  diagnosis: string | null;
  treatmentPlan: string | null;
  doctorNotes: string | null;
  updatedAt: string;
  resumed: boolean;
  /** PR 7b. Sent on open only — the screen needs the age for the paediatric field, and the last
   *  completed visit's numbers so this visit's read as a trend. */
  vitals?: Record<string, number> | null;
  patientDateOfBirth?: string | null;
  previousVitals?: Record<string, number> | null;
}

export type DraftField =
  | "complaint"
  | "medicalHistory"
  | "examination"
  | "diagnosis"
  | "treatmentPlan"
  | "doctorNotes";

export const DRAFT_FIELDS: readonly DraftField[] = [
  "complaint",
  "medicalHistory",
  "examination",
  "diagnosis",
  "treatmentPlan",
  "doctorNotes",
];

export type OpenResult =
  | { ok: true; draft: VisitDraft }
  | { ok: false; reason: "NOT_PRESENT" | "NOT_A_DOCTOR" | "NOT_FOUND" | "ERROR" };

export async function openDraft(authFetch: AuthFetch, appointmentId: string): Promise<OpenResult> {
  const response = await authFetch(`/api/appointments/${appointmentId}/visit/draft`, { method: "POST" });
  if (response.ok) return { ok: true, draft: (await response.json()) as VisitDraft };
  if (response.status === 409) return { ok: false, reason: "NOT_PRESENT" };
  if (response.status === 403) return { ok: false, reason: "NOT_A_DOCTOR" };
  if (response.status === 404) return { ok: false, reason: "NOT_FOUND" };
  return { ok: false, reason: "ERROR" };
}

export type SaveResult =
  | { ok: true; draft: VisitDraft }
  /** Someone saved first. `currentRevision` is what the row now holds. */
  | { ok: false; reason: "STALE"; currentRevision: number }
  | { ok: false; reason: "ERROR" };

export async function saveDraft(
  authFetch: AuthFetch,
  appointmentId: string,
  visitId: string,
  expectedRevision: number,
  patch: Partial<Record<DraftField, string>> & { vitals?: Record<string, number> },
): Promise<SaveResult> {
  const response = await authFetch(
    `/api/appointments/${appointmentId}/visit/draft/${visitId}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision, ...patch }),
    },
  );
  if (response.ok) return { ok: true, draft: (await response.json()) as VisitDraft };
  if (response.status === 409) {
    const body = (await response.json()) as { params?: { revision?: number } };
    return { ok: false, reason: "STALE", currentRevision: body.params?.revision ?? expectedRevision };
  }
  return { ok: false, reason: "ERROR" };
}

// --- PR 7b -------------------------------------------------------------------------------------

export interface ClinicalProfile {
  patientId: string;
  familyHistory: string | null;
  riskFactors: string | null;
  updatedAt: string | null;
}

export async function loadClinicalProfile(
  authFetch: AuthFetch,
  appointmentId: string,
): Promise<ClinicalProfile | null> {
  const response = await authFetch(`/api/appointments/${appointmentId}/clinical-profile`);
  return response.ok ? ((await response.json()) as ClinicalProfile) : null;
}

export async function saveClinicalProfile(
  authFetch: AuthFetch,
  appointmentId: string,
  patch: { familyHistory?: string; riskFactors?: string },
): Promise<boolean> {
  const response = await authFetch(`/api/appointments/${appointmentId}/clinical-profile`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  return response.ok;
}
