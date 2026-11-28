// QA 2026-11-28 B4: every new prescription line names its dose, frequency and duration with a unit, the same rules the CHECKs on
// prescription_items hold. Pure, so the refusal and the web's own form can be tested without a database.
export const DOSE_UNITS = ["TABLET", "CAPSULE", "ML", "DROP", "SACHET", "SPOON", "PUFF", "AMPOULE", "SUPPOSITORY", "APPLICATION"] as const;
export const FREQUENCY_UNITS = ["PER_DAY", "EVERY_HOURS", "AS_NEEDED"] as const;
export const DURATION_UNITS = ["DAYS", "WEEKS", "MONTHS", "ONGOING"] as const;

export interface DoseParts {
  dose: string;
  frequency: string;
  duration: string;
  doseUnit?: string | null;
  frequencyUnit?: string | null;
  durationUnit?: string | null;
}

const POSITIVE_DECIMAL = /^[0-9]+([.][0-9]+)?$/;
const ZERO = /^0+([.]0+)?$/;
const COUNT = /^[1-9][0-9]{0,2}$/;

const doseOk = (p: DoseParts): boolean =>
  (DOSE_UNITS as readonly string[]).includes(p.doseUnit ?? "") && POSITIVE_DECIMAL.test(p.dose) && !ZERO.test(p.dose);

const frequencyOk = (p: DoseParts): boolean =>
  p.frequencyUnit === "AS_NEEDED" ? p.frequency === "" : (p.frequencyUnit === "PER_DAY" || p.frequencyUnit === "EVERY_HOURS") && COUNT.test(p.frequency);

const durationOk = (p: DoseParts): boolean =>
  p.durationUnit === "ONGOING" ? p.duration === "" : ["DAYS", "WEEKS", "MONTHS"].includes(p.durationUnit ?? "") && COUNT.test(p.duration);

/** The parts of a line that are missing or malformed, in the order they are written: empty when the line is complete. */
export function incompleteDoseParts(parts: DoseParts): ("dose" | "frequency" | "duration")[] {
  return [
    ...(doseOk(parts) ? [] : (["dose"] as const)),
    ...(frequencyOk(parts) ? [] : (["frequency"] as const)),
    ...(durationOk(parts) ? [] : (["duration"] as const)),
  ];
}
