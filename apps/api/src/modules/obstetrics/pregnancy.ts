// CHARTS-DESIGN §11.1: pregnancy dates, pure. EDD = LMP + 280 days (ACOG CO 700); gestational age is counted back from the EDD, so an
// ultrasound-dated EDD moves it too; the redating thresholds are ACOG's, shown as advice only (Q6). Dates are ISO strings, never the clock.
export const PREGNANCY_DAYS = 280;

const toDay = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
const fromDay = (day: number): string => new Date(day * 86_400_000).toISOString().slice(0, 10);

export function eddFromLmp(lmp: string): string {
  return fromDay(toDay(lmp) + PREGNANCY_DAYS);
}

export function eddFromScan(scanDate: string, gestationalDaysAtScan: number): string {
  return fromDay(toDay(scanDate) + PREGNANCY_DAYS - gestationalDaysAtScan);
}

export interface GestationalAge { totalDays: number; weeks: number; days: number }

export function gestationalAge(edd: string, onDate: string): GestationalAge {
  const totalDays = toDay(onDate) - (toDay(edd) - PREGNANCY_DAYS);
  return { totalDays, weeks: Math.floor(totalDays / 7), days: ((totalDays % 7) + 7) % 7 };
}

/** ACOG CO 700: the discrepancy, in days, beyond which an ultrasound at this gestational age supports redating. */
export function redatingThresholdDays(gestationalDaysAtScan: number): number {
  if (gestationalDaysAtScan < 9 * 7) return 5;
  if (gestationalDaysAtScan < 16 * 7) return 7;
  if (gestationalDaysAtScan < 22 * 7) return 10;
  if (gestationalDaysAtScan < 28 * 7) return 14;
  return 21;
}

export interface RedatingAdvice { differenceDays: number; thresholdDays: number; supportsRedating: boolean }

export function redatingAdvice(lmpEdd: string, scanEdd: string, gestationalDaysAtScan: number): RedatingAdvice {
  const differenceDays = toDay(scanEdd) - toDay(lmpEdd);
  const thresholdDays = redatingThresholdDays(gestationalDaysAtScan);
  return { differenceDays, thresholdDays, supportsRedating: Math.abs(differenceDays) > thresholdDays };
}
