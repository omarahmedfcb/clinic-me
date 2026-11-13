// Release F3: a section's values are checked against the section's own snapshot, never the live template, so a field added
// later cannot reach an old visit. Pure; text is kept byte-identical, a blank or null value is dropped, and no values is empty.
import { chartValueFits, isEmptyChartValue, type OdontogramValue } from "./chart-components.ts";
import type { CopyField, FieldDefinition } from "./section-fields.ts";
import { copyOfDefaults } from "./section-fields.ts";

export type SectionValue = string | number | boolean | OdontogramValue;
export type ValuesOutcome =
  | { ok: true; values: Record<string, SectionValue> }
  | { ok: false; code: "UNKNOWN_SECTION_FIELD" | "SECTION_VALUE_INVALID"; name: string };

const TEXT_MAX = { text: 200, long: 4000 } as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function fits(field: CopyField, value: unknown): boolean {
  switch (field.type) {
    case "text":
    case "long":
      return typeof value === "string" && value.length <= TEXT_MAX[field.type];
    case "number":
      return typeof value === "number" && Number.isFinite(value) && (field.min === undefined || value >= field.min) && (field.max === undefined || value <= field.max);
    case "choice":
      return typeof value === "string" && (field.choices ?? []).includes(value);
    case "yesno":
      return typeof value === "boolean";
    case "date":
      return typeof value === "string" && validDate(value);
    case "chart":
      return field.component !== undefined && chartValueFits(field.component, value);
  }
}

export function validateSectionValues(snapshot: CopyField[], values: Record<string, unknown>): ValuesOutcome {
  const visible = new Map(snapshot.filter((field) => !field.hidden).map((field) => [field.key, field]));
  const kept: Record<string, SectionValue> = {};
  for (const [key, value] of Object.entries(values)) {
    const field = visible.get(key);
    if (field === undefined) return { ok: false, code: "UNKNOWN_SECTION_FIELD", name: key };
    if (value === null || (typeof value === "string" && value.trim() === "") || (field.type === "chart" && isEmptyChartValue(value))) continue;
    if (!fits(field, value)) return { ok: false, code: "SECTION_VALUE_INVALID", name: key };
    kept[key] = value as SectionValue;
  }
  return { ok: true, values: kept };
}

export function isEmptySection(values: unknown): boolean {
  return typeof values !== "object" || values === null || Object.keys(values).length === 0;
}

export function snapshotOf(copy: { basedOnVersion: number; fields: unknown } | null, latest: { version: number; fields: unknown }): { basedOnVersion: number; fields: CopyField[] } {
  if (copy !== null) return { basedOnVersion: copy.basedOnVersion, fields: copy.fields as CopyField[] };
  return { basedOnVersion: latest.version, fields: copyOfDefaults(latest.fields as FieldDefinition[]) };
}
