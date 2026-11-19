// CHARTS-DESIGN §13.6: a diet plan's arithmetic. grams = portions × portion_g (or the grams typed); value = grams / 100 × per-100 g;
// kcal whole, the rest one decimal, rounded once at the total. Pure; web/src/features/nutrition/diet-totals.ts repeats it exactly.
export const MEALS = ["BREAKFAST", "SNACK_AM", "LUNCH", "SNACK_PM", "DINNER"] as const;
export type Meal = (typeof MEALS)[number];

export interface Per100 { kcal: number; proteinG: number; carbsG: number; fatG: number; fiberG: number }
export interface PlanLine { foodRef: string; nameAr: string; portionAr: string; portionG: number; per100: Per100; quantity: number; unit: "PORTION" | "GRAM" }
export interface DietPlan { meals: Record<Meal, PlanLine[]>; fluids: string; avoid: string }
export type Totals = Per100;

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
