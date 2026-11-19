// CHARTS-DESIGN §13.6, as the API's modules/nutrition/diet-totals.ts and bmi.ts: grams = portions × portion_g (or the grams typed); value
// = grams / 100 × per-100 g; kcal whole, the rest one decimal, rounded once at the total. Nutrition.spec.tsx pins the same numbers.
export const MEALS = ["BREAKFAST", "SNACK_AM", "LUNCH", "SNACK_PM", "DINNER"] as const;
export type Meal = (typeof MEALS)[number];

export interface Per100 { kcal: number; proteinG: number; carbsG: number; fatG: number; fiberG: number }
export interface PlanLine { foodRef: string; nameAr: string; portionAr: string; portionG: number; per100: Per100; quantity: number; unit: "PORTION" | "GRAM" }
export interface DietPlan { meals: Record<Meal, PlanLine[]>; fluids: string; avoid: string }
export type Totals = Per100;
export type BmiCategory = "UNDERWEIGHT" | "NORMAL" | "OVERWEIGHT" | "OBESE_I" | "OBESE_II" | "OBESE_III";

export const EMPTY_PLAN: DietPlan = { meals: { BREAKFAST: [], SNACK_AM: [], LUNCH: [], SNACK_PM: [], DINNER: [] }, fluids: "", avoid: "" };
const ZERO: Totals = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 };

export const lineGrams = (line: PlanLine): number => (line.unit === "PORTION" ? line.quantity * line.portionG : line.quantity);

function raw(lines: readonly PlanLine[]): Totals {
  return lines.reduce((sum, line) => {
    const factor = lineGrams(line) / 100;
    return { kcal: sum.kcal + factor * line.per100.kcal, proteinG: sum.proteinG + factor * line.per100.proteinG, carbsG: sum.carbsG + factor * line.per100.carbsG,
      fatG: sum.fatG + factor * line.per100.fatG, fiberG: sum.fiberG + factor * line.per100.fiberG };
  }, ZERO);
}

const tenth = (value: number) => Math.round(value * 10) / 10;
const rounded = (totals: Totals): Totals => ({ kcal: Math.round(totals.kcal), proteinG: tenth(totals.proteinG), carbsG: tenth(totals.carbsG), fatG: tenth(totals.fatG), fiberG: tenth(totals.fiberG) });

export const mealTotals = (lines: readonly PlanLine[]): Totals => rounded(raw(lines));
export const dayTotals = (plan: DietPlan): Totals => rounded(raw(MEALS.flatMap((meal) => plan.meals[meal])));
export const planIsEmpty = (plan: DietPlan): boolean => MEALS.every((meal) => plan.meals[meal].length === 0) && plan.fluids.trim() === "" && plan.avoid.trim() === "";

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
