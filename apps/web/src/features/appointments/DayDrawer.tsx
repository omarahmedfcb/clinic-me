// The day a month cell opens: an hour spine with each booking in its slot — Phase 5 PR 13, amended.
// Hours and free time come from `describeDay()`, so this panel and the booking flow cannot disagree.

import { useEffect, useState } from "react";
import { CalendarDays, CalendarPlus } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { EmptyState } from "../../design-system/display.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { timeFormatter } from "../../i18n/time.ts";
import { clinicOffsetMinutes } from "../../lib/clinic-clock.ts";
import {
  loadDay as loadDayTimeline,
  type DayDescription,
} from "../day-view/day-view-api.ts";
import type { DayBooking } from "./book-api.ts";
import { BusyElsewhereList } from "./BusyElsewhereList.tsx";
import { DayHourRow } from "./DayHourRow.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

interface Span {
  fromMs: number;
  toMs: number;
}

/** An hour of the clinic's own day: what is booked in it, and which doctors have room left. */
export interface HourRow {
  hour: number;
  bookings: DayBooking[];
  freeDoctorIds: string[];
}

const HOUR_MS = 3_600_000;

const spans = (windows: { start: string; end: string }[]): Span[] =>
  windows.map((window) => ({
    fromMs: Date.parse(window.start),
    toMs: Date.parse(window.end),
  }));

const overlaps = (span: Span, fromMs: number, toMs: number): boolean =>
  span.fromMs < toMs && span.toMs > fromMs;

/**
 * The hour rows of one day, from the doctors' working windows outwards.
 *
 * Pure and exported so `DayDrawer.spec.tsx` can check the spine without a fetch: the arithmetic is
 * where a timeline goes wrong, and it needs no browser to be checked.
 */
export function hourRows(
  midnightMs: number,
  days: { doctorId: string; day: DayDescription }[],
  bookings: DayBooking[],
): HourRow[] {
  const hourOf = (ms: number): number =>
    Math.floor((ms - midnightMs) / HOUR_MS);

  const hours: number[] = [];
  for (const { day } of days) {
    for (const window of spans(day.working)) {
      // The end is exclusive: a session ending at 17:00 does not occupy the 17:00 row.
      for (
        let hour = hourOf(window.fromMs);
        hour <= hourOf(window.toMs - 1);
        hour += 1
      )
        hours.push(hour);
    }
  }
  for (const booking of bookings)
    hours.push(hourOf(Date.parse(booking.startsAt)));
  if (hours.length === 0) return [];

  const first = Math.min(...hours);
  const last = Math.max(...hours);

  const rows: HourRow[] = [];
  for (let hour = first; hour <= last; hour += 1) {
    const fromMs = midnightMs + hour * HOUR_MS;
    const toMs = fromMs + HOUR_MS;
    rows.push({
      hour,
      bookings: bookings.filter((booking) => {
        const at = Date.parse(booking.startsAt);
        return at >= fromMs && at < toMs;
      }),
      freeDoctorIds: days
        .filter(({ day }) =>
          spans(day.free).some((span) => overlaps(span, fromMs, toMs)),
        )
        .map(({ doctorId }) => doctorId),
    });
  }
  return rows;
}

/**
 * Clinic-local midnight for a date, from the offset the server reported.
 *
 * Never a timezone literal and never the browser's zone: `describeDay()` resolved the day in the
 * tenant's zone and returns the offset it used, so the spine is labelled with the clinic's hours.
 * On a day no doctor works, the clinic's display zone supplies the offset (clinic-clock.ts), never the browser's.
 */
export function midnightFor(
  date: string,
  days: { day: DayDescription }[],
  bookings: DayBooking[],
): number {
  const utcMidnight = Date.parse(`${date}T00:00:00Z`);
  const reported = days
    .flatMap(({ day }) => day.working)
    .at(0)?.utcOffsetMinutes;
  if (reported !== undefined) return utcMidnight - reported * 60_000;

  const at = bookings.at(0)?.startsAt ?? `${date}T12:00:00Z`;
  return utcMidnight - clinicOffsetMinutes(at) * 60_000;
}

