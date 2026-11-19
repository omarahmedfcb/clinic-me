// CHARTS-DESIGN §13 (R3): the nutrition record's button and drawer. Opened from a visit it carries that visit: today's measurements and
// the plan are edited there, BMI read from the visit's own weight and height; the drawer prints and sends the latest plan.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { rangeText, refusalText } from "../../i18n/refusals.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { loadPatient } from "../patients/patients-api.ts";
import { SendSheetButton } from "../sheets/SendSheetButton.tsx";
import { loadPatientHeader } from "../visits/draft-api.ts";
import { DietSheet } from "./DietSheet.tsx";
import { bmi, bmiCategory, EMPTY_PLAN, planIsEmpty, type DietPlan } from "./diet-totals.ts";
import { loadFoods, loadNutrition, saveNutrition, type Food, type NutritionRecord as Record_ } from "./nutrition-api.ts";
import { PlanEditor } from "./PlanEditor.tsx";
import { TemplateBar } from "./TemplateBar.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const text = (value: number | null) => (value === null ? "" : String(value));
const numberOf = (value: string) => (value.trim() === "" ? null : Number(value));

export function NutritionRecord({ authFetch, record, foods, onRecord }: { authFetch: AuthFetch; record: Record_; foods: Food[]; onRecord: (next: Record_) => void }) {
  const { t } = useLocale();
  const visit = record.currentVisit;
  const today = visit === null ? undefined : record.rows.find((row) => row.visitId === visit.visitId);
  const previous = record.rows.find((row) => row.visitId !== visit?.visitId) ?? null;
  const [waist, setWaist] = useState(text(today?.current.waistCm ?? null));
  const [fat, setFat] = useState(text(today?.current.bodyFatPct ?? null));
  const [target, setTarget] = useState(text(today?.current.targetWeightKg ?? previous?.current.targetWeightKg ?? null));
  const [plan, setPlan] = useState<DietPlan>(today?.current.plan ?? EMPTY_PLAN);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string[]>([]);
  const fieldError = (field: string) => (invalid.includes(field) ? rangeText(t)(field) : undefined);
  const value = bmi(visit?.weightKg ?? null, visit?.heightCm ?? null);
  const category = bmiCategory(value, record.ageYears);

  const save = async () => {
    const result = await saveNutrition(authFetch, record.patientId, {
      appointmentId: visit!.appointmentId, waistCm: numberOf(waist), bodyFatPct: numberOf(fat), targetWeightKg: numberOf(target), plan,
      ...(today === undefined ? {} : { reason }),
    });
    if (!result.ok) {
      const fields = result.code === "FIELD_OUT_OF_RANGE" && Array.isArray(result.params["fields"]) ? (result.params["fields"] as string[]) : [];
      setInvalid(fields);
      setError(fields.length > 0 ? fields.map(rangeText(t)).filter((line, i, all) => all.indexOf(line) === i).join(" · ") : refusalText(result, t));
      return;
    }
    setError(null); setInvalid([]); setReason(""); onRecord(result.record);
  };

  return (
    <div className="grid gap-4" data-testid="nutrition-record">
      <ul className="grid gap-1 text-sm" data-testid="nutrition-rows">
        {record.rows.length === 0 && <li className="text-ink-muted">{t("nutrition.none")}</li>}
        {record.rows.map((row) => (
          <li key={row.visitId} className="flex flex-wrap gap-3" data-testid={`nutrition-row-${row.visitId}`}>
            <span className="font-medium">{row.date}</span>
            {row.weightKg !== null && <span>{t("nutrition.weight").replace("{value}", String(row.weightKg))}</span>}
            {row.bmi !== null && <span>{`${t("nutrition.bmi").replace("{value}", String(row.bmi))}${row.bmiCategory === null ? "" : ` · ${t(`nutrition.bmiCategory.${row.bmiCategory}` as TranslationKey)}`}`}</span>}
            {row.current.waistCm !== null && <span>{`${t("nutrition.waist")} ${row.current.waistCm}`}</span>}
          </li>
        ))}
      </ul>
      {visit !== null && (
        <section className="grid gap-3" data-testid="nutrition-today">
          <h3 className="text-sm font-semibold text-ink">{t("nutrition.today")}</h3>
          <p className="text-sm text-ink" data-testid="nutrition-bmi">
            {value === null ? t("nutrition.bmiNone")
              : `${t("nutrition.bmi").replace("{value}", String(value))} · ${category === null ? t("nutrition.bmiChild") : t(`nutrition.bmiCategory.${category}` as TranslationKey)}`}
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            <TextInput label={t("nutrition.waist")} type="number" numeric step="0.5" value={waist} error={fieldError("waistCm")} data-testid="nutrition-waist" onChange={(event) => setWaist(event.target.value)} />
            <TextInput label={t("nutrition.bodyFat")} type="number" numeric step="0.1" value={fat} error={fieldError("bodyFatPct")} data-testid="nutrition-fat" onChange={(event) => setFat(event.target.value)} />
            <TextInput label={t("nutrition.target")} type="number" numeric step="0.5" value={target} error={fieldError("targetWeightKg")} data-testid="nutrition-target" onChange={(event) => setTarget(event.target.value)} />
          </div>
          <TemplateBar authFetch={authFetch} plan={plan} previous={previous?.current.plan ?? null} disabled={false} onStart={setPlan} />
          <PlanEditor plan={plan} foods={foods} disabled={false} onPlan={setPlan} />
          {today !== undefined && <TextInput label={t("nutrition.reason")} value={reason} data-testid="nutrition-reason" onChange={(event) => setReason(event.target.value)} />}
          {error !== null && <p role="alert" className="text-sm text-danger" data-testid="nutrition-error">{error}</p>}
          <div><Button size="sm" disabled={today !== undefined && reason.trim() === ""} data-testid="nutrition-save" onClick={() => void save()}>{t("nutrition.save")}</Button></div>
        </section>
      )}
    </div>
  );
}

