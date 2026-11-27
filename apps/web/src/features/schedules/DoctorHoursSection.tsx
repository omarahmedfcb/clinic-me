// «ساعات عمل الطبيب» (ruled 2026-11-26): from, to, one or more fixed breaks every working day takes, and the validity period.
// An end before a start is a session crossing midnight (Q8), not an error.
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { CollapsibleSection } from "../visits/CollapsibleSection.tsx";
import type { WorkingHoursPattern } from "./pattern.ts";
import { SaveBar } from "./SaveBar.tsx";

interface Props { pattern: WorkingHoursPattern; onChange: (next: WorkingHoursPattern) => void; readOnly: boolean; saving: boolean; dirty: boolean; onSave: () => void }

export function DoctorHoursSection({ pattern, onChange, readOnly, saving, dirty, onSave }: Props) {
  const { t } = useLocale();
  const emptyWindow = pattern.startTime === pattern.endTime;
  const setBreak = (index: number, patch: Partial<WorkingHoursPattern["breaks"][number]>) =>
    onChange({ ...pattern, breaks: pattern.breaks.map((b, i) => (i === index ? { ...b, ...patch } : b)) });
  const time = (label: string, value: string, set: (value: string) => void, testId: string, error?: string) => (
    <div className="w-32">
      <TextInput type="time" label={label} value={value} disabled={readOnly} data-testid={testId} {...(error === undefined ? {} : { error })} onChange={(e) => set(e.target.value)} />
    </div>
  );

  return (
    <CollapsibleSection id="schedule-hours" title={t("schedules.hours.title")} defaultOpen
      actions={readOnly ? undefined : <SaveBar dirty={dirty} saving={saving} disabled={emptyWindow} onSave={onSave} testId="schedule-hours-save" />}>
      <p className="text-xs text-ink-muted">{t("schedules.hours.subtitle")}</p>
      <div className="flex flex-wrap items-end gap-3" data-testid="schedule-hours">
        {time(t("schedules.weekly.from"), pattern.startTime, (v) => onChange({ ...pattern, startTime: v }), "schedule-hours-from")}
        {time(t("schedules.weekly.to"), pattern.endTime, (v) => onChange({ ...pattern, endTime: v }), "schedule-hours-to", emptyWindow ? t("schedules.pattern.emptyWindow") : undefined)}
        {pattern.endTime < pattern.startTime && <p className="pb-2 text-xs text-ink-muted">↪ {t("schedules.weekly.crossesMidnight")}</p>}
      </div>

      <section className="grid gap-2" data-testid="schedule-fixed-breaks">
        <h3 className="text-sm font-medium">{t("schedules.hours.breaks")}</h3>
        {pattern.breaks.length === 0 && <p className="text-xs text-ink-muted">{t("schedules.hours.noBreaks")}</p>}
        {pattern.breaks.map((brk, index) => (
          <div key={index} className="flex flex-wrap items-end gap-3" data-testid={`schedule-fixed-break-${index}`}>
            {time(t("schedules.pattern.breakStart"), brk.startTime, (v) => setBreak(index, { startTime: v }), `schedule-fixed-break-${index}-from`)}
            {time(t("schedules.pattern.breakEnd"), brk.endTime, (v) => setBreak(index, { endTime: v }), `schedule-fixed-break-${index}-to`)}
            {!readOnly && (
              <Button variant="ghost" size="sm" onClick={() => onChange({ ...pattern, breaks: pattern.breaks.filter((_, i) => i !== index) })}>{t("schedules.weekly.remove")}</Button>
            )}
          </div>
        ))}
        {!readOnly && (
          <div>
            <Button variant="secondary" size="sm" data-testid="schedule-fixed-break-add"
              onClick={() => onChange({ ...pattern, breaks: [...pattern.breaks, { startTime: "13:00", endTime: "13:30" }] })}>{t("schedules.hours.addBreak")}</Button>
          </div>
        )}
      </section>

      <section className="grid gap-2">
        <h3 className="text-sm font-medium">{t("schedules.pattern.validity")}</h3>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <TextInput type="date" label={t("schedules.weekly.validFrom")} value={pattern.validFrom} disabled={readOnly} onChange={(e) => onChange({ ...pattern, validFrom: e.target.value })} />
          </div>
          <div className="w-44">
            <TextInput type="date" label={t("schedules.weekly.validTo")} value={pattern.validTo ?? ""} disabled={readOnly}
              {...(pattern.validTo === null ? { hint: t("schedules.weekly.validToOpen") } : {})}
              onChange={(e) => onChange({ ...pattern, validTo: e.target.value === "" ? null : e.target.value })} />
          </div>
        </div>
      </section>
    </CollapsibleSection>
  );
}
