import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { isOverride, nextOccurrence, type WorkingHoursPattern } from "./pattern.ts";
import { WEEKDAY_DISPLAY_ORDER, type ScheduleTemplate } from "./schedules-api.ts";

/**
 * The working days, and the one question a changed day has to answer.
 *
 * ## Two different things, one question
 *
 * "Thursday ends at 18:00 instead of 21:00" is **different working hours**. It recurs every week
 * and it is a schedule-template row.
 *
 * "Next Wednesday he has an external visit 12:00–14:00" is a **one-off on a date**. It is a
 * `BLOCKED` exception, and the list below already stores exactly that.
 *
 * Those are different records with different lifetimes, and a control labelled "save as a daily
 * pattern or for a period" would be one control doing two jobs — a user would have to understand
 * the data model to choose correctly. So a changed day asks one plain question instead: *does this
 * repeat every Thursday, or is it once, on a date?* Recurring keeps the row; once writes an
 * exception and puts the day back on the pattern. The word "template" never appears.
 *
 * ## What this row cannot express, and says so
 *
 * A day here is a start and an end. That covers a day that begins late or finishes early — which
 * is what "Thursday ends at 18:00" is — but it **cannot** express a gap in the middle, because a
 * gap is not a shorter day. The external visit from 12:00 to 14:00 has to be entered in the list
 * below, and the hint under the question says so rather than letting someone find out by mangling
 * their Wednesday to fit it.
 */

interface Props {
  templates: ScheduleTemplate[];
  pattern: WorkingHoursPattern | null;
  onEditDay: (weekday: number, patch: Partial<ScheduleTemplate>) => void;
  onResetDay: (weekday: number) => void;
  onMakeOneOff: (
    weekday: number,
    hours: { startTime: string; endTime: string },
    date: string,
    reason: string,
  ) => Promise<{ ok: boolean; message?: string }>;
  saving: boolean;
  dirty: boolean;
  error: string | null;
  onSave: () => void;
  readOnly: boolean;
}

const isEmptyWindow = (template: ScheduleTemplate): boolean =>
  template.endTime === template.startTime;

