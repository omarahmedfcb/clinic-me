// Per-visit measurements, with the previous visit's values beside them (PR 7b); units are labels, never inputs. Inside the v2 visit
// card (DESIGN-SYSTEM.md v2 §5.1) each is a row: the label, then the field with its unit at the end.
import { useContext, useId } from "react";
import { TextInput } from "../../design-system/fields.tsx";
import { ageInYears } from "../../domain/age.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { CollapsibleSection, SectionLayoutContext } from "./CollapsibleSection.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { delta, isImplausible, parseVital, showsHeadCircumference, VITAL_UNITS, type VitalKey, type Vitals } from "../../domain/vitals.ts";

const ORDER: VitalKey[] = ["weightKg", "heightCm", "systolic", "diastolic", "temperatureC", "pulseBpm"];

interface Props {
  vitals: Vitals;
  previous: Vitals;
  patientDateOfBirth: string | null;
  onChange: (next: Vitals) => void;
  sectionId?: string;
  defaultOpen?: boolean;
}

function InlineVital({ label, unit, value, hint, error, onChange }: { label: string; unit: string; value: string; hint?: string; error?: string; onChange: (raw: string) => void }) {
  const id = useId();
  return (
    <div className="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5">
      <label htmlFor={id} className="text-sm font-medium text-ink">{label}</label>
      <div className={`flex items-center rounded-lg border bg-surface focus-within:border-primary ${error === undefined ? "border-border-strong" : "border-danger"}`}>
        <input id={id} aria-label={`${label} (${unit})`} aria-invalid={error !== undefined || undefined} inputMode="decimal" value={value}
          onChange={(event) => onChange(event.target.value)} className="numeric min-w-0 flex-1 rounded-lg bg-transparent px-3 py-2 text-sm text-ink [direction:ltr] outline-none" />
        <span className="shrink-0 pe-3 text-xs text-ink-subtle" dir="ltr">{unit}</span>
      </div>
      {(error ?? hint) !== undefined && <p className={`col-start-2 text-xs ${error === undefined ? "text-ink-muted" : "text-danger"}`}>{error ?? hint}</p>}
    </div>
  );
}

export function VitalsSection({ vitals, previous, patientDateOfBirth, onChange, sectionId = "vitals", defaultOpen = false }: Props) {
  const { t } = useLocale();
  const inline = useContext(SectionLayoutContext)?.embedded.has(sectionId) === true;
  const age = ageInYears(patientDateOfBirth, new Date());
  const keys = showsHeadCircumference(age) ? [...ORDER, "headCircumferenceCm" as VitalKey] : ORDER;

  const set = (key: VitalKey, raw: string): void => {
    const value = parseVital(raw);
    const next = { ...vitals };
    // A cleared field is "not measured" and is removed, never stored as 0.
    if (value === null) delete next[key];
    else next[key] = value;
    onChange(next);
  };

  return (
    <CollapsibleSection id={sectionId} title={t("vitals.title")} defaultOpen={defaultOpen}>
      <div className={inline ? "grid gap-2.5" : "grid gap-3 sm:grid-cols-3"}>
        {keys.map((key) => {
          const current = vitals[key];
          const change = delta(current, previous[key]);
          const error = current !== undefined && isImplausible(key, current) ? t("vitals.implausible") : undefined;
          const hint = previous[key] === undefined ? undefined
            : t("vitals.previous").replace("{value}", change === null ? String(previous[key]) : `${previous[key]} (${change > 0 ? "+" : ""}${change})`);
          const value = current === undefined ? "" : String(current);
          const name = t(`vitals.${key}` as TranslationKey);
          return inline ? (
            <InlineVital key={key} label={name} unit={VITAL_UNITS[key]} value={value} hint={hint} error={error} onChange={(raw) => set(key, raw)} />
          ) : (
            <TextInput key={key} label={`${name} (${VITAL_UNITS[key]})`} numeric value={value} error={error} hint={hint} onChange={(event) => set(key, event.target.value)} />
          );
        })}
      </div>
    </CollapsibleSection>
  );
}
