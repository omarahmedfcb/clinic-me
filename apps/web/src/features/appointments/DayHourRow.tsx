// One hour of the day drawer in the v2 schedule language: the time cell, then each booking as a person's row with a status pill,
// a dashed book-here row when a doctor has room, or a grey row when nothing can be booked. A move is a dialog, never a drag.
import { Avatar } from "../../design-system/Avatar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { StatusPill } from "../../design-system/StatusPill.tsx";
import { canReschedule, type AppointmentStatus } from "../../domain/appointment-status.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { DayBooking } from "./book-api.ts";
import type { HourRow } from "./DayDrawer.tsx";
import { PendingBadge } from "./PendingBadge.tsx";

export function DayHourRow({ row, fromMs, bookable, mayAct, nameOf, clinicTime, onNew, onMove }: {
  row: HourRow; fromMs: number; bookable: boolean; mayAct: boolean; nameOf: Map<string, string>;
  clinicTime: (ms: number) => string; onNew: (prefer: { doctorId: string; fromIso: string }) => void; onMove: (booking: DayBooking) => void;
}) {
  const { t } = useLocale();
  return (
    <li className="flex items-stretch gap-2" data-testid={`hour-${row.hour}`}>
      <span className="numeric w-14 shrink-0 pt-2.5 text-xs font-semibold text-ink-muted">{clinicTime(fromMs)}</span>
      <div className="min-w-0 flex-1">
        {row.bookings.length === 0 ? (
          bookable ? (
            <div className="flex min-h-11 items-center rounded-xl border border-dashed border-border-strong px-1">
              <Button size="sm" variant="ghost" fullWidth data-testid={`book-hour-${row.hour}`}
                onClick={() => onNew({ doctorId: row.freeDoctorIds[0] ?? "", fromIso: new Date(fromMs).toISOString() })}>
                {t("book.bookHere")}
              </Button>
            </div>
          ) : (
            <span className="block min-h-11 rounded-xl bg-surface-sunken/60" aria-hidden="true" />
          )
        ) : (
          <ul className="grid gap-2">
            {row.bookings.map((booking) => (
              <li key={booking.appointmentId} data-testid={`booking-${booking.appointmentId}`}
                className="flex min-h-14 flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2">
                <Avatar name={booking.patientName} src={null} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block wrap-break-word text-sm font-semibold text-ink">
                    <span className="numeric me-2 text-xs font-normal text-ink-muted">{clinicTime(Date.parse(booking.startsAt))}</span>
                    {booking.patientName}
                  </span>
                  <span className="block wrap-break-word text-xs text-ink-muted">{nameOf.get(booking.doctorId) ?? booking.doctorName}</span>
                </span>
                <span className="flex flex-wrap items-center justify-end gap-2">
                  {booking.pendingApproval === true && <PendingBadge forDoctor={false} />}
                  <StatusPill status={booking.status as AppointmentStatus} />
                  {mayAct && canReschedule(booking.status as AppointmentStatus) && (
                    <Button size="sm" variant="secondary" data-testid={`move-${booking.appointmentId}`} onClick={() => onMove(booking)}>
                      {t("book.move")}
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}