export function WeeklyTemplates({
  templates,
  pattern,
  onEditDay,
  onResetDay,
  onMakeOneOff,
  saving,
  dirty,
  error,
  onSave,
  readOnly,
}: Props) {
  const { t } = useLocale();
  const weekdayLabel = (weekday: number): string =>
    t(`schedules.weekday.${weekday}` as TranslationKey);

  const ordered = [...templates].sort(
    (a, b) =>
      WEEKDAY_DISPLAY_ORDER.indexOf(a.weekday as never) -
      WEEKDAY_DISPLAY_ORDER.indexOf(b.weekday as never),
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
          {ordered.map((template) => (
            <DayRow
              key={template.weekday}
              template={template}
              pattern={pattern}
              readOnly={readOnly}
              weekdayLabel={weekdayLabel}
              onEditDay={onEditDay}
              onResetDay={onResetDay}
              onMakeOneOff={onMakeOneOff}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}

function DayRow({
  template,
  pattern,
  readOnly,
  weekdayLabel,
  onEditDay,
  onResetDay,
  onMakeOneOff,
}: {
  template: ScheduleTemplate;
  pattern: WorkingHoursPattern | null;
  readOnly: boolean;
  weekdayLabel: (weekday: number) => string;
  onEditDay: Props["onEditDay"];
  onResetDay: Props["onResetDay"];
  onMakeOneOff: Props["onMakeOneOff"];
}) {
  const { t } = useLocale();
  const changed = pattern !== null && isOverride(template, pattern);

  const [onceDate, setOnceDate] = useState(() =>
    nextOccurrence(template.weekday, new Date().toISOString().slice(0, 10)),
  );
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function makeOnce(): Promise<void> {
    // The reason is required for a one-off, and this is why the column exists: an absence with no
    // reason is indistinguishable from a mistake three weeks later.
    if (reason.trim() === "") {
      setMessage(t("schedules.exceptions.reasonRequired"));
      return;
    }
    setBusy(true);
    setMessage(null);
    const result = await onMakeOneOff(
      template.weekday,
      { startTime: template.startTime, endTime: template.endTime },
      onceDate,
      reason.trim(),
    );
    setBusy(false);
    setMessage(
      result.ok ? t("schedules.day.onceApplied") : (result.message ?? t("schedules.day.onceFailed")),
    );
    if (result.ok) setReason("");
  }

  return (
    <li className="rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-28 pb-2 text-sm font-medium">{weekdayLabel(template.weekday)}</div>

        <div className="w-28">
          <TextInput
            type="time"
            label={t("schedules.weekly.from")}
            value={template.startTime}
            disabled={readOnly}
            onChange={(event) => onEditDay(template.weekday, { startTime: event.target.value })}
          />
        </div>

        <div className="w-28">
          <TextInput
            type="time"
            label={t("schedules.weekly.to")}
            value={template.endTime}
            disabled={readOnly}
            error={isEmptyWindow(template) ? t("schedules.pattern.emptyWindow") : undefined}
            onChange={(event) => onEditDay(template.weekday, { endTime: event.target.value })}
          />
        </div>

        {template.endTime < template.startTime && (
          <p className="pb-2 text-xs text-ink-muted">↪ {t("schedules.weekly.crossesMidnight")}</p>
        )}

        {changed && (
          <span className="rounded bg-accent-soft px-2 py-1 text-xs text-accent">
            {t("schedules.overrides.badge")}
          </span>
        )}

        {changed && !readOnly && (
          <Button variant="ghost" size="sm" onClick={() => onResetDay(template.weekday)}>
            {t("schedules.overrides.clear")}
          </Button>
        )}
      </div>

      {/*
        The one question — and it appears only once a day actually differs, because asking it of an
        unchanged day would be asking about nothing.
      */}
      {changed && !readOnly && (
        <div className="mt-3 rounded-lg border border-border bg-surface-sunken p-3">
          <p className="text-sm font-medium">{t("schedules.day.question")}</p>

          <p className="mt-2 text-sm">
            {t("schedules.day.recurring").replace("{weekday}", weekdayLabel(template.weekday))}
            {" — "}
            <span className="text-ink-muted">{t("schedules.weekly.save")}</span>
          </p>

          <div className="mt-2 flex flex-wrap items-end gap-3 border-t border-border pt-3">
            <p className="pb-2 text-sm">{t("schedules.day.once")}</p>
            <div className="w-40">
              <TextInput
                type="date"
                label={t("schedules.exceptions.date")}
                value={onceDate}
                onChange={(event) => setOnceDate(event.target.value)}
              />
            </div>
            <div className="w-56">
              <TextInput
                label={t("schedules.exceptions.reason")}
                placeholder={t("schedules.exceptions.reasonPlaceholder")}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </div>
            <Button variant="secondary" size="sm" loading={busy} onClick={() => void makeOnce()}>
              {t("schedules.exceptions.add")}
            </Button>
          </div>

          {/*
            A row is a start and an end, so it expresses a day that finishes early but not a gap in
            the middle. Saying so here is cheaper than someone discovering it by trying to fit an
            external visit into a Wednesday's opening hours.
          */}
          <p className="mt-2 text-xs text-ink-muted">{t("schedules.day.onceHint")}</p>

          {message !== null && (
            <p role="status" className="mt-2 text-xs text-accent">
              {message}
            </p>
          )}
        </div>
      )}

      <BreakRows
        template={template}
        readOnly={readOnly}
        onChange={(breaks) => onEditDay(template.weekday, { breaks })}
      />
    </li>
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
                onChange(
                  template.breaks.map((b, j) => (j === i ? { ...b, startTime: event.target.value } : b)),
                )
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
                onChange(
                  template.breaks.map((b, j) => (j === i ? { ...b, endTime: event.target.value } : b)),
                )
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
