// Release F2 (TEMPLATES-DESIGN §5): a doctor's edit becomes their copy; default fields come back unchanged but for `hidden`
// (the trigger checks again), and own fields (no key, or `own_`) are labelled in Latin letters, digits and spaces (ruled 2026-11-03).
import { isDeepStrictEqual } from "node:util";

export const FIELD_TYPES = ["text", "long", "number", "choice", "yesno", "date"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export interface FieldDefinition {
  key: string;
  label: string;
  type: FieldType;
  unit?: string;
  choices?: string[];
  min?: number;
  max?: number;
}

export interface CopyField extends FieldDefinition {
  source: "default" | "own";
  hidden: boolean;
}

export interface FieldEdit {
  key?: string;
  hidden?: boolean;
  label?: string;
  type?: FieldType;
  unit?: string;
  choices?: string[];
  min?: number;
  max?: number;
}

export const MAX_OWN_FIELDS = 20;

export function ownLabelIsLatin(label: unknown, key: unknown): boolean {
  const own = typeof key !== "string" || key.startsWith("own_");
  return !own || (typeof label === "string" && /^[A-Za-z0-9 ]+$/.test(label));
}
const DEFINITION_KEYS = ["label", "type", "unit", "choices", "min", "max"] as const;

export type EditOutcome =
  | { ok: true; fields: CopyField[] }
  | { ok: false; code: "DEFAULT_FIELD_FIXED"; name: string }
  | { ok: false; code: "INVALID_FIELD" };

export function copyOfDefaults(template: FieldDefinition[]): CopyField[] {
  return template.map((field) => ({ ...field, source: "default", hidden: false }));
}

function definitionOf(edit: FieldEdit): Omit<FieldDefinition, "key"> | null {
  if (edit.label === undefined || edit.type === undefined) return null;
  if (edit.type === "choice" && (edit.choices === undefined || edit.choices.length < 2)) return null;
  if (edit.type !== "choice" && edit.choices !== undefined) return null;
  if (edit.type !== "number" && (edit.unit !== undefined || edit.min !== undefined || edit.max !== undefined)) return null;
  if (edit.min !== undefined && edit.max !== undefined && edit.min > edit.max) return null;
  const definition: Omit<FieldDefinition, "key"> = { label: edit.label.trim(), type: edit.type };
  if (definition.label === "") return null;
  for (const name of ["unit", "choices", "min", "max"] as const) {
    if (edit[name] !== undefined) Object.assign(definition, { [name]: edit[name] });
  }
  return definition;
}

export function applyEdit(template: FieldDefinition[], edits: FieldEdit[], newKey: () => string): EditOutcome {
  const defaults = new Map(template.map((field) => [field.key, field]));
  const seen = new Set<string>();
  const fields: CopyField[] = [];
  for (const edit of edits) {
    const key = edit.key ?? newKey();
    if (seen.has(key)) return { ok: false, code: "INVALID_FIELD" };
    seen.add(key);
    const fixed = defaults.get(key);
    if (fixed !== undefined) {
      const changed = DEFINITION_KEYS.some((name) => edit[name] !== undefined && !isDeepStrictEqual(edit[name], fixed[name]));
      if (changed) return { ok: false, code: "DEFAULT_FIELD_FIXED", name: key };
      fields.push({ ...fixed, source: "default", hidden: edit.hidden ?? false });
      continue;
    }
    if (!key.startsWith("own_")) return { ok: false, code: "INVALID_FIELD" };
    const definition = definitionOf(edit);
    if (definition === null) return { ok: false, code: "INVALID_FIELD" };
    fields.push({ key, ...definition, source: "own", hidden: edit.hidden ?? false });
  }
  const missing = template.find((field) => !seen.has(field.key));
  if (missing !== undefined) return { ok: false, code: "DEFAULT_FIELD_FIXED", name: missing.key };
  if (fields.filter((field) => field.source === "own").length > MAX_OWN_FIELDS) return { ok: false, code: "INVALID_FIELD" };
  return { ok: true, fields };
}
