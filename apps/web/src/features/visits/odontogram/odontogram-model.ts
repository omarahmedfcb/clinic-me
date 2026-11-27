// The odontogram's value and vocabulary (CHARTS-DESIGN §4.1–4.3), mirroring apps/api/src/modules/section-templates/chart-
// components.ts. Pure. Stored in English codes, FDI, laid out as the dentist faces the patient: patient's right on the left.
import { ALL_TRANSLATION_KEYS, translatorFor, type TranslationKey } from "../../../i18n/strings.ts";

export type Dentition = "PERMANENT" | "PRIMARY" | "MIXED";
export type Surface = "M" | "D" | "O" | "B" | "L";
export interface ToothRecord { tooth?: string[]; surfaces?: Partial<Record<Surface, string[]>>; note?: string }
export interface OdontogramValue { dentition: Dentition; teeth: Record<string, ToothRecord> }

export const SURFACES: Surface[] = ["M", "D", "O", "B", "L"];
export const SURFACE_CONDITIONS = ["CARIES", "FILLED", "FRACTURED", "SEALANT"] as const;
export const TOOTH_CONDITIONS = [
  "SOUND", "MISSING", "CROWN", "ROOT_CANAL_TREATED", "IMPLANT", "BRIDGE_ABUTMENT", "PONTIC",
  "IMPACTED", "UNERUPTED", "MOBILE", "RETAINED_ROOT", "EXTRACTION_INDICATED",
] as const;
export const NOTE_MAX = 200;

type Translate = (key: TranslationKey) => string;
const ENGLISH_T = translatorFor("en");
export const conditionLabel = (condition: string, t: Translate = ENGLISH_T): string =>
  (ALL_TRANSLATION_KEYS as readonly string[]).includes(`odontogram.condition.${condition}`) ? t(`odontogram.condition.${condition}` as TranslationKey) : condition;
export const CONDITION_MARK: Record<string, string> = {
  SOUND: "✓", MISSING: "✕", CROWN: "CR", ROOT_CANAL_TREATED: "RCT", IMPLANT: "IMP", BRIDGE_ABUTMENT: "AB", PONTIC: "PON",
  IMPACTED: "IMPC", UNERUPTED: "UE", MOBILE: "MOB", RETAINED_ROOT: "RR", EXTRACTION_INDICATED: "EXT",
};

const seq = (quadrant: number, count: number, reverse: boolean) => {
  const teeth = Array.from({ length: count }, (_, index) => `${quadrant}${index + 1}`);
  return reverse ? teeth.reverse() : teeth;
};
const PERMANENT_ROWS = [[...seq(1, 8, true), ...seq(2, 8, false)], [...seq(4, 8, true), ...seq(3, 8, false)]];
const PRIMARY_ROWS = [[...seq(5, 5, true), ...seq(6, 5, false)], [...seq(8, 5, true), ...seq(7, 5, false)]];

export function rowsFor(dentition: Dentition): string[][] {
  if (dentition === "PERMANENT") return PERMANENT_ROWS;
  if (dentition === "PRIMARY") return PRIMARY_ROWS;
  return [PERMANENT_ROWS[0] as string[], PRIMARY_ROWS[0] as string[], PRIMARY_ROWS[1] as string[], PERMANENT_ROWS[1] as string[]];
}
export const teethOf = (dentition: Dentition): string[] => rowsFor(dentition).flat();

const quadrantOf = (tooth: string) => Number(tooth[0]);
export const isUpper = (tooth: string) => [1, 2, 5, 6].includes(quadrantOf(tooth));
const isAnterior = (tooth: string) => Number(tooth[1]) <= 3;
export const mesialOnRight = (tooth: string) => [1, 4, 5, 8].includes(quadrantOf(tooth));

export function surfaceLabel(tooth: string, surface: Surface): string {
  if (surface === "O") return isAnterior(tooth) ? "I" : "O";
  if (surface === "B") return isAnterior(tooth) ? "F" : "B";
  if (surface === "L") return isUpper(tooth) ? "P" : "L";
  return surface;
}

const without = <T>(list: T[] | undefined, item: T): T[] => (list ?? []).filter((entry) => entry !== item);
const toggled = (list: string[] | undefined, item: string): string[] => (list ?? []).includes(item) ? without(list, item) : [...(list ?? []), item];

function tidy(record: ToothRecord): ToothRecord | null {
  const next: ToothRecord = {};
  if ((record.tooth ?? []).length > 0) next.tooth = record.tooth as string[];
  const surfaces = Object.fromEntries(Object.entries(record.surfaces ?? {}).filter(([, list]) => (list ?? []).length > 0));
  if (Object.keys(surfaces).length > 0) next.surfaces = surfaces;
  if (record.note !== undefined && record.note !== "") next.note = record.note;
  return Object.keys(next).length === 0 ? null : next;
}

export function withTooth(value: OdontogramValue, tooth: string, change: (record: ToothRecord) => ToothRecord): OdontogramValue {
  const next = tidy(change(value.teeth[tooth] ?? {}));
  const teeth = { ...value.teeth };
  if (next === null) delete teeth[tooth];
  else teeth[tooth] = next;
  return { ...value, teeth };
}

export const toggleToothCondition = (value: OdontogramValue, tooth: string, condition: string) =>
  withTooth(value, tooth, (record) => ({ ...record, tooth: toggled(record.tooth, condition) }));
export const toggleSurfaceCondition = (value: OdontogramValue, tooth: string, surface: Surface, condition: string) =>
  withTooth(value, tooth, (record) => ({ ...record, surfaces: { ...record.surfaces, [surface]: toggled(record.surfaces?.[surface], condition) } }));
export const setNote = (value: OdontogramValue, tooth: string, note: string) => withTooth(value, tooth, (record) => ({ ...record, note }));

export const canSwitchTo = (value: OdontogramValue, dentition: Dentition) => Object.keys(value.teeth).every((tooth) => teethOf(dentition).includes(tooth));

export function findingLines(value: OdontogramValue, t: Translate = ENGLISH_T): string[] {
  return teethOf("MIXED")
    .filter((tooth) => value.teeth[tooth] !== undefined)
    .sort((a, b) => Number(a) - Number(b))
    .map((tooth) => {
      const record = value.teeth[tooth] as ToothRecord;
      const parts = [
        ...(record.tooth ?? []).map((condition) => conditionLabel(condition, t)),
        ...SURFACES.filter((surface) => (record.surfaces?.[surface] ?? []).length > 0)
          .map((surface) => `${surfaceLabel(tooth, surface)}: ${(record.surfaces?.[surface] ?? []).map((c) => conditionLabel(c, t)).join(", ")}`),
        ...(record.note === undefined ? [] : [`${t("odontogram.note")}: ${record.note}`]),
      ];
      return `${tooth} — ${parts.join("; ")}`;
    });
}

export const emptyChart = (dentition: Dentition = "PERMANENT"): OdontogramValue => ({ dentition, teeth: {} });
export const asOdontogram = (value: unknown): OdontogramValue | undefined =>
  typeof value === "object" && value !== null && "dentition" in value && "teeth" in value ? (value as OdontogramValue) : undefined;
