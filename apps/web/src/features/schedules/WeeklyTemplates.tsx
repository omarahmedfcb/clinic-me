import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { isOverride, type WorkingHoursPattern } from "./pattern.ts";
import { WEEKDAY_DISPLAY_ORDER, type ScheduleTemplate } from "./schedules-api.ts";

/**
 * The weekly grid: one row per working day, with its breaks.
 *
 * ## Saturday first, and the numbers are not renumbered
 *
 * `WEEKDAY_DISPLAY_ORDER` starts at 6 because the Egyptian week starts Saturday. The stored value
 * is JS `getDay()` throughout (PHASE-2.md Q5) — changing it here to make the list look tidy would
 * put every clinic's Monday on the wrong day, and the slot engine would agree with the database
 * rather than with the screen.
 *
 * ## A day that ends before it starts is not an error
 *
 * 22:00 → 02:00 is an evening clinic running past midnight, which the API accepts deliberately
 * (Q8) — rejecting it was proposed and overruled, because a clinic whose real hours the system
 * refuses to represent is a lost customer. So this shows a "ends after midnight" note rather than
 * a validation error, and the only refused case is start equal to end.
 */

interface Props {
  templates: ScheduleTemplate[];
  /** The pattern these days were generated from, so a day that differs can be marked as such. */
  pattern: WorkingHoursPattern | null;
  onChange: (templates: ScheduleTemplate[]) => void;
  saving: boolean;
  dirty: boolean;
  error: string | null;
  onSave: () => void;
  readOnly: boolean;
}

const crossesMidnight = (t: ScheduleTemplate): boolean => t.endTime < t.startTime;
const isEmptyWindow = (t: ScheduleTemplate): boolean => t.endTime === t.startTime;

