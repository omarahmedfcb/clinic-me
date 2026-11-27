// Release F3: a visit's specialty sections. Mirrors apps/api/src/modules/clinical/visit-sections.ts; a refusal comes back as
// its code and params, so the section can say which field was refused.
type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type SectionFieldType = "text" | "long" | "number" | "choice" | "yesno" | "date" | "chart";
export type SectionValue = string | number | boolean | { [key: string]: unknown };

export interface SectionField {
  key: string;
  label: string;
  /** Ruled 2026-11-26: shown alone on an Arabic screen; null on a doctor's own field, absent from an older payload. */
  labelAr?: string | null;
  type: SectionFieldType;
  unit?: string;
  choices?: string[];
  choicesAr?: (string | null)[];
  min?: number;
  max?: number;
  component?: "odontogram" | "growth";
  componentVersion?: number;
  source: "default" | "own";
}

export const isChart = (field: SectionField): boolean => field.type === "chart";

export const chartValues = (section: VisitSection): Record<string, SectionValue> =>
  Object.fromEntries(section.fields.filter(isChart).flatMap((field) => (section.values[field.key] === undefined ? [] : [[field.key, section.values[field.key] as SectionValue]])));

export function valuesToSave(fields: SectionField[], stored: Record<string, SectionValue>, typed: (field: SectionField) => SectionValue | null): Record<string, SectionValue | null> {
  return Object.fromEntries(fields.map((field) => [field.key, isChart(field) ? (stored[field.key] ?? null) : typed(field)]));
}

export interface VisitSection {
  id: string;
  code: string;
  basedOnVersion: number;
  /** Ruled 2026-11-21: false when this section's template version hides the vitals section; absent reads as shown. */
  showVitals?: boolean;
  fields: SectionField[];
  values: Record<string, SectionValue>;
  revision: number;
  /** F4: each correction after completion, oldest first, with the values it replaced. */
  revisions?: { id: string; previousValues: Record<string, SectionValue>; reason: string; createdAt: string }[];
}

export type SectionRefused = { ok: false; code: string; params: Record<string, unknown> };

async function refused(response: Response): Promise<SectionRefused> {
  const body = (await response.json().catch(() => null)) as { code?: string; params?: Record<string, unknown> } | null;
  return { ok: false, code: body?.code ?? "INTERNAL", params: body?.params ?? {} };
}

async function sectionsFrom(response: Response): Promise<VisitSection[]> {
  if (!response.ok) return [];
  const body: unknown = await response.json().catch(() => null);
  return Array.isArray(body) ? (body as VisitSection[]) : [];
}

export async function loadSections(authFetch: AuthFetch, appointmentId: string, visitId: string): Promise<VisitSection[]> {
  return sectionsFrom(await authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/sections`));
}

export async function openSections(authFetch: AuthFetch, appointmentId: string, visitId: string): Promise<VisitSection[]> {
  return sectionsFrom(await authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/sections/open`, { method: "POST" }));
}

export async function saveSection(
  authFetch: AuthFetch,
  appointmentId: string,
  visitId: string,
  code: string,
  values: Record<string, SectionValue | null>,
): Promise<{ ok: true; section: VisitSection } | SectionRefused> {
  const response = await authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/sections/${code}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ values }),
  });
  return response.ok ? { ok: true, section: (await response.json()) as VisitSection } : refused(response);
}

/** Opened but never filled is empty content: it is not printed, and a visit with only such sections has none. */
export const filledSections = (sections: VisitSection[]): VisitSection[] =>
  sections.filter((section) => section.fields.some((field) => section.values[field.key] !== undefined && (!isChart(field) || field.component === "odontogram")));
