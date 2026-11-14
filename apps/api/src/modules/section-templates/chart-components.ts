// A chart field's component (CHARTS-DESIGN §3–4): the vendor's fixed list, each version pinning what its value may hold.
// Pure. The odontogram stores FDI teeth with tooth- and surface-level conditions; the growth chart stores nothing (§5.2a).
export const CHART_COMPONENTS = { odontogram: [1], growth: [1] } as const;
export type ChartComponent = keyof typeof CHART_COMPONENTS;

const PERMANENT = [1, 2, 3, 4].flatMap((q) => [1, 2, 3, 4, 5, 6, 7, 8].map((t) => `${q}${t}`));
const PRIMARY = [5, 6, 7, 8].flatMap((q) => [1, 2, 3, 4, 5].map((t) => `${q}${t}`));
export const TEETH = { PERMANENT, PRIMARY, MIXED: [...PERMANENT, ...PRIMARY] } as const;
export const SURFACES = ["M", "D", "O", "B", "L"] as const;
export const SURFACE_CONDITIONS = ["CARIES", "FILLED", "FRACTURED", "SEALANT"] as const;
export const TOOTH_CONDITIONS = [
  "SOUND", "MISSING", "CROWN", "ROOT_CANAL_TREATED", "IMPLANT", "BRIDGE_ABUTMENT", "PONTIC",
  "IMPACTED", "UNERUPTED", "MOBILE", "RETAINED_ROOT", "EXTRACTION_INDICATED",
] as const;
const NOTE_MAX = 200;

export interface ToothRecord { tooth?: string[]; surfaces?: Partial<Record<(typeof SURFACES)[number], string[]>>; note?: string }
export interface OdontogramValue { dentition: keyof typeof TEETH; teeth: Record<string, ToothRecord> }

export function isChartComponent(component: unknown, version: unknown): component is ChartComponent {
  return typeof component === "string" && Object.hasOwn(CHART_COMPONENTS, component)
    && (CHART_COMPONENTS[component as ChartComponent] as readonly number[]).includes(version as number);
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const onlyKeys = (value: Record<string, unknown>, allowed: readonly string[]) => Object.keys(value).every((key) => allowed.includes(key));
const conditionList = (value: unknown, allowed: readonly string[]) =>
  Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === "string" && allowed.includes(item)) && new Set(value).size === value.length;

function validTooth(record: unknown): boolean {
  if (!isObject(record) || !onlyKeys(record, ["tooth", "surfaces", "note"])) return false;
  if (record["tooth"] !== undefined && !conditionList(record["tooth"], TOOTH_CONDITIONS)) return false;
  if (record["note"] !== undefined && (typeof record["note"] !== "string" || record["note"].length > NOTE_MAX)) return false;
  const surfaces = record["surfaces"];
  if (surfaces !== undefined && (!isObject(surfaces) || !onlyKeys(surfaces, SURFACES) || !Object.values(surfaces).every((list) => conditionList(list, SURFACE_CONDITIONS)))) return false;
  return record["tooth"] !== undefined || record["note"] !== undefined || (isObject(surfaces) && Object.keys(surfaces).length > 0);
}

export function validOdontogram(value: unknown): value is OdontogramValue {
  if (!isObject(value) || !onlyKeys(value, ["dentition", "teeth"]) || !isObject(value["teeth"])) return false;
  const dentition = value["dentition"];
  if (typeof dentition !== "string" || !Object.hasOwn(TEETH, dentition)) return false;
  const allowed: readonly string[] = TEETH[dentition as keyof typeof TEETH];
  return Object.entries(value["teeth"]).every(([tooth, record]) => allowed.includes(tooth) && validTooth(record));
}

export function chartValueFits(component: ChartComponent, value: unknown): boolean {
  return component === "odontogram" && validOdontogram(value);
}

export const isEmptyChartValue = (value: unknown): boolean =>
  isObject(value) && isObject(value["teeth"]) && Object.keys(value["teeth"]).length === 0 && value["dentition"] === "PERMANENT";