export function DayDrawer({
  authFetch,
  date,
  bookings,
  doctors,
  doctorId,
  readOnly,
  now,
  onClose,
  onNew,
  onMove,
}: {
  authFetch: AuthFetch;
  date: string;
  bookings: DayBooking[];
  doctors: { id: string; name: string }[];
  /** The filter in force: one doctor, or `""` for the whole clinic. */
  doctorId: string;
  readOnly: boolean;
  /** The reference instant, passed in rather than read: it decides whether this day is behind us. */
  now: Date;
  onClose: () => void;
  /** Book: from a free hour, with the doctor who has room and the instant it starts, or plain. */
  onNew: (prefer?: { doctorId: string; fromIso: string }) => void;
  onMove: (booking: DayBooking) => void;
}) {
  const { t, locale } = useLocale();
  // Null until the spine is known. Drawing the bookings first and the working hours a moment later
  // rebuilds every row under the reader's cursor, which loses the click they were making.
  const [days, setDays] = useState<
    { doctorId: string; day: DayDescription }[] | null
  >(null);

  const inScope =
    doctorId === ""
      ? doctors
      : doctors.filter((doctor) => doctor.id === doctorId);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const loaded = await Promise.all(
        inScope.map(async (doctor) => {
          try {
            return {
              doctorId: doctor.id,
              day: await loadDayTimeline(authFetch, doctor.id, date),
            };
          } catch {
            // A doctor whose day cannot be read is left out of the spine rather than failing the
            // panel: the bookings are already in hand and are what the reader came for.
            return null;
          }
        }),
      );
      if (!cancelled) setDays(loaded.filter((entry) => entry !== null));
    })();
    return () => {
      cancelled = true;
    };
  }, [authFetch, date, doctorId, doctors.length]);

  const midnightMs = midnightFor(date, days ?? [], bookings);
  /**
   * **A day that is wholly behind us offers nothing to book or move.**
   *
   * Whole days, in the clinic's own time: midnight of the *next* day has to have passed, so today
   * keeps its controls until it ends. The API refuses a past slot exactly (`PAST_SLOT`) — this is
   * the coarser screen rule the founder asked for, not a restatement of it.
   */
  const past = midnightMs + 24 * HOUR_MS <= now.getTime();
  /** Booking and moving are offered when the day is still ahead and the reader may act at all. */
  const mayAct = !readOnly && !past;
  const rows = days === null ? [] : hourRows(midnightMs, days, bookings);
  const nameOf = new Map(doctors.map((doctor) => [doctor.id, doctor.name]));

  const clock = timeFormatter(locale, { timeZone: "UTC" });
  /** Time since clinic midnight, laid back onto the UTC day and formatted there: the clinic's clock. */
  const clinicTime = (ms: number): string =>
    clock.format(new Date(Date.parse(`${date}T00:00:00Z`) + (ms - midnightMs)));

  return (
    <Drawer
      open
      title={date}
      onOpenChange={(open) => (open ? undefined : onClose())}
      footer={
        mayAct ? (
          <Button size="sm" data-testid="new-booking" icon={<CalendarPlus size={16} aria-hidden="true" />} onClick={() => onNew()}>
            {t("book.newBooking")}
          </Button>
        ) : undefined
      }
    >
      {readOnly && (
        <p className="mb-3 rounded-lg bg-surface-sunken px-3 py-2 text-xs text-ink-muted" data-testid="book-read-only">
          {t("book.readOnly")}
        </p>
      )}

      {/* Said, not left to be inferred from absent buttons: a reader who came to move something
          should learn why they cannot rather than hunt for the control. */}
      {past && !readOnly && (
        <p className="mb-3 rounded-lg bg-surface-sunken px-3 py-2 text-xs text-ink-muted" data-testid="book-past-day">
          {t("book.pastDay")}
        </p>
      )}

      {days === null ? (
        <p className="text-sm text-ink-muted" data-testid="day-loading">
          {t("common.loading")}
        </p>
      ) : rows.length === 0 ? (
        <div data-testid="day-empty">
          <EmptyState icon={CalendarDays} title={date} message={t("book.noBookings")} />
        </div>
      ) : (
        <ol className="grid gap-2" data-testid="day-timeline">
          {rows.map((row) => (
            <DayHourRow key={row.hour} row={row} fromMs={midnightMs + row.hour * HOUR_MS} mayAct={mayAct}
              bookable={mayAct && row.freeDoctorIds.length > 0} nameOf={nameOf} clinicTime={clinicTime} onNew={onNew} onMove={onMove} />
          ))}
        </ol>
      )}
      {days !== null && <BusyElsewhereList days={days} nameOf={nameOf} clinicTime={(iso) => clinicTime(Date.parse(iso))} />}
    </Drawer>
  );
}