export function NutritionButton({ authFetch, patientId, appointmentId, label = "records.nutrition", testId = "nutrition" }: {
  authFetch: AuthFetch; patientId?: string; appointmentId?: string; label?: TranslationKey; testId?: string;
}) {
  const { t } = useLocale();
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [record, setRecord] = useState<Record_ | null>(null);
  const [foods, setFoods] = useState<Food[]>([]);
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (patientId !== undefined) {
        const found = await loadPatient(authFetch, patientId).catch(() => null);
        if (!cancelled) setPatient({ id: patientId, name: found?.fullNameAr ?? found?.fullNameEn ?? "" });
        return;
      }
      const header = appointmentId === undefined ? null : await loadPatientHeader(authFetch, appointmentId);
      if (!cancelled && header !== null) setPatient({ id: header.patientId, name: header.fullNameAr });
    })();
    return () => { cancelled = true; };
  }, [authFetch, patientId, appointmentId]);

  const reload = useCallback(async () => {
    if (patient === null) return;
    const [loaded, list] = await Promise.all([loadNutrition(authFetch, patient.id, appointmentId), loadFoods(authFetch)]);
    setRecord(loaded); setFoods(list);
  }, [authFetch, patient, appointmentId]);
  useEffect(() => { if (open) void reload(); }, [open, reload]);

  if (patient === null) return null;
  const latest = record?.rows.find((row) => !planIsEmpty(row.current.plan)) ?? null;
  return (
    <>
      <Button size="sm" variant="secondary" data-testid={`${testId}-open`} onClick={() => setOpen(true)}>{t(label)}</Button>
      <Drawer open={open} onOpenChange={setOpen} title={t("nutrition.title")}
        actions={<>
          <Button size="sm" variant="ghost" disabled={latest === null} data-testid={`${testId}-print`} onClick={() => setPrinting(true)}>{t("nutrition.print")}</Button>
          {appointmentId !== undefined && <SendSheetButton authFetch={authFetch} appointmentId={appointmentId} kind="DIET_PLAN" disabled={latest === null} />}
        </>}>
        {record !== null && <NutritionRecord key={record.rows.length} authFetch={authFetch} record={record} foods={foods} onRecord={setRecord} />}
      </Drawer>
      {printing && <DietSheet authFetch={authFetch} row={latest} patientName={patient.name} onClose={() => setPrinting(false)} />}
    </>
  );
}
