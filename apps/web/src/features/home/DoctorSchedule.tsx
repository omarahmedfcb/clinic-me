// DESIGN-SYSTEM.md v2 §5: the doctor's «جدول اليوم» as time-cell rows, from the day view's own description (one data path, one
// "today"): each booking a row card that opens the appointment, free time with «حجز موعد» for whoever may book, breaks in grey.
import { useEffect, useState, type ReactNode } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Coffee, CalendarPlus, Users } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { RowCard } from "../../design-system/RowCard.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { StatusPill } from "../../design-system/StatusPill.tsx";
import type { AppointmentStatus } from "../../domain/appointment-status.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDate, timeFormatter } from "../../i18n/time.ts";
import { DISPLAY_TIME_ZONE } from "../../lib/clinic-time-zone.ts";
import { cx } from "../../lib/cx.ts";
import { AppointmentDetailPanel } from "../appointment-detail/AppointmentDetailPanel.tsx";
import { loadDay, type DayBooking } from "../appointments/book-api.ts";
import { useSession } from "../auth/session.tsx";
import { addDays } from "../day-view/day-dates.ts";
import { useDayView } from "../day-view/use-day-view.ts";
import { scheduleRows, settle } from "./home-api.ts";

const DATE_LABEL: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" };

function TimeCell({ children }: { children: ReactNode }) {
  return <span className="numeric flex w-20 shrink-0 items-center justify-center rounded-xl bg-surface-sunken text-sm font-semibold text-ink">{children}</span>;
}

export function DoctorSchedule({ pinOwn, waiting, onNavigate }: { pinOwn: boolean; waiting: number | null; onNavigate: (path: string) => void }) {
  const { t, locale } = useLocale();
  const { me, doctorId, date, setDate, day, loading, failed, openId, setOpenId, ownDoctorLabel, refresh } = useDayView(pinOwn);
  const { authFetch } = useSession();
  const [bookings, setBookings] = useState<DayBooking[]>([]);
  const clock = timeFormatter(locale, { timeZone: DISPLAY_TIME_ZONE });
  const canBook = (me.permissions["appointments.write"] ?? "none") !== "none";

  useEffect(() => {
    if (doctorId === null) return;
    let cancelled = false;
    void settle(() => loadDay(authFetch, date, pinOwn ? doctorId : "")).then((rows) => { if (!cancelled) setBookings(rows ?? []); });
    return () => { cancelled = true; };
  }, [authFetch, doctorId, date, pinOwn]);

  const hours = day === null || day.working.length === 0 ? null
    : t("home.schedule.hours").replace("{from}", clock.format(day.working[0]!.start)).replace("{to}", clock.format(day.working.at(-1)!.end));
  const nav = (
    <div className="flex items-center gap-2">
      <Button variant="secondary" size="sm" aria-label={t("day.prev")} onClick={() => setDate((d) => addDays(d, -1))}><ChevronRight size={16} aria-hidden="true" className="ltr:rotate-180" /></Button>
      <span className="numeric rounded-lg border border-border px-3 py-1.5 text-sm text-ink" data-testid="home-schedule-date">{formatDate(`${date}T12:00:00Z`, locale, DATE_LABEL)}</span>
      <Button variant="secondary" size="sm" aria-label={t("day.next")} onClick={() => setDate((d) => addDays(d, 1))}><ChevronLeft size={16} aria-hidden="true" className="ltr:rotate-180" /></Button>
    </div>
  );

  return (
    <Card title={t("home.timeline")} subtitle={hours ?? undefined} icon={CalendarDays} actions={nav} order={3} testId="home-timeline">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-ink-muted" data-testid="day-own-doctor">{ownDoctorLabel ?? "—"}</p>
          {waiting !== null && waiting > 0 && (
            <span className="ms-auto inline-flex items-center gap-1.5 rounded-full bg-amber-soft px-3 py-1 text-xs font-semibold text-amber-ink" data-testid="home-schedule-waiting">
              <Users size={14} aria-hidden="true" />{t("home.schedule.waiting").replace("{n}", String(waiting))}
            </span>
          )}
        </div>
        {loading ? <div className="flex justify-center py-10"><Spinner /></div>
          : failed || day === null ? <EmptyState title={t("day.loadFailed")} message={t("day.loadFailed")} />
          : day.working.length === 0 ? <EmptyState icon={CalendarDays} title={t("home.schedule.offDay")} message={t("home.emptyDay")} />
          : (
            <ol className="flex flex-col gap-2" data-testid="home-schedule-rows">
              {scheduleRows(day, bookings).map((row) => (
                <li key={`${row.kind}-${row.start}`} className="flex items-stretch gap-2" data-kind={row.kind}>
                  <TimeCell>{clock.format(row.start)}</TimeCell>
                  {row.kind === "booking" ? (
                    <div className="min-w-0 flex-1">
                      <RowCard name={row.patientName} accent={row.status === "WAITING" || row.status === "ARRIVED"} onOpen={() => setOpenId(row.appointmentId)}
                        trailing={<StatusPill status={row.status as AppointmentStatus} />} />
                    </div>
                  ) : (
                    <div className={cx("flex min-h-14 flex-1 items-center gap-3 rounded-xl px-3 py-2 text-sm",
                      row.kind === "free" ? "border border-dashed border-primary/50 bg-primary-soft/40" : "bg-surface-sunken text-ink-muted")}>
                      {row.kind === "free" ? <CalendarPlus size={20} aria-hidden="true" className="text-primary" /> : <Coffee size={20} aria-hidden="true" />}
                      <span className="flex-1 font-semibold">{t(row.kind === "free" ? "home.schedule.free" : "day.unavailable")}</span>
                      {row.kind === "free" && canBook && (
                        <Button size="sm" variant="secondary" data-testid="home-schedule-book" onClick={() => onNavigate("/appointments")}>{t("home.book")}</Button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
      </div>
      <AppointmentDetailPanel appointmentId={openId} onClose={() => setOpenId(null)} onChanged={() => { if (doctorId !== null) void refresh(doctorId, date); }} />
    </Card>
  );
}
