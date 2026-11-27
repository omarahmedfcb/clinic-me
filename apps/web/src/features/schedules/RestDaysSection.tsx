// «أيام الراحة» (ruled 2026-11-26): the weekly rest days; a rest day is never built, and no exceptional row can be put on one.
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { CollapsibleSection } from "../visits/CollapsibleSection.tsx";
import { ALL_WEEKDAYS, type WorkingHoursPattern } from "./pattern.ts";
import { SaveBar } from "./SaveBar.tsx";
import { WEEKDAY_DISPLAY_ORDER } from "./schedules-api.ts";

interface Props { pattern: WorkingHoursPattern; onChange: (next: WorkingHoursPattern) => void; readOnly: boolean; saving: boolean; dirty: boolean; onSave: () => void }

export function RestDaysSection({ pattern, onChange, readOnly, saving, dirty, onSave }: Props) {
  const { t } = useLocale();
  const toggle = (weekday: number) => {
    const off = new Set(pattern.daysOff);
    if (off.has(weekday)) off.delete(weekday);
    else off.add(weekday);
    onChange({ ...pattern, daysOff: ALL_WEEKDAYS.filter((day) => off.has(day)) });
  };
  return (
    <CollapsibleSection id="schedule-rest" title={t("schedules.rest.title")} defaultOpen={pattern.daysOff.length > 0}
      actions={readOnly ? undefined : <SaveBar dirty={dirty} saving={saving} onSave={onSave} testId="schedule-rest-save" />}>
      <p className="text-xs text-ink-muted">{t("schedules.pattern.daysOffHint")}</p>
      <div className="flex flex-wrap gap-2" data-testid="schedule-rest-days">
        {WEEKDAY_DISPLAY_ORDER.map((weekday) => {
          const isOff = pattern.daysOff.includes(weekday);
          return (
            <button key={weekday} type="button" disabled={readOnly} aria-pressed={isOff} data-testid={`schedule-rest-${weekday}`} onClick={() => toggle(weekday)}
              className={isOff ? "rounded-lg border border-border bg-surface-sunken px-3 py-1.5 text-sm text-ink-muted line-through"
                : "rounded-lg border border-primary bg-primary-soft px-3 py-1.5 text-sm text-primary"}>
              {t(`schedules.weekday.${weekday}` as TranslationKey)}
            </button>
          );
        })}
      </div>
    </CollapsibleSection>
  );
}
