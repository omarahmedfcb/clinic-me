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
  patch: Partial<Record<DraftField, string>>,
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
