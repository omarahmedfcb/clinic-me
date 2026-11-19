// CHARTS-DESIGN §13.6: a plan as the browser sends it, food references and quantities only, checked here before any food is read. The
// server fills each line's snapshot from the food list (food-lines.ts), so the browser never supplies a nutrient value.
import { MEALS, type Meal } from "./diet-totals.ts";

export interface PlanInputLine { foodRef: string; quantity: number; unit: "PORTION" | "GRAM" }
export interface PlanInput { meals: Record<Meal, PlanInputLine[]>; fluids: string; avoid: string }

export const TEXT_MAX = 400;
export const LINES_MAX = 8;
const FOOD_REF = /^(F:[A-Z]{2}\d{3}|C:[0-9a-f-]{36})$/;

export function planProblems(value: unknown): { plan: PlanInput | null; fields: string[] } {
  if (typeof value !== "object" || value === null) return { plan: null, fields: ["plan"] };
  const raw = value as Record<string, unknown>;
  const fields: string[] = [];
  const meals = {} as Record<Meal, PlanInputLine[]>;
  const rawMeals = (typeof raw["meals"] === "object" && raw["meals"] !== null ? raw["meals"] : {}) as Record<string, unknown>;
  for (const key of Object.keys(rawMeals)) if (!(MEALS as readonly string[]).includes(key)) fields.push(`meals.${key}`);
  for (const meal of MEALS) {
    const lines = rawMeals[meal] ?? [];
    if (!Array.isArray(lines) || lines.length > LINES_MAX) { fields.push(`meals.${meal}`); meals[meal] = []; continue; }
    meals[meal] = lines.flatMap((line: unknown, index): PlanInputLine[] => {
      const item = (typeof line === "object" && line !== null ? line : {}) as Record<string, unknown>;
      const unit = item["unit"];
      const quantity = item["quantity"];
      const at = `meals.${meal}.${index}`;
      if (typeof item["foodRef"] !== "string" || !FOOD_REF.test(item["foodRef"])) fields.push(`${at}.foodRef`);
      if (unit !== "PORTION" && unit !== "GRAM") fields.push(`${at}.unit`);
      const max = unit === "GRAM" ? 2000 : 20;
      if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0 || quantity > max) fields.push(`${at}.quantity`);
      return [{ foodRef: String(item["foodRef"]), quantity: Number(quantity), unit: unit === "GRAM" ? "GRAM" : "PORTION" }];
    });
  }
  const text = (key: "fluids" | "avoid") => {
    const found = raw[key] ?? "";
    if (typeof found !== "string" || found.length > TEXT_MAX) { fields.push(key); return ""; }
    return found;
  };
  const plan = { meals, fluids: text("fluids"), avoid: text("avoid") };
  return { plan: fields.length === 0 ? plan : null, fields };
}
