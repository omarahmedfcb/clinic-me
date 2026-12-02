// One doctor's day, interactive: the doctor control (a label for a doctor, a picker for everyone else), the date and previous/today/next,
// DayBody's timeline and its empty states, and the detail panel a tap opens. Shared by /day and the home, through the one day-view hook.
import { Button } from "../../design-system/Button.tsx";
import { CalendarX } from "lucide-react";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { timeFormatter, type TimeFormatter } from "../../i18n/time.ts";
import { clinicDate, clinicToday } from "../../lib/clinic-clock.ts";
import { DISPLAY_TIME_ZONE } from "../../lib/clinic-time-zone.ts";
import { AppointmentDetailPanel } from "../appointment-detail/AppointmentDetailPanel.tsx";
import { isDoctorRole } from "../auth/own-doctor.ts";
import { DayBody } from "./DayBody.tsx";
import { addDays } from "./day-dates.ts";
import { DayKpis } from "./DayKpis.tsx";
import { summariseDay } from "./day-kpis.ts";
import { useDayView } from "./use-day-view.ts";

export function DayTimelineSection({ withKpis = false, pinOwn = false }: { withKpis?: boolean; pinOwn?: boolean }) {
  const { t, locale } = useLocale();
  const { me, doctors, doctorId, setDoctorId, date, setDate, day, loading, failed, openId, setOpenId, ownDoctorLabel, refresh } = useDayView(pinOwn);
  const timeZone = DISPLAY_TIME_ZONE;
  const clock = timeFormatter(locale, { timeZone });
  const calendarDay: TimeFormatter = { format: (at) => clinicDate(at, timeZone) };

  if (loading && doctors === null) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }

  if (doctors !== null && doctors.length === 0) {
    return <EmptyState title={t("day.noDoctors")} message={t("day.noDoctors")} />;
  }

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="day-timeline-section">
      <div className="flex flex-wrap items-end gap-3 rounded-card bg-surface-raised px-card-x py-card-y shadow-card print:hidden" data-testid="day-controls">
        <div className="w-full max-w-72">
          {isDoctorRole(me) || pinOwn ? (
            <div data-testid="day-own-doctor">
              <span className="block text-sm font-medium text-ink-muted">{t("day.doctor")}</span>
              <p className="mt-1 text-sm">{ownDoctorLabel ?? "—"}</p>
            </div>
          ) : (
            <Select
              label={t("day.doctor")}
              value={doctorId ?? ""}
              data-testid="day-doctor-select"
              onChange={(event) => setDoctorId(event.target.value)}
              options={(doctors ?? []).map((d) => ({ value: d.id, label: `${d.title} ${d.fullName} — ${d.specialty}` }))}
            />
          )}
        </div>

        <div className="w-44">
          <TextInput type="date" label={t("day.date")} value={date} onChange={(event) => setDate(event.target.value)} />
        </div>

        <div className="flex items-center gap-2 pb-2">
          <Button variant="secondary" size="sm" onClick={() => setDate((d) => addDays(d, -1))}>{t("day.prev")}</Button>
          <Button variant="secondary" size="sm" onClick={() => setDate(clinicToday())}>{t("day.today")}</Button>
          <Button variant="secondary" size="sm" onClick={() => setDate((d) => addDays(d, 1))}>{t("day.next")}</Button>
        </div>
      </div>

      {loading && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}

      {!loading && failed && (
        <Card>
          <EmptyState icon={CalendarX} title={t("day.loadFailed")} message={t("day.loadFailed")}
            action={doctorId === null ? undefined : <Button onClick={() => void refresh(doctorId, date)}>{t("queue.retry")}</Button>} />
        </Card>
      )}

      {!loading && !failed && day !== null && (
        <>
          {withKpis && <DayKpis summary={summariseDay(day.busy, new Date())} />}
          <DayBody day={day} clock={clock} calendarDay={calendarDay} onOpenAppointment={setOpenId} />
        </>
      )}

      <AppointmentDetailPanel
        appointmentId={openId}
        onClose={() => setOpenId(null)}
        onChanged={() => {
          if (doctorId !== null) void refresh(doctorId, date);
        }}
      />
    </div>
  );
}
