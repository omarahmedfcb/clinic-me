// CHARTS-DESIGN §13.6: the foods a nutrition doctor plans with, and the clinic's own additions to the shared list, seen only in that
// clinic. A clinic adds; it never edits or removes a shared food, nor one already added (append-only, so plans that used it keep meaning).
import { uuidv7 } from "uuidv7";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { recordAccess } from "../records/record-access.ts";
import { FOOD_CATEGORIES } from "./food-csv.ts";
import { listFoods, type FoodView } from "./food-lines.ts";

export type FoodsResult<T> = { ok: true; value: T } | { ok: false; refusal: { code: "FIELD_OUT_OF_RANGE" | "RECORD_NOT_YOUR_SPECIALTY"; params: RefusalParams } };
export interface ClinicFoodInput {
  category: string; nameAr: string; nameEn?: string | null; portionAr: string; portionG: number;
  kcal: number; proteinG: number; carbsG: number; fatG: number; fiberG: number; notes?: string | null;
}

export async function foodsFor(caller: CallerContext): Promise<FoodsResult<FoodView[]>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const access = await recordAccess(tx, caller, "nutrition");
    if (access !== null) return { ok: false as const, refusal: access };
    return { ok: true as const, value: await listFoods(tx) };
  });
}

export function foodProblems(input: ClinicFoodInput): string[] {
  const fields: string[] = [];
  if (!(FOOD_CATEGORIES as readonly string[]).includes(input.category)) fields.push("category");
  if (input.nameAr.trim() === "") fields.push("nameAr");
  if (input.portionAr.trim() === "") fields.push("portionAr");
  if (!(input.portionG > 0 && input.portionG <= 2000)) fields.push("portionG");
  if (!(input.kcal >= 0 && input.kcal <= 900)) fields.push("kcal");
  for (const key of ["proteinG", "carbsG", "fatG", "fiberG"] as const) if (!(input[key] >= 0 && input[key] <= 100)) fields.push(key);
  if (input.proteinG + input.carbsG + input.fatG > 101 && !fields.some((field) => ["proteinG", "carbsG", "fatG"].includes(field))) fields.push("fatG");
  return fields;
}

export async function addClinicFood(caller: CallerContext, input: ClinicFoodInput): Promise<FoodsResult<FoodView[]>> {
  const fields = foodProblems(input);
  if (fields.length > 0) return { ok: false, refusal: { code: "FIELD_OUT_OF_RANGE", params: { fields } } };
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const access = await recordAccess(tx, caller, "nutrition");
    if (access !== null) return { ok: false as const, refusal: access };
    await tx.clinicFood.create({
      data: injected({
        id: uuidv7(), category: input.category, nameAr: input.nameAr.trim(), nameEn: input.nameEn?.trim() || null, portionAr: input.portionAr.trim(), portionG: input.portionG,
        kcal: input.kcal, proteinG: input.proteinG, carbsG: input.carbsG, fatG: input.fatG, fiberG: input.fiberG, notes: input.notes?.trim() || null, createdByUserId: caller.actor.userId,
      }),
    });
    return { ok: true as const, value: await listFoods(tx) };
  });
}
