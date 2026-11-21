// CHARTS-DESIGN §14.2: the audiogram's geometry, drawn from the numbers. Frequency on a log axis left to right, dB HL increasing downward,
// and one octave as wide as 20 dB is tall (ASHA 1990). Pure, so the aspect is pinned by a test rather than trusted to a stylesheet.
import { DB_MAX, DB_MIN, FREQUENCIES } from "./hearing-rules.ts";

export const UNIT = 40;
export const MARGIN = { axis: 34, end: 10, top: 22, bottom: 10 } as const;
const FIRST_OCTAVE = Math.log2(FREQUENCIES[0]) - 0.5;
const OCTAVES = Math.log2(FREQUENCIES[FREQUENCIES.length - 1]!) + 0.5 - FIRST_OCTAVE;

export const plotWidth = OCTAVES * UNIT;
export const plotHeight = ((DB_MAX - DB_MIN) / 20) * UNIT;
export const width = MARGIN.axis + plotWidth + MARGIN.end;
export const height = MARGIN.top + plotHeight + MARGIN.bottom;

export const xOf = (frequency: number): number => MARGIN.axis + (Math.log2(frequency) - FIRST_OCTAVE) * UNIT;
export const yOf = (db: number): number => MARGIN.top + ((db - DB_MIN) / 20) * UNIT;
export const DB_TICKS = Array.from({ length: (DB_MAX - DB_MIN) / 10 + 1 }, (_v, index) => DB_MIN + index * 10);
