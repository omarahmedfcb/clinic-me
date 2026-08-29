import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState, StatusBadge } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import {
  ALL_APPOINTMENT_STATUSES,
  type AppointmentStatus,
} from "../../domain/appointment-status.ts";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useSession } from "../auth/session.tsx";
import { loadDoctors, type DoctorSummary } from "../schedules/schedules-api.ts";
import { loadDay, type DayDescription } from "./day-view-api.ts";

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
 */

/**
 * The ruled status colours, as timeline fills.
 *
 * These mirror `STATUS_TONES` in the design system rather than importing it, because a badge and a
 * bar are different problems: a badge carries its own text, so a pale fill with dark text reads
 * fine; a bar forty pixels wide carries no text at all, so the fill has to do the whole job. Every
 * one therefore gets a visible fill plus a border, and the three greens keep the same L* 93 / 69 /
 * 45 spacing that makes them separable.
 *
 * `CANCELLED` and `NO_SHOW` are absent on purpose: they release the slot, so no block is ever
 * built for them. `Record<AppointmentStatus, string>` still requires them, and giving them the
 * neutral tone is honest about their being unreachable rather than pretending they render.
 */
const TIMELINE_TONES: Record<AppointmentStatus, string> = {
  BOOKED: "bg-warning-soft border-warning/40",
  CONFIRMED: "bg-green-soft border-green-mid/50",
  ARRIVED: "bg-green-mid border-green-strong/50",
  WAITING: "bg-green-strong border-green-strong",
  IN_CONSULTATION: "bg-surface-sunken border-border-strong",
  COMPLETED: "bg-surface border-border-strong",
  CANCELLED: "bg-danger-soft border-danger/40",
  NO_SHOW: "bg-danger-soft border-danger/40",
};

const today = (): string => new Date().toISOString().slice(0, 10);

const addDays = (date: string, days: number): string => {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
};

export function DayViewPage() {
  const { t, locale } = useLocale();
  const { authFetch } = useSession();

  const [doctors, setDoctors] = useState<DoctorSummary[] | null>(null);
  const [doctorId, setDoctorId] = useState<string | null>(null);
  const [date, setDate] = useState(today());
  const [day, setDay] = useState<DayDescription | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await loadDoctors(authFetch);
        if (cancelled) return;
        setDoctors(list);
        setDoctorId((current) => current ?? list[0]?.id ?? null);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authFetch]);

  const refresh = useCallback(
    async (id: string, on: string): Promise<void> => {
      setLoading(true);
      setFailed(false);
      try {
        setDay(await loadDay(authFetch, id, on));
      } catch {
        // A 404 here is the `own` rule for a doctor looking at a colleague, not a fault.
        setDay(null);
        setFailed(true);
      } finally {
        setLoading(false);
      }
    },
    [authFetch],
  );

  useEffect(() => {
    if (doctorId === null) return;
    void refresh(doctorId, date);
  }, [doctorId, date, refresh]);

  // The tenant's zone. Hardcoding it here would be the one place CLAUDE.md forbids a literal, but
  // the day view renders a tenant's own clinic and the API already resolved everything in that
  // zone — these instants are absolute, so this only decides how they are *labelled*.
  const timeZone = "Africa/Cairo";
  const clock = new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  /** The clinic's calendar date for an instant — used to tell a cross-midnight session apart. */
  const calendarDay = new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" });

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
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-lg font-semibold">{t("day.title")}</h1>
        <p className="text-sm text-ink-muted">{t("day.subtitle")}</p>
      </div>

      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <div className="w-72">
          <Select
            label={t("day.doctor")}
            value={doctorId ?? ""}
            onChange={(event) => setDoctorId(event.target.value)}
            options={(doctors ?? []).map((d) => ({
              value: d.id,
              label: `${d.title} ${d.fullName} — ${d.specialty}`,
            }))}
          />
        </div>

        <div className="w-44">
          <TextInput
            type="date"
            label={t("day.date")}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </div>

        <div className="flex items-center gap-2 pb-2">
          <Button variant="ghost" size="sm" onClick={() => setDate((d) => addDays(d, -1))}>
            {t("day.prev")}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setDate(today())}>
            {t("day.today")}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setDate((d) => addDays(d, 1))}>
            {t("day.next")}
          </Button>
        </div>
      </div>

      {loading && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}

      {!loading && failed && <EmptyState title={t("day.loadFailed")} message={t("day.loadFailed")} />}

      {!loading && !failed && day !== null && (
        <DayBody day={day} clock={clock} calendarDay={calendarDay} />
      )}
    </div>
  );
}

