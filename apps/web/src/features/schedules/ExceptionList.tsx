import { useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { CalendarOff } from "lucide-react";
import { DataTable, EmptyState } from "../../design-system/display.tsx";
import { CollapsibleSection } from "../visits/CollapsibleSection.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatClock } from "../../i18n/time.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { EXCEPTION_TYPES, type ExceptionType, type ScheduleException } from "./schedules-api.ts";

/**
 * One-off changes to a date: a closure, a holiday, or extra hours.
 *
 * ## The clinic-wide option is hidden, not disabled, for a doctor
 *
 * A DOCTOR holds `own` on `doctorSchedules.manage`, and the API answers **404** when they try to
 * create a clinic-wide exception — closing the clinic is an admin act. So the scope control only
 * appears when the user can actually use it. Rendering it disabled would invite the question "why
 * can't I?"; rendering it not at all matches what the server will accept.
 *
 * This is a display decision and nothing else. `permissions` from `/auth/me` is a hint (see
 * `permissions.ts`), the server is what enforces it, and a user who forges the request still gets
 * a 404.
 *
 * ## Whole day versus a window
 *
 * `BLOCKED` and `HOLIDAY` may be whole-day (both times null) or partial. `EXTRA_AVAILABILITY`
 * always needs a window — a null one is not "all day available", it is meaningless, and the
 * database refuses it. The form follows that rather than letting the user discover it from a 400.
 */

interface Props {
  exceptions: ScheduleException[];
  canManageClinicWide: boolean;
  onAdd: (input: {
    clinicWide: boolean;
    date: string;
    type: ExceptionType;
    startTime: string | null;
    endTime: string | null;
    reason: string | null;
  }) => Promise<void>;
  onRemove: (exceptionId: string) => Promise<void>;
  error: string | null;
  busy: boolean;
}

export function ExceptionList({ exceptions, canManageClinicWide, onAdd, onRemove, error, busy }: Props) {
  const { t, locale } = useLocale();

  const [date, setDate] = useState(() => clinicToday());
  const [type, setType] = useState<ExceptionType>("BLOCKED");
  const [clinicWide, setClinicWide] = useState(false);
  const [wholeDay, setWholeDay] = useState(true);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("13:00");
  const [reason, setReason] = useState("");
  const formStart = useRef<HTMLDivElement>(null);

  // EXTRA_AVAILABILITY cannot be whole-day: there is no working day for it to add to.
  const wholeDayAllowed = type !== "EXTRA_AVAILABILITY";
  const useWholeDay = wholeDayAllowed && wholeDay;

  const typeLabel = (value: ExceptionType): string =>
    t(`schedules.exceptions.type.${value}` as TranslationKey);

  async function submit(): Promise<void> {
    await onAdd({
      clinicWide,
      date,
      type,
      startTime: useWholeDay ? null : startTime,
      endTime: useWholeDay ? null : endTime,
      reason: reason.trim() === "" ? null : reason.trim(),
    });
    setReason("");
  }

  return (
    <CollapsibleSection id="schedule-unavailable" title={t("schedules.exceptions.title")} defaultOpen={exceptions.length > 0}>
      <p className="text-xs text-ink-muted">{t("schedules.exceptions.subtitle")}</p>
      {error !== null && (
        <p role="alert" className="mb-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      {exceptions.length === 0 ? (
        <EmptyState icon={CalendarOff} title={t("schedules.exceptions.empty")} message={t("schedules.exceptions.emptyHint")}
          action={<Button onClick={() => formStart.current?.querySelector("input")?.focus()} data-testid="exception-add-empty">{t("schedules.exceptions.addOne")}</Button>} />
      ) : (
        <div className="mb-5 overflow-hidden rounded-xl border border-border" data-testid="schedule-exceptions-table">
          <DataTable banded rowKey={(exception) => exception.id} caption={t("schedules.exceptions.title")} rows={exceptions} columns={[
            { key: "date", header: t("schedules.exceptions.date"), render: (exception) => <span className="numeric font-semibold">{exception.date}</span> },
            { key: "type", header: t("schedules.exceptions.type"), render: (exception) => (
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-surface-sunken px-2.5 py-0.5 text-xs font-semibold">{typeLabel(exception.type)}</span>
                {exception.doctorId === null && (
                  <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary">{t("schedules.exceptions.clinicWide")}</span>
                )}
              </span>
            ) },
            { key: "time", header: t("schedules.exceptions.time"), render: (exception) => (
              <span className="text-ink-muted">{exception.startTime === null
                ? t("schedules.exceptions.wholeDay")
                : `${formatClock(exception.startTime, locale)} – ${formatClock(exception.endTime ?? "", locale)}`}</span>
            ) },
            { key: "reason", header: t("schedules.exceptions.reason"), render: (exception) => <span className="text-ink-muted">{exception.reason ?? ""}</span> },
            { key: "remove", header: "", align: "end", render: (exception) => (
              <Button variant="ghost" size="sm" onClick={() => void onRemove(exception.id)}>{t("schedules.exceptions.remove")}</Button>
            ) },
          ]} />
        </div>
      )}

      <div className="border-t border-border pt-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40" ref={formStart}>
            <TextInput
              type="date"
              label={t("schedules.exceptions.date")}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </div>

          <div className="w-40">
            <Select
              label={t("schedules.exceptions.type")}
              value={type}
              onChange={(event) => setType(event.target.value as ExceptionType)}
              options={EXCEPTION_TYPES.map((value) => ({ value, label: typeLabel(value) }))}
            />
          </div>

          {canManageClinicWide && (
            <div className="w-40">
              <Select
                label={t("schedules.exceptions.scope")}
                value={clinicWide ? "clinic" : "doctor"}
                onChange={(event) => setClinicWide(event.target.value === "clinic")}
                options={[
                  { value: "doctor", label: t("schedules.exceptions.scope.doctor") },
                  { value: "clinic", label: t("schedules.exceptions.scope.clinic") },
                ]}
              />
            </div>
          )}

          {wholeDayAllowed && (
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input
                type="checkbox"
                checked={wholeDay}
                onChange={(event) => setWholeDay(event.target.checked)}
              />
              {t("schedules.exceptions.wholeDay")}
            </label>
          )}

          {!useWholeDay && (
            <>
              <div className="w-28">
                <TextInput
                  type="time"
                  label={t("schedules.weekly.from")}
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                />
              </div>
              <div className="w-28">
                <TextInput
                  type="time"
                  label={t("schedules.weekly.to")}
                  value={endTime}
                  onChange={(event) => setEndTime(event.target.value)}
                />
              </div>
            </>
          )}

          <div className="w-52">
            <TextInput
              label={t("schedules.exceptions.reason")}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>

          <Button size="sm" loading={busy} onClick={() => void submit()}>
            {t("schedules.exceptions.add")}
          </Button>
        </div>
      </div>
    </CollapsibleSection>
  );
}
