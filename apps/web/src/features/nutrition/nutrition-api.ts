// CHARTS-DESIGN §13 (R3): the nutrition record, the foods and the diet templates, mirroring the API's shapes. Plans are sent as food
// references and quantities only; the server fills each line's snapshot from the food list.
import type { BmiCategory, DietPlan, Meal, Per100 } from "./diet-totals.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface NutritionState { waistCm: number | null; bodyFatPct: number | null; targetWeightKg: number | null; plan: DietPlan; reason: string | null; recordedBy: string; recordedAt: string }
export interface NutritionRow {
  visitId: string; appointmentId: string; date: string; draft: boolean; weightKg: number | null; heightCm: number | null;
  bmi: number | null; bmiCategory: BmiCategory | null; current: NutritionState; trail: NutritionState[];
}
export interface NutritionRecord {
  patientId: string; ageYears: number | null; rows: NutritionRow[];
  currentVisit: { visitId: string; appointmentId: string; date: string; weightKg: number | null; heightCm: number | null } | null;
}
export interface Food {
  foodRef: string; source: "SHARED" | "CLINIC"; category: string; nameAr: string; nameEn: string | null; portionAr: string; portionG: number;
  per100: Per100; notes: string | null; homeStyle: boolean;
}
export interface DietTemplate { id: string; name: string; authorName: string; mine: boolean; private: boolean; mayEdit: boolean; plan: DietPlan; updatedAt: string }
export interface MeasureInput { waistCm: number | null; bodyFatPct: number | null; targetWeightKg: number | null }
export type Refused = { ok: false; code: string; params: Record<string, unknown> };

const refusal = async (response: Response): Promise<Refused> => {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: false, code: typeof body["code"] === "string" ? body["code"] : "INTERNAL", params: (body["params"] as Record<string, unknown>) ?? {} };
};
const JSON_HEADERS = { "content-type": "application/json" };

/** The plan as the API takes it: references and quantities, never a nutrient value. */
export const planInput = (plan: DietPlan) => ({
  meals: Object.fromEntries(Object.entries(plan.meals).map(([meal, lines]) => [meal, lines.map((line) => ({ foodRef: line.foodRef, quantity: line.quantity, unit: line.unit }))])) as Record<Meal, unknown[]>,
  fluids: plan.fluids, avoid: plan.avoid,
});

export async function loadNutrition(authFetch: AuthFetch, patientId: string, appointmentId?: string): Promise<NutritionRecord | null> {
  const response = appointmentId === undefined
    ? await authFetch(`/api/patients/${encodeURIComponent(patientId)}/nutrition`)
    : await authFetch(`/api/patients/${encodeURIComponent(patientId)}/nutrition?appointmentId=${encodeURIComponent(appointmentId)}`);
  return response.ok ? ((await response.json()) as NutritionRecord) : null;
}

export async function saveNutrition(authFetch: AuthFetch, patientId: string, input: MeasureInput & { appointmentId?: string; visitId?: string; plan: DietPlan; reason?: string | null })
  : Promise<{ ok: true; record: NutritionRecord } | Refused> {
  const response = await authFetch(`/api/patients/${encodeURIComponent(patientId)}/nutrition`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ ...input, plan: planInput(input.plan) }) });
  return response.ok ? { ok: true, record: (await response.json()) as NutritionRecord } : refusal(response);
}

export async function loadFoods(authFetch: AuthFetch): Promise<Food[]> {
  const response = await authFetch("/api/nutrition/foods");
  return response.ok ? ((await response.json()) as Food[]) : [];
}

export async function addFood(authFetch: AuthFetch, input: Omit<Food, "foodRef" | "source" | "per100" | "homeStyle"> & Per100): Promise<{ ok: true; foods: Food[] } | Refused> {
  const response = await authFetch("/api/nutrition/foods", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(input) });
  return response.ok ? { ok: true, foods: (await response.json()) as Food[] } : refusal(response);
}

export async function loadTemplates(authFetch: AuthFetch): Promise<DietTemplate[]> {
  const response = await authFetch("/api/nutrition/templates");
  return response.ok ? ((await response.json()) as DietTemplate[]) : [];
}

export async function saveTemplate(authFetch: AuthFetch, input: { id?: string; name: string; private: boolean; plan: DietPlan }): Promise<{ ok: true; template: DietTemplate } | Refused> {
  const body = { name: input.name, private: input.private, plan: planInput(input.plan) };
  const response = input.id === undefined
    ? await authFetch("/api/nutrition/templates", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) })
    : await authFetch(`/api/nutrition/templates/${input.id}`, { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(body) });
  return response.ok ? { ok: true, template: (await response.json()) as DietTemplate } : refusal(response);
}

export async function archiveTemplate(authFetch: AuthFetch, id: string): Promise<{ ok: true } | Refused> {
  const response = await authFetch(`/api/nutrition/templates/${id}/archive`, { method: "POST" });
  return response.ok ? { ok: true } : refusal(response);
}
