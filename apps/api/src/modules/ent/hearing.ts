// CHARTS-DESIGN §14: the audiogram's rules. Thresholds in dB HL, −10 to 120 in 5 dB steps, per ear, air and bone, at six frequencies;
// a cell may be blank, masked, or "no response" at its level. PTA is WHO's four-frequency mean (500, 1k, 2k, 4k Hz air), per ear.
export const FREQUENCIES = [250, 500, 1000, 2000, 4000, 8000] as const;
export const PTA_FREQUENCIES = [500, 1000, 2000, 4000] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export type Ear = "right" | "left";
export type Conduction = "air" | "bone";

export interface Cell { db: number; masked: boolean; noResponse: boolean }
export type Thresholds = Partial<Record<`${Frequency}`, Cell>>;
export interface EarThresholds { air: Thresholds; bone: Thresholds }
export interface Audiogram { right: EarThresholds; left: EarThresholds }

export const EMPTY_AUDIOGRAM: Audiogram = { right: { air: {}, bone: {} }, left: { air: {}, bone: {} } };
export const DB_MIN = -10;
export const DB_MAX = 120;

const isCell = (value: unknown): value is Cell =>
  typeof value === "object" && value !== null && typeof (value as Cell).db === "number"
  && typeof (value as Cell).masked === "boolean" && typeof (value as Cell).noResponse === "boolean";

export function audiogramProblems(value: unknown): { audiogram: Audiogram | null; fields: string[] } {
  const fields: string[] = [];
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const out = { right: { air: {}, bone: {} }, left: { air: {}, bone: {} } } as Audiogram;
  for (const ear of ["right", "left"] as const) {
    const sides = (typeof raw[ear] === "object" && raw[ear] !== null ? raw[ear] : {}) as Record<string, unknown>;
    for (const conduction of ["air", "bone"] as const) {
      const cells = (typeof sides[conduction] === "object" && sides[conduction] !== null ? sides[conduction] : {}) as Record<string, unknown>;
      for (const [key, cell] of Object.entries(cells)) {
        const at = `${ear}.${conduction}.${key}`;
        if (!(FREQUENCIES as readonly number[]).includes(Number(key))) { fields.push(at); continue; }
        if (cell === null || cell === undefined) continue;
        if (!isCell(cell) || !Number.isInteger(cell.db) || cell.db < DB_MIN || cell.db > DB_MAX || cell.db % 5 !== 0) { fields.push(at); continue; }
        out[ear][conduction][key as `${Frequency}`] = { db: cell.db, masked: cell.masked, noResponse: cell.noResponse };
      }
    }
  }
  return { audiogram: fields.length === 0 ? out : null, fields };
}

export function pta(ear: EarThresholds): { value: number; missing: [] } | { value: null; missing: number[] } {
  const missing = PTA_FREQUENCIES.filter((frequency) => {
    const cell = ear.air[`${frequency}`];
    return cell === undefined || cell.noResponse;
  });
  if (missing.length > 0) return { value: null, missing };
  const sum = PTA_FREQUENCIES.reduce((total, frequency) => total + ear.air[`${frequency}`]!.db, 0);
  return { value: Math.round((sum / PTA_FREQUENCIES.length) * 10) / 10, missing: [] };
}

export const isEmptyAudiogram = (audiogram: Audiogram): boolean =>
  (["right", "left"] as const).every((ear) => (["air", "bone"] as const).every((conduction) => Object.keys(audiogram[ear][conduction]).length === 0));
