// CHARTS-DESIGN §13 (R3): the web's totals and BMI are the API's to the digit; doubling a line doubles its share on screen; «خاص بي» reaches
// the API; the sheet prints meals with portions and the day's totals, and nothing for an empty plan; «الدايت» shows only for NUTRITION.
import { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { DietReport } from "./DietSheet.tsx";
import { bmi, bmiCategory, dayTotals, EMPTY_PLAN, mealTotals, type DietPlan, type PlanLine } from "./diet-totals.ts";
import type { Food, NutritionRow } from "./nutrition-api.ts";
import { PlanEditor } from "./PlanEditor.tsx";
import { TemplateBar } from "./TemplateBar.tsx";

let me: { role: string; membershipId: string; permissions: Record<string, string> } = { role: "DOCTOR", membershipId: "m1", permissions: { "visits.readContent": "full" } };
vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../auth/session.tsx");
  const session = () => ({ me, authFetch: async () => new Response("{}") });
  return { ...actual, useSession: session, useOptionalSession: session };
});
const { DietButton } = await import("./DietButton.tsx");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const oats: PlanLine = { foodRef: "F:GR001", nameAr: "شوفان جاف", portionAr: "نصف كوب", portionG: 40, per100: { kcal: 389, proteinG: 16.9, carbsG: 66.3, fatG: 6.9, fiberG: 10.6 }, quantity: 1, unit: "PORTION" };
const milk: PlanLine = { foodRef: "F:DA001", nameAr: "لبن خالي الدسم", portionAr: "كوب", portionG: 240, per100: { kcal: 34, proteinG: 3.4, carbsG: 5, fatG: 0.1, fiberG: 0 }, quantity: 1, unit: "PORTION" };
const chicken: PlanLine = { foodRef: "F:PR001", nameAr: "صدر دجاج", portionAr: "قطعة", portionG: 120, per100: { kcal: 165, proteinG: 31, carbsG: 0, fatG: 3.6, fiberG: 0 }, quantity: 150, unit: "GRAM" };
const plan = (breakfast: PlanLine[], lunch: PlanLine[] = []): DietPlan => ({ ...EMPTY_PLAN, meals: { ...EMPTY_PLAN.meals, BREAKFAST: breakfast, LUNCH: lunch }, fluids: "8 أكواب ماء", avoid: "السكريات" });
const food = (line: PlanLine): Food => ({ foodRef: line.foodRef, source: "SHARED", category: "grains", nameAr: line.nameAr, nameEn: "Oats dry", portionAr: line.portionAr, portionG: line.portionG, per100: line.per100, notes: null, homeStyle: false });

afterEach(() => { cleanup(); me = { role: "DOCTOR", membershipId: "m1", permissions: { "visits.readContent": "full" } }; });

describe("the totals and BMI, as the API computes them", () => {
  test("the same numbers as the API's unit test, to the digit", () => {
    expect(mealTotals([oats, milk])).toEqual({ kcal: 237, proteinG: 14.9, carbsG: 38.5, fatG: 3, fiberG: 4.2 });
    expect(dayTotals(plan([oats, milk], [chicken]))).toEqual({ kcal: 485, proteinG: 61.4, carbsG: 38.5, fatG: 8.4, fiberG: 4.2 });
    expect(mealTotals([{ ...oats, quantity: 2 }])).toEqual({ kcal: 311, proteinG: 13.5, carbsG: 53, fatG: 5.5, fiberG: 8.5 });
    expect(bmi(96, 175)).toBe(31.3);
    expect([18.4, 18.5, 24.9, 25, 29.9, 30, 34.9, 35, 39.9, 40].map((value) => bmiCategory(value, 30)))
      .toEqual(["UNDERWEIGHT", "NORMAL", "NORMAL", "OVERWEIGHT", "OVERWEIGHT", "OBESE_I", "OBESE_I", "OBESE_II", "OBESE_II", "OBESE_III"]);
    expect(bmiCategory(31.3, 17)).toBeNull();
  });
});

describe("the plan editor", () => {
  function Harness({ initial }: { initial: DietPlan }) {
    const [current, setCurrent] = useState<DietPlan>(initial);
    return <PlanEditor plan={current} foods={[food(oats), food(milk)]} disabled={false} onPlan={setCurrent} />;
  }

  test("doubling a line's quantity doubles its share of the meal and the day, on screen", async () => {
    render(<LocaleProvider><Harness initial={plan([oats])} /></LocaleProvider>);
    expect(screen.getByTestId("meal-BREAKFAST-totals").textContent).toContain("156 سعر");
    fireEvent.change(screen.getByTestId("line-BREAKFAST-0-quantity"), { target: { value: "2" } });
    await waitFor(() => expect(screen.getByTestId("meal-BREAKFAST-totals").textContent).toContain("311 سعر"));
    expect(screen.getByTestId("day-totals").textContent).toContain("311 سعر");
  });

  test("a food is found by its Arabic name and added as one portion", async () => {
    render(<LocaleProvider><Harness initial={EMPTY_PLAN} /></LocaleProvider>);
    fireEvent.change(screen.getByTestId("add-LUNCH"), { target: { value: "شوفان" } });
    fireEvent.click(await screen.findByTestId("add-LUNCH-F:GR001"));
    expect(screen.getByTestId("line-LUNCH-0").textContent).toContain("شوفان جاف");
    expect(screen.getByTestId("meal-LUNCH-totals").textContent).toContain("156 سعر");
  });
});

