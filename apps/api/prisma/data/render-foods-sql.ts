// From apps/api: `node prisma/data/render-foods-sql.ts` rewrites the nutrition migration's foods block from the committed file; a
// malformed row is refused first, so a bad file never reaches the migration. Writes bytes directly, never through a shell.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseFoodsCsv } from "../../src/modules/nutrition/food-csv.ts";
import { FOODS_BEGIN, FOODS_END, renderFoodsSql } from "../../src/modules/nutrition/foods-sql.ts";

const here = path.resolve("prisma", "data");
const migration = path.join(here, "..", "migrations", "20261118105000_nutrition_record", "migration.sql");
const { source, foods } = parseFoodsCsv(readFileSync(path.join(here, "healthy-foods-eg.csv"), "utf8"));
const current = readFileSync(migration, "utf8").replace(/\r\n/g, "\n");
const start = current.indexOf(FOODS_BEGIN);
const end = current.indexOf(FOODS_END);
if (start === -1 || end === -1) throw new Error("the migration has no foods markers");
writeFileSync(migration, current.slice(0, start) + renderFoodsSql(source, foods) + current.slice(end + FOODS_END.length));
console.log(`foods: ${foods.length} rows rendered into ${path.basename(path.dirname(migration))}`);
