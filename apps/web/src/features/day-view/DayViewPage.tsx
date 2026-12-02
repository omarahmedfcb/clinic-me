import { CalendarDays } from "lucide-react";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { DayTimelineSection } from "./DayTimelineSection.tsx";

/**
 * Reception's calendar: one doctor, one day.
 *
 * ## It renders `describeDay()`, and computes nothing
 *
 * Every band on this screen comes from the server's `working`, `busy` and `free` arrays. The
 * screen decides where to draw them and nothing else. If the calendar worked availability out by
 * its own route it could disagree with the booking endpoint, and a receptionist looking at a gap
 * the booking flow refuses has no way to tell which is lying.
 *
 * ## The timeline is scaled to the session, not to the day
 *
 * A 0–24 axis would be mostly empty for a clinic working four hours, and — the case that matters —
 * would have to **split a session that crosses midnight across two dates**, which is exactly what
 * PHASE-2.md Q8 exists to prevent. The Thursday night clinic running 22:00 to 02:00 is one
 * session that began on Thursday, so it must read as one continuous band on Thursday.
 *
 * So the axis runs from the earliest working start to the latest working end, whatever calendar
 * dates those fall on. A cross-midnight session is then simply a long band, and the note under it
 * says the hours run past midnight.
 *
 * ## Fully booked is not the same as not working
 *
 * `describeDay()` returns `fullyBooked` precisely because an empty free list erases that
 * distinction, and the two mean opposite things to a receptionist: one is a doctor to stop booking
 * into, the other is a day that was never set up. They get different empty states.
 *
 * The controls, timeline and detail panel are `DayTimelineSection`, which the home embeds too (founder's note on #290).
 */
export function DayViewPage() {
  const { t } = useLocale();
  return (
    <div className="flex flex-col gap-4">
      <PageHeader level={1} icon={CalendarDays} title={t("day.title")} subtitle={t("day.subtitle")} />
      <DayTimelineSection withKpis />
    </div>
  );
}
