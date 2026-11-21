// CHARTS-DESIGN §14, as the API's modules/ent/hearing.ts: six frequencies, −10 to 120 dB HL, and PTA as WHO's four-frequency air mean,
// none when any of the four is blank or no response. Hearing.spec.tsx pins the same numbers as the API's unit test.
export const FREQUENCIES = [250, 500, 1000, 2000, 4000, 8000] as const;
export const PTA_FREQUENCIES = [500, 1000, 2000, 4000] as const;
export const DB_MIN = -10;
export const DB_MAX = 120;
export type Frequency = (typeof FREQUENCIES)[number];
export type Ear = "right" | "left";
export type Conduction = "air" | "bone";

export interface Cell { db: number; masked: boolean; noResponse: boolean }
export type Thresholds = Partial<Record<`${Frequency}`, Cell>>;
export interface EarThresholds { air: Thresholds; bone: Thresholds }
export interface Audiogram { right: EarThresholds; left: EarThresholds } // rtl-allow-physical: anatomical ears
export type Pta = { value: number; missing: [] } | { value: null; missing: number[] };

export const EMPTY_AUDIOGRAM: Audiogram = { right: { air: {}, bone: {} }, left: { air: {}, bone: {} } }; // rtl-allow-physical: anatomical ears

export function pta(ear: EarThresholds): Pta {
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

export const ptaText = (label: string, value: Pta): string =>
  value.value === null ? `${label}: no PTA, ${value.missing.map((frequency) => `${frequency} Hz`).join(", ")} not measured` : `${label}: ${value.value} dB HL`;
