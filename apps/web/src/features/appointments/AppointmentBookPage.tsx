// «المواعيد» — the appointment book. Phase 5 PR 13.
// A month of counts; a day opens its bookings, where a booking is made or moved through a dialog.

import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { Select } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { useSession } from "../auth/session.tsx";
import { MonthGrid } from "./MonthGrid.tsx";
import { SlotDialog } from "./SlotDialog.tsx";
import { loadDay, loadMonth, type DayBooking, type MonthBook } from "./book-api.ts";

/** `YYYY-MM` for the month containing an instant, in the reader's own clock. */
function monthOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonth(month: string, by: number): string {
  const [year, index] = month.split("-").map(Number) as [number, number];
  const shifted = new Date(Date.UTC(year, index - 1 + by, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function AppointmentBookPage({ today = new Date() }: { today?: Date } = {}) {
  const { t, locale } = useLocale();
  const { authFetch } = useSession();

  // The month this opens on takes its reference instant as a parameter rather than reading the
  // clock, which is the rule CLAUDE.md states for anything whose output is checked against an
  // expectation — here it is what lets the screen be tested on a fixed month.
  const [month, setMonth] = useState(() => monthOf(today));
  const [doctorId, setDoctorId] = useState("");
  const [book, setBook] = useState<MonthBook | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [bookings, setBookings] = useState<DayBooking[]>([]);
  /** Null when closed; a booking to move, or `"NEW"` to make one on the selected day. */
  const [dialog, setDialog] = useState<DayBooking | "NEW" | null>(null);

  const refreshMonth = useCallback(async () => {
    setBook(await loadMonth(authFetch, month, doctorId === "" ? undefined : doctorId));
  }, [authFetch, month, doctorId]);

  useEffect(() => {
    void refreshMonth();
  }, [refreshMonth]);

  const refreshDay = useCallback(async () => {
    if (selected === null) {
      setBookings([]);
      return;
    }
    setBookings(await loadDay(authFetch, selected, doctorId));
  }, [authFetch, selected, doctorId]);

  useEffect(() => {
    void refreshDay();
  }, [refreshDay]);

  const readOnly = book?.readOnly !== false;
  const time = (iso: string): string =>
    new Date(iso).toLocaleTimeString(locale === "ar" ? "ar-EG" : "en-EG", {
      hour: "2-digit",
      minute: "2-digit",
      numberingSystem: "latn",
    });

  return (
    <main className="mx-auto max-w-5xl" data-testid="appointment-book">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold text-ink">{t("book.title")}</h1>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" data-testid="prev-month" onClick={() => setMonth(shiftMonth(month, -1))}>
            {t("book.previous")}
          </Button>
          <span className="numeric text-sm text-ink" data-testid="current-month">
            {month}
          </span>
          <Button size="sm" variant="ghost" data-testid="next-month" onClick={() => setMonth(shiftMonth(month, 1))}>
            {t("book.next")}
          </Button>
        </div>
      </div>

      {/* One doctor or all of them. A doctor sees only themselves, so the picker has one option and
          changes nothing — it is left in place rather than hidden, so the screen reads the same. */}
      <div className="mb-3 max-w-xs">
        <Select
          label={t("book.doctor")}
          value={doctorId}
          placeholder={t("book.allDoctors")}
          options={(book?.doctors ?? []).map((doctor) => ({ value: doctor.id, label: doctor.name }))}
          data-testid="doctor-filter"
          onChange={(event) => setDoctorId(event.target.value)}
        />
      </div>

      <Card>
        <MonthGrid
          month={month}
          days={book?.days ?? []}
          selected={selected}
          onSelect={(date) => setSelected(date)}
        />
      </Card>

      {selected !== null && (
        <div className="mt-4">
          <Card
            title={selected}
            actions={
              readOnly ? undefined : (
                <Button size="sm" data-testid="new-booking" onClick={() => setDialog("NEW")}>
                  {t("book.newBooking")}
                </Button>
              )
            }
          >
            {readOnly && (
              <p className="mb-2 text-xs text-ink-muted" data-testid="book-read-only">
                {t("book.readOnly")}
              </p>
            )}

            {bookings.length === 0 ? (
              <p className="text-sm text-ink-muted" data-testid="day-empty">
                {t("book.noBookings")}
              </p>
            ) : (
              <ul className="grid gap-2" data-testid="day-bookings">
                {bookings.map((booking) => (
                  <li
                    key={booking.appointmentId}
                    className="flex flex-wrap items-baseline justify-between gap-3 rounded-lg bg-surface-sunken px-3 py-2 text-sm"
                  >
                    <span className="text-ink">
                      <span className="numeric me-2">{time(booking.startsAt)}</span>
                      {booking.patientName}
                      <span className="ms-2 text-xs text-ink-subtle">{booking.doctorName}</span>
                    </span>
                    <span className="flex items-baseline gap-3">
                      <span className="text-xs text-ink-muted">
                        {t(`appointment.status.${booking.status}` as TranslationKey)}
                      </span>
                      {/* No drag (the ruling): a move is a dialog, which gives it a confirmation
                          step, a keyboard path and something to say when it is refused. */}
                      {!readOnly && (
                        <Button
                          size="sm"
                          variant="ghost"
                          data-testid={`move-${booking.appointmentId}`}
                          onClick={() => setDialog(booking)}
                        >
                          {t("book.move")}
                        </Button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {dialog !== null && selected !== null && (
        <SlotDialog
          authFetch={authFetch}
          date={selected}
          doctors={book?.doctors ?? []}
          moving={dialog === "NEW" ? null : dialog}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            void refreshDay();
            void refreshMonth();
          }}
        />
      )}
    </main>
  );
}