describe("templates", () => {
  test("«خاص بي» is sent as private with the plan as references and quantities only", async () => {
    const posts: Array<Record<string, unknown>> = [];
    const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") { posts.push(JSON.parse(String(init.body)) as Record<string, unknown>); return json({ id: "t1", name: "رجيم", authorName: "د. هالة", mine: true, private: true, mayEdit: true, plan: plan([oats]), updatedAt: "" }, 201); }
      return json(path.endsWith("/templates") ? [] : {});
    });
    render(<LocaleProvider><TemplateBar authFetch={authFetch} plan={plan([oats])} previous={null} disabled={false} onStart={() => undefined} /></LocaleProvider>);
    fireEvent.change(screen.getByTestId("template-name"), { target: { value: "رجيم" } });
    fireEvent.click(screen.getByTestId("template-private"));
    fireEvent.click(screen.getByTestId("template-save"));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ name: "رجيم", private: true });
    expect((posts[0]!["plan"] as { meals: { BREAKFAST: unknown[] } }).meals.BREAKFAST).toEqual([{ foodRef: "F:GR001", quantity: 1, unit: "PORTION" }]);
  });
});

describe("another doctor's template", () => {
  test("starting from it prefills «نسخة من {name}», editable, and saving makes a new template; the original is never patched", async () => {
    const calls: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
    const theirs = { id: "t9", name: "رجيم 1500", authorName: "د. هالة", mine: false, private: false, mayEdit: false, plan: plan([oats]), updatedAt: "" };
    const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method !== undefined) { calls.push({ path, method: init.method, body: JSON.parse(String(init.body)) as Record<string, unknown> }); return json({ ...theirs, id: "t10", name: "نسخة من رجيم 1500 معدلة", mine: true, mayEdit: true }, 201); }
      return json([theirs]);
    });
    render(<LocaleProvider><TemplateBar authFetch={authFetch} plan={plan([oats])} previous={null} disabled={false} onStart={() => undefined} /></LocaleProvider>);
    await waitFor(() => expect(screen.getByTestId("plan-start-from").textContent).toContain("رجيم 1500"));
    fireEvent.change(screen.getByTestId("plan-start-from"), { target: { value: "t9" } });
    fireEvent.click(screen.getByTestId("plan-start"));
    expect((screen.getByTestId("template-name") as HTMLInputElement).value).toBe("نسخة من رجيم 1500");
    expect(screen.queryByTestId("template-update")).toBeNull();
    expect(screen.getByTestId("template-save").textContent).toBe("حفظ نسخة باسمي");
    fireEvent.change(screen.getByTestId("template-name"), { target: { value: "نسخة من رجيم 1500 معدلة" } });
    fireEvent.click(screen.getByTestId("template-save"));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ path: "/api/nutrition/templates", method: "POST", body: { name: "نسخة من رجيم 1500 معدلة" } });
  });
});

describe("the diet sheet", () => {
  const row = (current: DietPlan): NutritionRow => ({
    visitId: "v1", appointmentId: "a1", date: "2026-11-18", draft: false, weightKg: 89, heightCm: 175, bmi: 29.1, bmiCategory: "OVERWEIGHT",
    current: { waistCm: 98, bodyFatPct: null, targetWeightKg: 80, plan: current, reason: null, recordedBy: "د. هالة", recordedAt: "" }, trail: [],
  });

  test("it prints each meal's foods with portions, the meal's and the day's totals, and the BMI category", () => {
    render(<DietReport row={row(plan([oats, milk], [chicken]))} patientName="منى" clinic={null} logo={null} />);
    expect(screen.getByTestId("diet-BREAKFAST").textContent).toContain("1 × نصف كوب (40 جم)");
    expect(screen.getByTestId("diet-BREAKFAST-totals").textContent).toBe("237 سعر · بروتين 14.9 · كربوهيدرات 38.5 · دهون 3 · ألياف 4.2 جم");
    expect(screen.getByTestId("diet-LUNCH").textContent).toContain("150 جم");
    expect(screen.getByTestId("diet-day").textContent).toContain("485 سعر");
    expect(screen.getByTestId("diet-bmi").textContent).toContain("29.1 · زيادة الوزن");
    expect(screen.queryByTestId("diet-DINNER")).toBeNull();
    expect(screen.getByTestId("diet-sheet").getAttribute("data-empty")).toBeNull();
  });

  test("an empty plan is an empty sheet, so it never prints", () => {
    render(<DietReport row={row({ ...EMPTY_PLAN })} patientName="منى" clinic={null} logo={null} />);
    expect(screen.getByTestId("diet-sheet").getAttribute("data-empty")).toBe("true");
    expect(screen.queryByTestId("diet-day")).toBeNull();
  });
});

describe("«الدايت» beside the prescription", () => {
  const doctors = (specialties: string[]) => vi.fn(async (path: string) => (path === "/api/doctors"
    ? json([{ id: "d1", membershipId: "m1", specialties }]) : json({ patientId: "p1", fullNameAr: "منى" })));

  test("a doctor assigned NUTRITION sees it", async () => {
    render(<LocaleProvider><DietButton authFetch={doctors(["NUTRITION"])} appointmentId="a1" /></LocaleProvider>);
    expect((await screen.findByTestId("diet-open")).textContent).toBe("الدايت");
  });

  test("a doctor of another specialty does not", async () => {
    const authFetch = doctors(["OPHTHALMOLOGY"]);
    render(<LocaleProvider><DietButton authFetch={authFetch} appointmentId="a1" /></LocaleProvider>);
    await waitFor(() => expect(authFetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByTestId("diet-open")).toBeNull();
  });
});