export function WeeklyTemplates({ templates, pattern, onChange, saving, dirty, error, onSave, readOnly }: Props) {
  const { t } = useLocale();

  const weekdayLabel = (weekday: number): string => t(`schedules.weekday.${weekday}` as TranslationKey);

  const update = (index: number, patch: Partial<ScheduleTemplate>): void => {
    onChange(templates.map((template, i) => (i === index ? { ...template, ...patch } : template)));
  };

  const addDay = (): void => {
    // Defaults to the first weekday not already present, so adding twice does not create an
    // overlap the server would then reject — the API is still the arbiter, this just avoids
    // handing the user an error they did not ask for.
    const used = new Set(templates.map((template) => template.weekday));
    const weekday = WEEKDAY_DISPLAY_ORDER.find((day) => !used.has(day)) ?? 6;
    onChange([
      ...templates,
      {
        weekday,
        startTime: "09:00",
        endTime: "17:00",
        validFrom: new Date().toISOString().slice(0, 10),
        validTo: null,
        breaks: [],
      },
    ]);
  };

  const ordered = [...templates].sort(
    (a, b) => WEEKDAY_DISPLAY_ORDER.indexOf(a.weekday as never) - WEEKDAY_DISPLAY_ORDER.indexOf(b.weekday as never),
  );

  return (
    <Card
      title={t("schedules.overrides.title")}
      subtitle={t("schedules.overrides.subtitle")}
      actions={
        readOnly ? undefined : (
          <div className="flex items-center gap-2 print:hidden">
            {dirty && (
              <span className="rounded bg-warning-soft px-2 py-0.5 text-xs text-warning">
                {t("schedules.unsaved")}
              </span>
            )}
            <Button variant="secondary" size="sm" onClick={addDay}>
              {t("schedules.weekly.addDay")}
            </Button>
            <Button size="sm" loading={saving} onClick={onSave}>
              {t("schedules.weekly.save")}
            </Button>
          </div>
        )
      }
    >
      {error !== null && (
        <p role="alert" className="mb-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      {ordered.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("schedules.weekly.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {ordered.map((template) => {
            const index = templates.indexOf(template);
            return (
              <li key={index} className="rounded-lg border border-border p-4">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-36">
                    <Select
                      label={t("schedules.weekly.day")}
                      value={String(template.weekday)}
                      disabled={readOnly}
                      onChange={(event) => update(index, { weekday: Number(event.target.value) })}
                      options={WEEKDAY_DISPLAY_ORDER.map((day) => ({
                        value: String(day),
                        label: weekdayLabel(day),
                      }))}
                    />
                  </div>

                  <div className="w-28">
                    <TextInput
                      type="time"
                      label={t("schedules.weekly.from")}
                      value={template.startTime}
                      disabled={readOnly}
                      onChange={(event) => update(index, { startTime: event.target.value })}
                    />
                  </div>

                  <div className="w-28">
                    <TextInput
                      type="time"
                      label={t("schedules.weekly.to")}
                      value={template.endTime}
                      disabled={readOnly}
                      error={isEmptyWindow(template) ? " " : undefined}
                      onChange={(event) => update(index, { endTime: event.target.value })}
                    />
                  </div>

                  <div className="w-40">
                    <TextInput
                      type="date"
                      label={t("schedules.weekly.validFrom")}
                      value={template.validFrom}
                      disabled={readOnly}
                      onChange={(event) => update(index, { validFrom: event.target.value })}
                    />
                  </div>

                  <div className="w-40">
                    <TextInput
                      type="date"
                      label={t("schedules.weekly.validTo")}
                      value={template.validTo ?? ""}
                      disabled={readOnly}
                      hint={template.validTo === null ? t("schedules.weekly.validToOpen") : undefined}
                      onChange={(event) =>
                        update(index, { validTo: event.target.value === "" ? null : event.target.value })
                      }
                    />
                  </div>

                  {pattern !== null && isOverride(template, pattern) && (
                    <span className="rounded bg-accent-soft px-2 py-0.5 pb-1 text-xs text-accent">
                      {t("schedules.overrides.badge")}
                    </span>
                  )}

                  {!readOnly && pattern !== null && isOverride(template, pattern) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        update(index, { startTime: pattern.startTime, endTime: pattern.endTime })
                      }
                    >
                      {t("schedules.overrides.clear")}
                    </Button>
                  )}

                  {!readOnly && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onChange(templates.filter((_, i) => i !== index))}
                    >
                      {t("schedules.weekly.remove")}
                    </Button>
                  )}
                </div>

                {crossesMidnight(template) && (
                  <p className="mt-2 text-xs text-ink-muted">↪ {t("schedules.weekly.crossesMidnight")}</p>
                )}

                <BreakRows
                  template={template}
                  readOnly={readOnly}
                  onChange={(breaks) => update(index, { breaks })}
                />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function BreakRows({
  template,
  readOnly,
  onChange,
}: {
  template: ScheduleTemplate;
  readOnly: boolean;
  onChange: (breaks: ScheduleTemplate["breaks"]) => void;
}) {
  const { t } = useLocale();

  return (
    <div className="mt-3 border-t border-border pt-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-ink-muted">{t("schedules.breaks.title")}</span>
        {!readOnly && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              onChange([...template.breaks, { startTime: "13:00", endTime: "13:30", label: "" }])
            }
          >
            {t("schedules.breaks.add")}
          </Button>
        )}
      </div>

      {template.breaks.map((brk, i) => (
        <div key={i} className="mt-2 flex flex-wrap items-end gap-2">
          <div className="w-28">
            <TextInput
              type="time"
              label={t("schedules.weekly.from")}
              value={brk.startTime}
              disabled={readOnly}
              onChange={(event) =>
                onChange(template.breaks.map((b, j) => (j === i ? { ...b, startTime: event.target.value } : b)))
              }
            />
          </div>
          <div className="w-28">
            <TextInput
              type="time"
              label={t("schedules.weekly.to")}
              value={brk.endTime}
              disabled={readOnly}
              onChange={(event) =>
                onChange(template.breaks.map((b, j) => (j === i ? { ...b, endTime: event.target.value } : b)))
              }
            />
          </div>
          <div className="w-44">
            <TextInput
              label={t("schedules.breaks.label")}
              placeholder={t("schedules.breaks.labelPlaceholder")}
              value={brk.label}
              disabled={readOnly}
              onChange={(event) =>
                onChange(template.breaks.map((b, j) => (j === i ? { ...b, label: event.target.value } : b)))
              }
            />
          </div>
          {!readOnly && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onChange(template.breaks.filter((_, j) => j !== i))}
            >
              {t("schedules.weekly.remove")}
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}
