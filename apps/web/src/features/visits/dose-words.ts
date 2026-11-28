// QA 2026-11-28 B4: a prescription line's dose, frequency and duration in Arabic words with Latin digits, and the same completeness
// rule the API and the CHECKs on prescription_items hold. A line saved before units existed reads as written.
export const DOSE_UNITS = ["TABLET", "CAPSULE", "ML", "DROP", "SACHET", "SPOON", "PUFF", "AMPOULE", "SUPPOSITORY", "APPLICATION"] as const;
export const FREQUENCY_UNITS = ["PER_DAY", "EVERY_HOURS", "AS_NEEDED"] as const;
export const DURATION_UNITS = ["DAYS", "WEEKS", "MONTHS", "ONGOING"] as const;

export interface DoseLine {
  dose: string;
  frequency: string;
  duration: string;
  doseUnit?: string | null;
  frequencyUnit?: string | null;
  durationUnit?: string | null;
}

/** One, two, three to ten, and eleven or more: the four forms an Arabic count takes. */
type Forms = readonly [one: string, two: string, few: string, many: string];

const counted = (n: number, [one, two, few, many]: Forms): string => {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n === 0.5) return `نصف ${one}`;
  if (!Number.isInteger(n)) return `${n} ${one}`;
  return n <= 10 ? `${n} ${few}` : `${n} ${many}`;
};

const DOSE_FORMS: Record<string, Forms> = {
  TABLET: ["قرص", "قرصان", "أقراص", "قرصًا"],
  CAPSULE: ["كبسولة", "كبسولتان", "كبسولات", "كبسولة"],
  DROP: ["نقطة", "نقطتان", "نقاط", "نقطة"],
  SACHET: ["كيس", "كيسان", "أكياس", "كيسًا"],
  SPOON: ["معلقة", "معلقتان", "معالق", "معلقة"],
  PUFF: ["بخة", "بختان", "بخات", "بخة"],
  AMPOULE: ["أمبول", "أمبولان", "أمبولات", "أمبولًا"],
  SUPPOSITORY: ["لبوس", "لبوسان", "لبوسات", "لبوسًا"],
  APPLICATION: ["دهان", "دهانان", "دهانات", "دهانًا"],
};

const doseText = (amount: number, unit: string): string => (unit === "ML" ? `${amount} مل` : counted(amount, DOSE_FORMS[unit] ?? [unit, unit, unit, unit]));

const frequencyText = (n: number, unit: string): string => {
  if (unit === "AS_NEEDED") return "عند اللزوم";
  if (unit === "EVERY_HOURS") return n === 1 ? "كل ساعة" : n === 2 ? "كل ساعتين" : n <= 10 ? `كل ${n} ساعات` : `كل ${n} ساعة`;
  return n === 1 ? "مرة يوميًا" : n === 2 ? "مرتين يوميًا" : n <= 10 ? `${n} مرات يوميًا` : `${n} مرة يوميًا`;
};

const DURATION_FORMS: Record<string, Forms> = {
  DAYS: ["يوم واحد", "يومين", "أيام", "يومًا"],
  WEEKS: ["أسبوع واحد", "أسبوعين", "أسابيع", "أسبوعًا"],
  MONTHS: ["شهر واحد", "شهرين", "أشهر", "شهرًا"],
};

const durationText = (n: number, unit: string): string => (unit === "ONGOING" ? "مستمر" : counted(n, DURATION_FORMS[unit] ?? [unit, unit, unit, unit]));

const hasUnits = (line: DoseLine): boolean => line.doseUnit != null && line.frequencyUnit != null && line.durationUnit != null;

/** The dose and frequency alone, for a line read without its duration (the current-medication summary). */
export function dosageWords(line: Pick<DoseLine, "dose" | "frequency" | "doseUnit" | "frequencyUnit">): string {
  if (line.doseUnit == null || line.frequencyUnit == null) return [line.dose, line.frequency].filter((part) => part !== "").join(" · ");
  return `${doseText(Number(line.dose), line.doseUnit)} · ${frequencyText(Number(line.frequency), line.frequencyUnit)}`;
}

/** What prints: «قرص · 3 مرات يوميًا» and «7 أيام»; `noDose` marks a line from before units with a part left empty. */
export function doseWords(line: DoseLine): { dosage: string; duration: string; noDose: boolean } {
  if (!hasUnits(line)) {
    return {
      dosage: [line.dose, line.frequency].filter((part) => part !== "").join(" · "),
      duration: line.duration,
      noDose: line.dose === "" || line.frequency === "" || line.duration === "",
    };
  }
  return { dosage: dosageWords(line), duration: durationText(Number(line.duration), line.durationUnit!), noDose: false };
}

const POSITIVE = /^[0-9]+([.][0-9]+)?$/;
const COUNT = /^[1-9][0-9]{0,2}$/;

/** The parts the doctor still has to fill, in the order they are written: the API refuses exactly these. */
export function incompleteDose(line: DoseLine): ("dose" | "frequency" | "duration")[] {
  const doseOk = (DOSE_UNITS as readonly string[]).includes(line.doseUnit ?? "") && POSITIVE.test(line.dose) && Number(line.dose) > 0;
  const frequencyOk = line.frequencyUnit === "AS_NEEDED" ? line.frequency === "" : (line.frequencyUnit === "PER_DAY" || line.frequencyUnit === "EVERY_HOURS") && COUNT.test(line.frequency);
  const durationOk = line.durationUnit === "ONGOING" ? line.duration === "" : ["DAYS", "WEEKS", "MONTHS"].includes(line.durationUnit ?? "") && COUNT.test(line.duration);
  return [...(doseOk ? [] : (["dose"] as const)), ...(frequencyOk ? [] : (["frequency"] as const)), ...(durationOk ? [] : (["duration"] as const))];
}
