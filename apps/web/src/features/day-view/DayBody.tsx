import { Building2, CalendarOff, ListChecks } from "lucide-react";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { StatusPill } from "../../design-system/StatusPill.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TimeFormatter } from "../../i18n/time.ts";
import type { DayDescription } from "./day-view-api.ts";
import { DayTimeline } from "./DayTimeline.tsx";
import { PendingBadge } from "../appointments/PendingBadge.tsx";

export function DayBody({
  day,
  clock,
  calendarDay,
  onOpenAppointment,
}: {
  day: DayDescription;
  clock: TimeFormatter;
  calendarDay: TimeFormatter;
  /** Opens the detail panel. Owned by the page, because the panel outlives this body. */
  onOpenAppointment: (appointmentId: string) => void;
}) {
  const { t } = useLocale();

  /*
    The two empty states, and the reason they are two.

    A doctor who does not work today and a doctor booked solid both have no free time. Collapsing
    them into "no availability" would tell a receptionist to stop booking when the real answer is
    that nobody has set the day up yet.
  */
  if (day.working.length === 0) {
    return (
      <Card>
        <EmptyState icon={CalendarOff} title={t("day.notWorking.title")} message={t("day.notWorking.body")} />
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {day.fullyBooked && (
        <div className="rounded-card border border-amber/30 bg-amber-soft px-card-x py-3 shadow-card">
          <p className="text-sm font-medium text-warning">
            {t("day.fullyBooked.title")}
          </p>
          <p className="text-xs text-warning">{t("day.fullyBooked.body")}</p>
        </div>
      )}

      <DayTimeline
        day={day}
        clock={clock}
        calendarDay={calendarDay}
        onOpenAppointment={onOpenAppointment}
      />

      {(day.busyElsewhere ?? []).length > 0 && (
        <Card title={t("day.busyElsewhere")} icon={Building2} order={1}>
          <ul className="flex flex-col gap-2" data-testid="busy-elsewhere-list">
            {(day.busyElsewhere ?? []).map((block) => (
              <li key={block.start} className="flex items-center gap-3 rounded-lg border border-dashed border-border px-3 py-2 text-sm text-ink-muted">
                <span className="font-medium">{clock.format(new Date(block.start))}</span>
                <span>– {clock.format(new Date(block.end))}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {day.busy.length > 0 && (
        <Card title={t("day.list.title")} icon={ListChecks} order={2}>
          <ul className="flex flex-col gap-2">
            {day.busy.map((block) => (
              <li
                key={block.appointmentId}
                className="flex min-h-14 flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2 text-sm"
              >
                <span className="numeric font-semibold">
                  {clock.format(new Date(block.start))}
                </span>
                <span className="text-ink-muted">
                  – {clock.format(new Date(block.end))}
                </span>
                {/*
                  The same ruling as the timeline, in its badge form. The bar above answers "how
                  full is the day"; this answers "where is each patient in the visit", which is a
                  question about one row and needs the word as well as the colour.
                */}
                <span className="ms-auto flex items-center gap-2">
                  {block.pendingApproval === true && <PendingBadge forDoctor={false} />}
                  <StatusPill status={block.status} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
