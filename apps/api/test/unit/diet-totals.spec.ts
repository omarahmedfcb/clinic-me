// CHARTS-DESIGN §13.6 and §13.1: a diet plan's totals, per meal and per day, and BMI with its WHO category at every boundary.
import { bmi, bmiCategory } from "../../src/modules/nutrition/bmi.ts";
import { dayTotals, lineGrams, mealTotals, type DietPlan, type PlanLine } from "../../src/modules/nutrition/diet-totals.ts";

const oats: PlanLine = { foodRef: "GR001", nameAr: "شوفان جاف", portionAr: "نصف كوب", portionG: 40, per100: { kcal: 389, proteinG: 16.9, carbsG: 66.3, fatG: 6.9, fiberG: 10.6 }, quantity: 1, unit: "PORTION" };
const milk: PlanLine = { foodRef: "DA001", nameAr: "لبن خالي الدسم", portionAr: "كوب", portionG: 240, per100: { kcal: 34, proteinG: 3.4, carbsG: 5, fatG: 0.1, fiberG: 0 }, quantity: 1, unit: "PORTION" };
const chicken: PlanLine = { foodRef: "PR001", nameAr: "صدر دجاج", portionAr: "قطعة", portionG: 120, per100: { kcal: 165, proteinG: 31, carbsG: 0, fatG: 3.6, fiberG: 0 }, quantity: 150, unit: "GRAM" };
const plan = (breakfast: PlanLine[], lunch: PlanLine[]): DietPlan => ({ meals: { BREAKFAST: breakfast, SNACK_AM: [], LUNCH: lunch, SNACK_PM: [], DINNER: [] }, fluids: "", avoid: "" });

describe("a diet plan's totals", () => {
  test("a portion is its household grams; grams typed are grams", () => {
    expect(lineGrams(oats)).toBe(40);
    expect(lineGrams({ ...oats, quantity: 1.5 })).toBe(60);
    expect(lineGrams(chicken)).toBe(150);
  });

  test("a meal adds its lines: oats 40 g and skim milk 240 g", () => {
    // oats 0.4 × (389, 16.9, 66.3, 6.9, 10.6) + milk 2.4 × (34, 3.4, 5, 0.1, 0)
    expect(mealTotals([oats, milk])).toEqual({ kcal: 237, proteinG: 14.9, carbsG: 38.5, fatG: 3, fiberG: 4.2 });
  });

  test("the day adds every meal, rounded once: 150 g of chicken at lunch", () => {
    expect(mealTotals([chicken])).toEqual({ kcal: 248, proteinG: 46.5, carbsG: 0, fatG: 5.4, fiberG: 0 });
    // 155.6 + 81.6 + 247.5 = 484.7 kcal, rounded once to 485
    expect(dayTotals(plan([oats, milk], [chicken]))).toEqual({ kcal: 485, proteinG: 61.4, carbsG: 38.5, fatG: 8.4, fiberG: 4.2 });
  });

  test("doubling a line's quantity doubles its share of the totals", () => {
    expect(mealTotals([{ ...oats, quantity: 2 }])).toEqual({ kcal: 311, proteinG: 13.5, carbsG: 53, fatG: 5.5, fiberG: 8.5 });
    expect(dayTotals(plan([{ ...oats, quantity: 2 }, milk], [chicken])).kcal).toBe(640);
  });

  test("an empty plan totals zero", () => {
    expect(dayTotals(plan([], []))).toEqual({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 });
  });
});

describe("BMI and its category", () => {
  test("weight over height in metres squared, one decimal; no height, no BMI", () => {
    expect(bmi(96, 175)).toBe(31.3);
    expect(bmi(89, 175)).toBe(29.1);
    expect(bmi(80, null)).toBeNull();
    expect(bmi(null, 175)).toBeNull();
  });

  test.each([
    [18.4, "UNDERWEIGHT"], [18.5, "NORMAL"], [24.9, "NORMAL"], [25.0, "OVERWEIGHT"], [29.9, "OVERWEIGHT"], [30.0, "OBESE_I"],
    [34.9, "OBESE_I"], [35.0, "OBESE_II"], [39.9, "OBESE_II"], [40.0, "OBESE_III"],
  ])("an adult at %s is %s", (value, category) => {
    expect(bmiCategory(value, 30)).toBe(category);
  });

  test("under 18 there is no category, only the number", () => {
    expect(bmiCategory(31.3, 17)).toBeNull();
    expect(bmiCategory(31.3, null)).toBeNull();
    expect(bmiCategory(31.3, 18)).toBe("OBESE_I");
  });
});
