// CHARTS-DESIGN §13.6: the plan built from foods. Five meals of food lines (portions or grams) with totals per meal and per day, computed
// as the API computes them, and free text for fluids and foods to avoid.
import { useMemo, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput, Textarea } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { dayTotals, lineGrams, mealTotals, MEALS, type DietPlan, type Meal, type PlanLine, type Totals } from "./diet-totals.ts";
import type { Food } from "./nutrition-api.ts";

export function totalsText(t: (key: TranslationKey) => string, totals: Totals): string {
  return t("nutrition.totals").replace("{kcal}", String(totals.kcal)).replace("{protein}", String(totals.proteinG)).replace("{carbs}", String(totals.carbsG))
    .replace("{fat}", String(totals.fatG)).replace("{fiber}", String(totals.fiberG));
}

const fold = (text: string) => text.normalize("NFC").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ـ/g, "").toLowerCase();

function FoodSearch({ foods, onPick, testId, disabled }: { foods: Food[]; onPick: (food: Food) => void; testId: string; disabled: boolean }) {
  const { t } = useLocale();
  const [query, setQuery] = useState("");
  const matches = useMemo(() => {
    const q = fold(query.trim());
    return q.length < 2 ? [] : foods.filter((food) => fold(food.nameAr).includes(q) || fold(food.nameEn ?? "").includes(q)).slice(0, 8);
  }, [foods, query]);
  return (
    <div className="grid gap-1">
      <TextInput label={t("nutrition.search")} value={query} disabled={disabled} data-testid={testId} onChange={(event) => setQuery(event.target.value)} />
      {matches.length > 0 && (
        <ul className="grid gap-1" data-testid={`${testId}-matches`}>
          {matches.map((food) => (
            <li key={food.foodRef}>
              <Button size="sm" variant="ghost" data-testid={`${testId}-${food.foodRef}`} onClick={() => { onPick(food); setQuery(""); }}>
                {food.nameAr}{food.homeStyle ? ` · ${t("nutrition.homeStyle")}` : ""}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LineRow({ line, at, disabled, onChange, onRemove }: { line: PlanLine; at: string; disabled: boolean; onChange: (next: PlanLine) => void; onRemove: () => void }) {
  const { t } = useLocale();
  const [quantity, setQuantity] = useState(String(line.quantity));
  return (
    <li className="grid grid-cols-[1fr_6rem_7rem_auto] items-end gap-2" data-testid={`line-${at}`}>
      <div className="text-sm">
        <p className="font-medium text-ink">{line.nameAr}</p>
        <p className="text-xs text-ink-muted">{`${t("nutrition.portionOf").replace("{portion}", line.portionAr).replace("{grams}", String(line.portionG))} · ${Math.round(lineGrams(line))} g`}</p>
      </div>
      <TextInput label={t("nutrition.quantity")} type="number" numeric step="0.5" value={quantity} disabled={disabled} data-testid={`line-${at}-quantity`}
        onChange={(event) => { setQuantity(event.target.value); const next = Number(event.target.value); if (event.target.value.trim() !== "" && Number.isFinite(next)) onChange({ ...line, quantity: next }); }} />
      <Select label="" value={line.unit} disabled={disabled} data-testid={`line-${at}-unit`}
        options={(["PORTION", "GRAM"] as const).map((unit) => ({ value: unit, label: t(`nutrition.unit.${unit}`) }))}
        onChange={(event) => onChange({ ...line, unit: event.target.value as PlanLine["unit"] })} />
      <Button size="sm" variant="ghost" disabled={disabled} data-testid={`line-${at}-remove`} onClick={onRemove}>{t("nutrition.remove")}</Button>
    </li>
  );
}

export function PlanEditor({ plan, foods, disabled, onPlan }: { plan: DietPlan; foods: Food[]; disabled: boolean; onPlan: (next: DietPlan) => void }) {
  const { t } = useLocale();
  const setMeal = (meal: Meal, lines: PlanLine[]) => onPlan({ ...plan, meals: { ...plan.meals, [meal]: lines } });
  const add = (meal: Meal, food: Food) => setMeal(meal, [...plan.meals[meal], { foodRef: food.foodRef, nameAr: food.nameAr, portionAr: food.portionAr, portionG: food.portionG, per100: food.per100, quantity: 1, unit: "PORTION" }]);
  return (
    <div className="grid gap-4" data-testid="plan-editor">
      {MEALS.map((meal) => (
        <section key={meal} className="grid gap-2 rounded-lg border border-border p-3" data-testid={`meal-${meal}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-sm font-semibold text-ink">{t(`nutrition.meal.${meal}`)}</h4>
            <span className="text-xs text-ink-muted" dir="auto" data-testid={`meal-${meal}-totals`}>{totalsText(t, mealTotals(plan.meals[meal]))}</span>
          </div>
          <ul className="grid gap-2">
            {plan.meals[meal].map((line, index) => (
              <LineRow key={`${meal}-${index}-${line.foodRef}`} line={line} at={`${meal}-${index}`} disabled={disabled}
                onChange={(next) => setMeal(meal, plan.meals[meal].map((candidate, i) => (i === index ? next : candidate)))}
                onRemove={() => setMeal(meal, plan.meals[meal].filter((_line, i) => i !== index))} />
            ))}
          </ul>
          <FoodSearch foods={foods} disabled={disabled} testId={`add-${meal}`} onPick={(food) => add(meal, food)} />
        </section>
      ))}
      <p className="rounded-lg bg-surface-sunken p-3 text-sm font-semibold text-ink" dir="auto" data-testid="day-totals">{`${t("nutrition.dayTotals")}: ${totalsText(t, dayTotals(plan))}`}</p>
      <Textarea label={t("nutrition.fluids")} rows={2} maxLength={400} value={plan.fluids} disabled={disabled} data-testid="plan-fluids" onChange={(event) => onPlan({ ...plan, fluids: event.target.value })} />
      <Textarea label={t("nutrition.avoid")} rows={2} maxLength={400} value={plan.avoid} disabled={disabled} data-testid="plan-avoid" onChange={(event) => onPlan({ ...plan, avoid: event.target.value })} />
    </div>
  );
}
