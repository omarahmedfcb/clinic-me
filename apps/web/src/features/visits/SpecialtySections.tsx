// Release F3: the specialty sections under the visit form, one per specialty on the doctor's profile, in the screen's
// language alone. Each section saves on its own after a pause; a refusal names the field. Nothing renders without a specialty.
import { useEffect, useRef, useState } from "react";
import { Select, Textarea, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import { chartValues, isChart, loadSections, openSections, saveSection, valuesToSave, type SectionField, type SectionValue, type VisitSection } from "./sections-api.ts";
import { choiceLabel, fieldLabel, sectionTitle, yesNoLabel } from "./section-labels.ts";
import { Odontogram } from "./odontogram/Odontogram.tsx";
import { asOdontogram, type OdontogramValue } from "./odontogram/odontogram-model.ts";
import { DentalPlanPanel } from "./DentalPlanPanel.tsx";
import { VaccinationsButton } from "../vaccinations/VaccinationsButton.tsx";
import { loadPlan, type PlanItem } from "./dental-plan-api.ts";
import { CollapsibleSection } from "./CollapsibleSection.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type Draft = Record<string, string>;
type Dental = { authFetch: AuthFetch; appointmentId: string; visitId: string; currency: string };
const SAVE_AFTER_MS = 800;

export const asText = (value: SectionValue | undefined): string =>
  value === undefined || typeof value === "object" ? "" : typeof value === "boolean" ? (value ? "yes" : "no") : String(value);

export function asValue(field: SectionField, text: string): SectionValue | null {
  if (text.trim() === "") return null;
  if (field.type === "number") return Number.isFinite(Number(text)) ? Number(text) : text;
  if (field.type === "yesno") return text === "yes";
  return text;
}

export function FieldInput({ field, value, disabled, onChange }: { field: SectionField; value: string; disabled: boolean; onChange: (next: string) => void }) {
  const speech = useLocale();
  const label = fieldLabel(field, speech, true);
  const testId = `section-field-${field.key}`;
  if (field.type === "long") return <Textarea label={label} rows={3} value={value} disabled={disabled} data-testid={testId} onChange={(e) => onChange(e.target.value)} />;
  if (field.type === "choice" || field.type === "yesno") {
    const choices = field.type === "yesno" ? [{ value: "yes", label: yesNoLabel(true, speech) }, { value: "no", label: yesNoLabel(false, speech) }]
      : (field.choices ?? []).map((choice) => ({ value: choice, label: choiceLabel(field, choice, speech) }));
    return <Select label={label} value={value} disabled={disabled} data-testid={testId} options={[{ value: "", label: "—" }, ...choices]} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <TextInput label={label} value={value} disabled={disabled} data-testid={testId} numeric={field.type !== "text"}
      type={field.type === "date" ? "date" : field.type === "number" ? "number" : "text"} inputMode={field.type === "number" ? "decimal" : undefined}
      onChange={(e) => onChange(e.target.value)} />
  );
}

function SectionBlock({ section, disabled, save, dental, vaccinations }: {
  section: VisitSection; disabled: boolean; save: (values: Record<string, SectionValue | null>) => Promise<string | null>; dental?: Dental;
  vaccinations?: { authFetch: AuthFetch; appointmentId: string };
}) {
  const speech = useLocale();
  const { t, locale } = speech;
  const [draft, setDraft] = useState<Draft>(() => Object.fromEntries(section.fields.map((f) => [f.key, asText(section.values[f.key])])));
  const [charts, setCharts] = useState<Record<string, SectionValue>>(() => chartValues(section));
  const [state, setState] = useState<"idle" | "saving" | "saved" | string>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [plan, setPlan] = useState<PlanItem[]>([]);
  const chartKey = section.fields.find((field) => field.component === "odontogram")?.key;
  const planned = dental !== undefined && section.code === "DENTISTRY" && chartKey !== undefined ? dental : null;
  useEffect(() => {
    if (planned === null) return;
    let cancelled = false;
    void loadPlan(planned.authFetch, planned.appointmentId, planned.visitId).then((items) => { if (!cancelled) setPlan(items); });
    return () => { cancelled = true; };
  }, [planned?.authFetch, planned?.appointmentId, planned?.visitId]);

  function schedule(nextDraft: Draft, nextCharts: Record<string, SectionValue>): void {
    if (timer.current !== null) clearTimeout(timer.current);
    setState("unsaved");
    timer.current = setTimeout(() => {
      setState("saving");
      const values = valuesToSave(section.fields, nextCharts, (f) => asValue(f, nextDraft[f.key] ?? ""));
      void save(values).then((refused) => setState(refused ?? "saved"));
    }, SAVE_AFTER_MS);
  }
  function edit(key: string, text: string): void {
    const next = { ...draft, [key]: text };
    setDraft(next);
    schedule(next, charts);
  }
  function editChart(key: string, value: OdontogramValue): void {
    const next = { ...charts, [key]: value as unknown as SectionValue };
    setCharts(next);
    schedule(draft, next);
  }
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current); }, []);

  return (
    <div dir={locale === "ar" ? "rtl" : "ltr"} lang={locale} data-testid={`specialty-section-${section.code}`}>
    <CollapsibleSection id={`specialty-${section.code}`} title={<span dir="auto">{sectionTitle(section.code, t)}</span>}
      unsaved={state === "unsaved" || state === "saving"}
      actions={vaccinations !== undefined && section.code === "PAEDIATRICS"
        ? <div dir="auto"><VaccinationsButton authFetch={vaccinations.authFetch} appointmentId={vaccinations.appointmentId} canWrite /></div> : undefined}>
      <div className="grid gap-3 sm:grid-cols-2">
        {section.fields.map((field) => field.component === "odontogram" ? (
          <div key={field.key} className="sm:col-span-2">
            <p className="mb-1 text-sm font-medium text-ink">{fieldLabel(field, speech)}</p>
            <Odontogram value={asOdontogram(charts[field.key])} testId={`section-chart-${field.key}`} speech={speech} {...(planned === null ? {} : { plan })}
              {...(disabled ? {} : { onChange: (next: OdontogramValue) => editChart(field.key, next) })} />
          </div>
        ) : isChart(field) ? null : (
          <FieldInput key={field.key} field={field} value={draft[field.key] ?? ""} disabled={disabled} onChange={(text) => edit(field.key, text)} />
        ))}
      </div>
      {planned !== null && chartKey !== undefined && (
        <div className="mt-3">
          <DentalPlanPanel authFetch={planned.authFetch} appointmentId={planned.appointmentId} visitId={planned.visitId} items={plan} onItems={setPlan}
            dentition={asOdontogram(charts[chartKey])?.dentition ?? "PERMANENT"} currency={planned.currency} disabled={disabled} />
        </div>
      )}
      <p className="mt-2 text-xs" dir="auto" data-testid={`specialty-section-state-${section.code}`}>
        {state === "saving" ? t("sections.saving") : state === "saved" ? t("sections.saved") : state === "idle" || state === "unsaved" ? "" : <span className="text-danger">{state}</span>}
      </p>
    </CollapsibleSection>
    </div>
  );
}

