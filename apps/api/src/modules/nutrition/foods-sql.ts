// CHARTS-DESIGN §13.6: the migration's INSERT for the shared foods, rendered from the parsed file. The migration holds this text between
// its markers; test/unit/foods-catalog.spec.ts renders it again from the committed file and fails on any difference.
import type { CatalogFood } from "./food-csv.ts";

export const FOODS_BEGIN = "-- foods:begin (rendered from prisma/data/healthy-foods-eg.csv by prisma/data/render-foods-sql.ts; never edit by hand)";
export const FOODS_END = "-- foods:end";

const text = (value: string | null) => (value === null ? "NULL" : `'${value.replace(/'/g, "''")}'`);

export function renderFoodsSql(source: string, foods: readonly CatalogFood[]): string {
  const rows = foods.map((food) => `  (${[
    text(food.code), text(food.category), text(food.nameAr), text(food.nameEn), text(food.portionAr), food.portionG,
    food.kcal, food.proteinG, food.carbsG, food.fatG, food.fiberG, text(food.notes), food.homeStyle, text(source),
  ].join(", ")})`);
  return [
    FOODS_BEGIN,
    "INSERT INTO foods (code, category, name_ar, name_en, portion_ar, portion_g, kcal, protein_g, carbs_g, fat_g, fiber_g, notes, home_style, source) VALUES",
    `${rows.join(",\n")};`,
    FOODS_END,
  ].join("\n");
}
