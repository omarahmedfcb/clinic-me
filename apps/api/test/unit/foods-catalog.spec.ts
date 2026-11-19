// CHARTS-DESIGN §13.6: the founder's file is read strictly, every row or none, and the migration's foods are exactly the file's.
// Changing either alone fails here; prisma/data/render-foods-sql.ts rewrites the migration from the file.
import { readFileSync } from "node:fs";
import path from "node:path";
import { MalformedFoodRow, parseFoodsCsv } from "../../src/modules/nutrition/food-csv.ts";
import { FOODS_BEGIN, FOODS_END, renderFoodsSql } from "../../src/modules/nutrition/foods-sql.ts";

const API = path.resolve(__dirname, "..", "..");
const csv = readFileSync(path.join(API, "prisma", "data", "healthy-foods-eg.csv"), "utf8");
const migration = readFileSync(path.join(API, "prisma", "migrations", "20261118105000_nutrition_record", "migration.sql"), "utf8").replace(/\r\n/g, "\n");
const header = csv.split(/\r?\n/).slice(0, 2).join("\n");
const withRow = (row: string) => `${header}\n${row}\n`;

describe("the shared foods list", () => {
  const { source, foods } = parseFoodsCsv(csv);

  test("the file holds 184 foods with their codes, categories and household portions, and names its source", () => {
    expect(foods).toHaveLength(184);
    expect(new Set(foods.map((food) => food.code)).size).toBe(184);
    expect(foods[0]).toMatchObject({ code: "GR001", category: "grains", nameAr: "شوفان جاف", portionAr: "نصف كوب", portionG: 40, kcal: 389, homeStyle: false });
    expect(foods.find((food) => food.code === "GR003")).toMatchObject({ homeStyle: true, notes: "home-style estimate" });
    expect(foods.find((food) => food.code === "VG029")).toMatchObject({ homeStyle: true, notes: "home-style estimate; 1 tsp oil" });
    expect(source).toContain("USDA FoodData Central");
  });

  test("the migration's foods are exactly the file's, rendered", () => {
    const start = migration.indexOf(FOODS_BEGIN);
    const end = migration.indexOf(FOODS_END) + FOODS_END.length;
    expect(start).toBeGreaterThan(-1);
    expect(migration.slice(start, end)).toBe(renderFoodsSql(source, foods));
  });

  test.each([
    ["a missing field", "GR999,grains,شوفان,Oats,كوب,40,389,16.9,66.3,6.9,"],
    ["an extra field (a comma inside a note, which would drop its tail)", "GR999,grains,شوفان,Oats,كوب,40,389,16.9,66.3,6.9,10.6,home-style estimate, 1 tsp oil"],
    ["a word where a number belongs", "GR999,grains,شوفان,Oats,كوب,forty,389,16.9,66.3,6.9,10.6,"],
    ["an unknown category", "GR999,cereal,شوفان,Oats,كوب,40,389,16.9,66.3,6.9,10.6,"],
    ["a code that is not two letters and three digits", "G99,grains,شوفان,Oats,كوب,40,389,16.9,66.3,6.9,10.6,"],
    ["a portion that weighs nothing", "GR999,grains,شوفان,Oats,كوب,0,389,16.9,66.3,6.9,10.6,"],
    ["macros over 100 g per 100 g", "GR999,grains,شوفان,Oats,كوب,40,389,50,50,6.9,10.6,"],
    ["a quoted field", "GR999,grains,\"شوفان, جاف\",Oats,كوب,40,389,16.9,66.3,6.9,10.6,"],
  ])("a malformed row refuses the whole file, naming its line: %s", (_name, row) => {
    expect(() => parseFoodsCsv(withRow(row))).toThrow(MalformedFoodRow);
    expect(() => parseFoodsCsv(withRow(row))).toThrow(/line 3/);
  });

  test("a code twice refuses the file", () => {
    expect(() => parseFoodsCsv(`${header}\nGR001,grains,a,b,c,1,1,1,1,1,1,\nGR001,grains,a,b,c,1,1,1,1,1,1,\n`)).toThrow(/line 4: code GR001 appears twice/);
  });
});
