// CHARTS-DESIGN §13.6: the foods a clinic can plan with (the shared list and its own additions), and the snapshot each plan line keeps,
// read from the list at save time so a later correction never changes a plan already given.
import type { TransactionClient } from "../../prisma/with-tenant.ts";
import type { DietPlan, PlanLine } from "./diet-totals.ts";
import type { PlanInput } from "./plan-input.ts";

export interface FoodView {
  foodRef: string; source: "SHARED" | "CLINIC"; category: string; nameAr: string; nameEn: string | null; portionAr: string; portionG: number;
  per100: PlanLine["per100"]; notes: string | null; homeStyle: boolean;
}

type FoodRow = { category: string; nameAr: string; nameEn: string | null; portionAr: string; portionG: unknown; kcal: unknown; proteinG: unknown; carbsG: unknown; fatG: unknown; fiberG: unknown; notes: string | null };
const view = (foodRef: string, source: FoodView["source"], row: FoodRow, homeStyle: boolean): FoodView => ({
  foodRef, source, category: row.category, nameAr: row.nameAr, nameEn: row.nameEn, portionAr: row.portionAr, portionG: Number(row.portionG),
  per100: { kcal: Number(row.kcal), proteinG: Number(row.proteinG), carbsG: Number(row.carbsG), fatG: Number(row.fatG), fiberG: Number(row.fiberG) },
  notes: row.notes, homeStyle,
});

export async function listFoods(tx: TransactionClient): Promise<FoodView[]> {
  const shared = await tx.food.findMany({ orderBy: { code: "asc" } });
  const own = await tx.clinicFood.findMany({ orderBy: { createdAt: "asc" } });
  return [...shared.map((food) => view(`F:${food.code}`, "SHARED", food, food.homeStyle)), ...own.map((food) => view(`C:${food.id}`, "CLINIC", food, false))];
}

export async function resolvePlan(tx: TransactionClient, input: PlanInput): Promise<{ plan: DietPlan } | { missing: string[] }> {
  const foods = new Map((await listFoods(tx)).map((food) => [food.foodRef, food]));
  const missing: string[] = [];
  const meals = Object.fromEntries(Object.entries(input.meals).map(([meal, lines]) => [meal, lines.flatMap((line, index): PlanLine[] => {
    const food = foods.get(line.foodRef);
    if (food === undefined) { missing.push(`meals.${meal}.${index}.foodRef`); return []; }
    return [{ foodRef: line.foodRef, nameAr: food.nameAr, portionAr: food.portionAr, portionG: food.portionG, per100: food.per100, quantity: line.quantity, unit: line.unit }];
  })])) as DietPlan["meals"];
  return missing.length > 0 ? { missing } : { plan: { meals, fluids: input.fluids.trim(), avoid: input.avoid.trim() } };
}
