// Release F3b: the doctor's own copies of their specialty fields. Mirrors apps/api/src/modules/section-templates/; only the
// caller's own copies exist on these routes, so another doctor's copy can never be offered.
type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export const MAX_OWN_FIELDS = 20;
export const OWN_LABEL = /^[A-Za-z0-9 ]+$/;
export const OWN_FIELD_TYPES = ["text", "long", "number", "choice", "yesno", "date"] as const;
export type OwnFieldType = (typeof OWN_FIELD_TYPES)[number];
export type FieldType = OwnFieldType | "chart";

export interface TemplateField {
  key: string;
  label: string;
  /** Ruled 2026-11-26: the server's Arabic label, null on a doctor's own field. */
  labelAr?: string | null;
  type: FieldType;
  unit?: string;
  choices?: string[];
  min?: number;
  max?: number;
  component?: "odontogram" | "growth";
  componentVersion?: number;
}

export interface CopyField extends TemplateField {
  source: "default" | "own";
  hidden: boolean;
}

export interface SpecialtyTemplateView {
  code: string;
  position: number;
  latestVersion: number;
  latestShowVitals: boolean;
  defaults: TemplateField[];
  copy: { id: string; basedOnVersion: number; fields: CopyField[]; showVitals: boolean } | null;
  removalNotes: Record<string, { en: string; ar: string }>;
}

/** One field as the PATCH takes it: a default by key (with `hidden`), an own field whole; a new own field has no key yet. */
export type FieldEdit = { key?: string; hidden: boolean; label?: string; type?: FieldType; unit?: string; choices?: string[] };

export type CopyResult = { ok: true; copy: { id: string; basedOnVersion: number; fields: CopyField[] } } | { ok: false; code: string; params: Record<string, unknown> };

async function outcome(response: Response): Promise<CopyResult> {
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.ok) return { ok: true, copy: body as unknown as Extract<CopyResult, { ok: true }>["copy"] };
  return { ok: false, code: typeof body?.["code"] === "string" ? (body["code"] as string) : "INTERNAL", params: (body?.["params"] as Record<string, unknown>) ?? {} };
}

export async function loadOwnTemplates(authFetch: AuthFetch): Promise<SpecialtyTemplateView[]> {
  const response = await authFetch("/api/me/section-templates");
  if (!response.ok) throw new Error(`GET /me/section-templates -> ${response.status}`);
  return (await response.json()) as SpecialtyTemplateView[];
}

export async function createOwnCopy(authFetch: AuthFetch, code: string): Promise<CopyResult> {
  return outcome(await authFetch("/api/me/section-templates", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) }));
}

export async function saveOwnCopy(authFetch: AuthFetch, id: string, fields: FieldEdit[]): Promise<CopyResult> {
  return outcome(await authFetch(`/api/section-templates/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ fields }) }));
}

export async function adoptLatest(authFetch: AuthFetch, id: string): Promise<CopyResult> {
  return outcome(await authFetch(`/api/section-templates/${id}/adopt`, { method: "POST" }));
}

export function versionChanges(view: SpecialtyTemplateView): { added: TemplateField[]; removed: CopyField[]; vitals: "hides" | "shows" | null } | null {
  if (view.copy === null || view.copy.basedOnVersion >= view.latestVersion) return null;
  const latest = new Set(view.defaults.map((field) => field.key));
  const current = new Set(view.copy.fields.map((field) => field.key));
  return {
    added: view.defaults.filter((field) => !current.has(field.key)),
    removed: view.copy.fields.filter((field) => field.source === "default" && !latest.has(field.key)),
    vitals: view.copy.showVitals === view.latestShowVitals ? null : view.latestShowVitals ? "shows" : "hides",
  };
}

export function asEdit(field: CopyField): FieldEdit {
  if (field.source === "default") return { key: field.key, hidden: field.hidden };
  const edit: FieldEdit = { key: field.key, hidden: field.hidden, label: field.label, type: field.type };
  if (field.unit !== undefined) edit.unit = field.unit;
  if (field.choices !== undefined) edit.choices = field.choices;
  return edit;
}