export function SpecialtySections({ authFetch, appointmentId, visitId, completed, currency, onSections }: {
  authFetch: AuthFetch; appointmentId: string; visitId: string; completed: boolean; currency?: string; onSections?: (sections: VisitSection[]) => void;
}) {
  const { t } = useLocale();
  const [sections, setSections] = useState<VisitSection[]>([]);
  useEffect(() => {
    let cancelled = false;
    void (completed ? loadSections : openSections)(authFetch, appointmentId, visitId).then((rows) => {
      if (cancelled) return;
      setSections(rows);
      onSections?.(rows);
    });
    return () => { cancelled = true; };
    // `onSections` omitted: a fresh closure each parent render would reopen the sections on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authFetch, appointmentId, visitId, completed]);

  if (sections.length === 0) return null;
  return (
    <div className="grid gap-4" data-testid="specialty-sections">
      {sections.map((section) => (
        <SectionBlock key={section.id} section={section} disabled={completed}
          {...(currency === undefined ? {} : { dental: { authFetch, appointmentId, visitId, currency } })}
          vaccinations={{ authFetch, appointmentId }}
          save={async (values) => {
            const result = await saveSection(authFetch, appointmentId, visitId, section.code, values);
            return result.ok ? null : refusalText(result, t);
          }} />
      ))}
    </div>
  );
}