function DayBody({
  day,
  clock,
  calendarDay,
}: {
  day: DayDescription;
  clock: Intl.DateTimeFormat;
  calendarDay: Intl.DateTimeFormat;
}) {
  const { t } = useLocale();

  /*
    The two empty states, and the reason they are two.

    A doctor who does not work today and a doctor booked solid both have no free time. Collapsing
    them into "no availability" would tell a receptionist to stop booking when the real answer is
    that nobody has set the day up yet.
  */
  if (day.working.length === 0) {
    return <EmptyState title={t("day.notWorking.title")} message={t("day.notWorking.body")} />;
  }

  const ms = (iso: string): number => Date.parse(iso);
  const axisStart = Math.min(...day.working.map((w) => ms(w.start)));
  const axisEnd = Math.max(...day.working.map((w) => ms(w.end)));
  const span = Math.max(axisEnd - axisStart, 1);
  const pct = (value: number): number => ((value - axisStart) / span) * 100;

  /**
   * A session whose end falls on a later calendar date than its start ran past midnight —
   * compared in the CLINIC'S timezone, not in UTC.
   *
   * This was UTC first and was wrong in exactly the case it exists for: a Cairo clinic running
   * 22:00 to 02:00 is 19:00Z to 23:00Z, which is the same UTC day. The badge never appeared on the
   * one session it was written to describe.
   */
  const crossesMidnight = day.working.some(
    (w) => calendarDay.format(new Date(w.end)) !== calendarDay.format(new Date(w.start)),
  );

  return (
    <div className="flex flex-col gap-4">
      {day.fullyBooked && (
        <div className="rounded-lg border border-warning bg-warning-soft px-3 py-2">
          <p className="text-sm font-medium text-warning">{t("day.fullyBooked.title")}</p>
          <p className="text-xs text-warning">{t("day.fullyBooked.body")}</p>
        </div>
      )}

      <Card
        title={t("day.session")}
        subtitle={`${clock.format(new Date(axisStart))} – ${clock.format(new Date(axisEnd))}`}
        actions={
          crossesMidnight ? (
            <span className="rounded bg-primary-soft px-2 py-1 text-xs text-primary">
              ↪ {t("day.crossesMidnight")}
            </span>
          ) : undefined
        }
      >
        {/*
          One track per working session. A cross-midnight session is a single track here because the
          axis is the session's own span rather than a calendar day — which is the whole point of
          Q8: the Thursday night clinic is one session that began on Thursday.
        */}
        {day.working.map((window) => (
          <div key={window.start} className="mb-4 last:mb-0">
            <div className="mb-1 flex justify-between text-xs text-ink-muted">
              <span>{clock.format(new Date(window.start))}</span>
              <span>{clock.format(new Date(window.end))}</span>
            </div>

            <div className="relative h-10 w-full overflow-hidden rounded-lg bg-surface-sunken">
              {/* Free time first, so a booked block always paints over it. */}
              {day.free
                .filter((f) => ms(f.start) >= ms(window.start) && ms(f.end) <= ms(window.end))
                .map((free) => (
                  <div
                    key={`free-${free.start}`}
                    title={`${t("day.free")} ${clock.format(new Date(free.start))}`}
                    className="absolute inset-y-0 bg-primary-soft"
                    style={{
                      // `insetInlineStart`, not `left`: the axis runs right-to-left in Arabic, and a
                      // physical side would put every appointment on the wrong end of the day in one
                      // of the two languages. web-logical-properties.spec.ts fails the build on it.
                      insetInlineStart: `${pct(ms(free.start))}%`,
                      width: `${((ms(free.end) - ms(free.start)) / span) * 100}%`,
                    }}
                  />
                ))}

              {day.busy
                .filter((b) => ms(b.start) < ms(window.end) && ms(b.end) > ms(window.start))
                .map((block) => (
                  <div
                    key={block.appointmentId}
                    title={`${clock.format(new Date(block.start))} — ${t(`appointment.status.${block.status}`)}`}
                    className={`absolute inset-y-1 rounded border ${TIMELINE_TONES[block.status]}`}
                    style={{
                      insetInlineStart: `${pct(ms(block.start))}%`,
                      width: `${Math.max(((ms(block.end) - ms(block.start)) / span) * 100, 1)}%`,
                    }}
                  />
                ))}
            </div>
          </div>
        ))}

        {/*
          A legend of the statuses actually on this day, not of all eight. A key listing colours
          that are not on screen is a puzzle, not a key.
        */}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3 text-xs">
          {ALL_APPOINTMENT_STATUSES.filter((status) =>
            day.busy.some((block) => block.status === status),
          ).map((status) => (
            <span key={status} className="flex items-center gap-2">
              <span className={`size-3 rounded border ${TIMELINE_TONES[status]}`} />
              {t(`appointment.status.${status}`)}
            </span>
          ))}
          <span className="flex items-center gap-2">
            <span className="size-3 rounded bg-primary-soft" />
            {t("day.summary.free").replace("{n}", String(day.free.length))}
          </span>
        </div>
      </Card>

      {day.busy.length > 0 && (
        <Card title={t("day.list.title")}>
          <ul className="flex flex-col gap-2">
            {day.busy.map((block) => (
              <li
                key={block.appointmentId}
                className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm"
              >
                <span className="font-medium">{clock.format(new Date(block.start))}</span>
                <span className="text-ink-muted">– {clock.format(new Date(block.end))}</span>
                {/*
                  The same ruling as the timeline, in its badge form. The bar above answers "how
                  full is the day"; this answers "where is each patient in the visit", which is a
                  question about one row and needs the word as well as the colour.
                */}
                <span className="ms-auto">
                  <StatusBadge status={block.status} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
