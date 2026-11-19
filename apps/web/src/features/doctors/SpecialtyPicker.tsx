// Release F1 (TEMPLATES-DESIGN.md §3): the doctor's fixed-list specialties, each one a section on the visit form, in the order picked.
// The full list (twelve since NUTRITION, 2026-11-18) is always offered; with none picked, the doctor has no specialty section yet.
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";

export const SPECIALTY_CODES = [
  "DERMATOLOGY", "PAEDIATRICS", "INTERNAL_MEDICINE", "FAMILY_MEDICINE", "OBGYN", "OPHTHALMOLOGY",
  "ENT", "ORTHOPAEDICS", "CARDIOLOGY", "DENTISTRY", "PHYSIOTHERAPY", "NUTRITION",
] as const;

export function SpecialtyPicker({ selected, disabled, onChange }: { selected: string[]; disabled: boolean; onChange: (next: string[]) => void }) {
  const { t } = useLocale();
  const toggle = (code: string) => onChange(selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code]);
  return (
    <fieldset className="flex flex-col gap-2" data-testid="specialty-picker">
      <legend className="text-sm font-medium text-ink">{t("doctors.field.specialties")}</legend>
      {selected.length === 0 && <p className="text-xs text-warning" data-testid="specialty-none">{t("doctors.field.specialtiesNone")}</p>}
      <div className="grid grid-cols-2 gap-1">
        {SPECIALTY_CODES.map((code) => {
          const order = selected.indexOf(code);
          return (
            <label key={code} className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" disabled={disabled} checked={order >= 0} data-testid={`specialty-${code}`} onChange={() => toggle(code)} />
              {t(`specialty.${code}` as TranslationKey)}
              {order >= 0 && selected.length > 1 && <span className="numeric text-xs text-ink-muted">({order + 1})</span>}
            </label>
          );
        })}
      </div>
      <p className="text-xs text-ink-muted">{t("doctors.field.specialtiesHint")}</p>
    </fieldset>
  );
}
