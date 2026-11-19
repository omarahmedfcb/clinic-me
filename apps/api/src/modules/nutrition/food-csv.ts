// CHARTS-DESIGN §13.6: the founder's healthy-foods file, read strictly. Any malformed row refuses the whole file, naming its line, so a
// half-loaded list never reaches a clinic. Pure: the migration's drift guard and the unit tests read the file through it.
export const FOOD_CATEGORIES = ["grains", "legumes", "vegetables", "fruits", "dairy", "protein", "nuts_oils", "beverages", "sweeteners", "dishes"] as const;
export type FoodCategory = (typeof FOOD_CATEGORIES)[number];

export interface CatalogFood {
  code: string; category: FoodCategory; nameAr: string; nameEn: string; portionAr: string; portionG: number;
  kcal: number; proteinG: number; carbsG: number; fatG: number; fiberG: number; notes: string | null; homeStyle: boolean;
}

export class MalformedFoodRow extends Error {
  readonly line: number;
  readonly reason: string;
  constructor(line: number, reason: string) { super(`healthy-foods line ${line}: ${reason}`); this.line = line; this.reason = reason; }
}

const HEADER = "code,category,name_ar,name_en,portion_ar,portion_g,kcal,protein_g,carbs_g,fat_g,fiber_g,notes";
const NUMBER = /^\d+(\.\d+)?$/;

export function parseFoodsCsv(text: string): { source: string; foods: CatalogFood[] } {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== HEADER) throw new MalformedFoodRow(1, "the header is not the expected twelve columns");
  let source = "";
  const foods: CatalogFood[] = [];
  const seen = new Set<string>();
  lines.slice(1).forEach((raw, index) => {
    const line = index + 2;
    if (raw.trim() === "") return;
    if (raw.startsWith("#")) { source = source === "" ? raw.slice(1).trim() : source; return; }
    if (raw.includes("\"")) throw new MalformedFoodRow(line, "a quoted field (the file has none; refused rather than guessed)");
    const cells = raw.split(",");
    if (cells.length !== 12) throw new MalformedFoodRow(line, `${cells.length} fields, expected 12`);
    const [code, category, nameAr, nameEn, portionAr, ...rest] = cells.map((cell) => cell.trim()) as [string, string, string, string, string, ...string[]];
    const numbers = rest.slice(0, 6);
    const notes = rest[6] ?? "";
    if (!/^[A-Z]{2}\d{3}$/.test(code)) throw new MalformedFoodRow(line, `code "${code}" is not two letters and three digits`);
    if (seen.has(code)) throw new MalformedFoodRow(line, `code ${code} appears twice`);
    if (!(FOOD_CATEGORIES as readonly string[]).includes(category)) throw new MalformedFoodRow(line, `unknown category "${category}"`);
    if (nameAr === "" || nameEn === "" || portionAr === "") throw new MalformedFoodRow(line, "a name or the portion is empty");
    const bad = numbers.findIndex((value) => !NUMBER.test(value));
    if (bad !== -1) throw new MalformedFoodRow(line, `"${numbers[bad]}" is not a number (${HEADER.split(",")[5 + bad]})`);
    const [portionG, kcal, proteinG, carbsG, fatG, fiberG] = numbers.map(Number) as [number, number, number, number, number, number];
    if (portionG <= 0) throw new MalformedFoodRow(line, "the portion weighs nothing");
    if (kcal > 900) throw new MalformedFoodRow(line, `${kcal} kcal per 100 g is more than pure fat`);
    if (proteinG + carbsG + fatG > 101) throw new MalformedFoodRow(line, "protein, carbs and fat exceed 100 g per 100 g");
    seen.add(code);
    foods.push({ code, category: category as FoodCategory, nameAr, nameEn, portionAr, portionG, kcal, proteinG, carbsG, fatG, fiberG, notes: notes === "" ? null : notes, homeStyle: notes.includes("home-style estimate") });
  });
  if (source === "") throw new MalformedFoodRow(1, "no source line (a row starting with #)");
  return { source, foods };
}
