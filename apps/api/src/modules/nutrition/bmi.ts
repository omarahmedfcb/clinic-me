// CHARTS-DESIGN §13.1: BMI from the visit's own weight and height, one decimal, never typed; WHO adult categories (TRS 854, TRS 894),
// and none under 18, where BMI-for-age applies. Pure; web/src/features/nutrition/bmi.ts repeats it exactly.
export type BmiCategory = "UNDERWEIGHT" | "NORMAL" | "OVERWEIGHT" | "OBESE_I" | "OBESE_II" | "OBESE_III";

export function bmi(weightKg: number | null, heightCm: number | null): number | null {
  if (weightKg === null || heightCm === null || weightKg <= 0 || heightCm <= 0) return null;
  const metres = heightCm / 100;
  return Math.round((weightKg / (metres * metres)) * 10) / 10;
}

export function bmiCategory(value: number | null, ageYears: number | null): BmiCategory | null {
  if (value === null || ageYears === null || ageYears < 18) return null;
  if (value < 18.5) return "UNDERWEIGHT";
  if (value < 25) return "NORMAL";
  if (value < 30) return "OVERWEIGHT";
  if (value < 35) return "OBESE_I";
  if (value < 40) return "OBESE_II";
  return "OBESE_III";
}
