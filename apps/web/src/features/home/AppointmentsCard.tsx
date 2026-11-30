// DESIGN-SYSTEM.md v2 §5: the desk's «مواعيد اليوم» as a table: filter pills, a doctor dropdown, date navigation, status pills,
// «وصول» inline for a booking still to arrive on today's date (as the queue checks in) and «عرض» otherwise, then pagination.
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Eye, LogIn } from "lucide-react";
import { Avatar } from "../../design-system/Avatar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { StatusPill } from "../../design-system/StatusPill.tsx";
import { FilterPills, Pagination } from "../../design-system/table-controls.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import type { AppointmentStatus } from "../../domain/appointment-status.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDate, formatTime } from "../../i18n/time.ts";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { AppointmentDetailPanel } from "../appointment-detail/AppointmentDetailPanel.tsx";
import { loadDay, type DayBooking } from "../appointments/book-api.ts";
import { useSession } from "../auth/session.tsx";
import { addDays } from "../day-view/day-dates.ts";
import { moveQueue } from "../queue/queue-api.ts";
import { filterBookings, settle, type DeskFilter } from "./home-api.ts";

const PAGE_SIZE = 8;
const TO_ARRIVE = new Set(["BOOKED", "CONFIRMED"]);
const FILTERS: DeskFilter[] = ["all", "waiting", "notArrived", "done"];
const DATE_LABEL: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" };

export function AppointmentsCard({ doctors, onChanged, order }: { doctors: ReadonlyArray<{ id: string; name: string }>; onChanged: () => void; order: number }) {
  const { t, locale } = useLocale();
  const { authFetch, me } = useSession();
  const { push } = useToast();
  const [date, setDate] = useState(() => clinicToday());
  const [doctorId, setDoctorId] = useState("");
  const [filter, setFilter] = useState<DeskFilter>("all");
  const [page, setPage] = useState(0);
  const [bookings, setBookings] = useState<DayBooking[] | null>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const mayCheckIn = (me.permissions["appointments.queueActions"] ?? "none") !== "none" && date === clinicToday();

  const reload = useCallback(async () => setBookings(await settle(() => loadDay(authFetch, date))), [authFetch, date]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => setPage(0), [date, doctorId, filter]);

  const rows = useMemo(() => filterBookings(bookings ?? [], filter, doctorId), [bookings, filter, doctorId]);
  const checkIn = async (row: DayBooking) => {
    setBusy(row.appointmentId);
    const outcome = await moveQueue(authFetch, row.appointmentId, "check-in", row.status as AppointmentStatus);
    setBusy(null);
    if (!outcome.ok) push("error", t(outcome.refusal.kind === "error" ? "queue.refusal.error" : "queue.refusal.refusedPlain"));
    await reload();
    onChanged();
  };
  const columns: Column<DayBooking>[] = [
    { key: "time", header: t("home.desk.column.time"), render: (row) => <span className="numeric font-semibold">{formatTime(row.startsAt, locale)}</span> },
    { key: "patient", header: t("home.desk.column.patient"), render: (row) => (
      <span className="flex items-center gap-2"><Avatar name={row.patientName} src={null} size="sm" /><bdi className="font-semibold">{row.patientName}</bdi></span>
    ) },
    { key: "doctor", header: t("home.desk.column.doctor"), render: (row) => <bdi>{row.doctorName}</bdi> },
    { key: "status", header: t("home.desk.column.status"), render: (row) => <StatusPill status={row.status as AppointmentStatus} /> },
    { key: "action", header: t("home.desk.column.action"), render: (row) => mayCheckIn && TO_ARRIVE.has(row.status)
      ? <Button size="sm" loading={busy === row.appointmentId} icon={<LogIn size={16} aria-hidden="true" />} data-testid={`home-desk-check-in-${row.appointmentId}`} onClick={() => void checkIn(row)}>{t("home.desk.checkInRow")}</Button>
      : <Button size="sm" variant="secondary" icon={<Eye size={16} aria-hidden="true" />} data-testid={`home-desk-view-${row.appointmentId}`} onClick={() => setOpenId(row.appointmentId)}>{t("home.desk.view")}</Button> },
  ];
  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label={t("home.desk.column.doctor")} value={doctorId} onChange={(event) => setDoctorId(event.target.value)} data-testid="home-desk-doctor"
        className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-ink">
        <option value="">{t("home.desk.allDoctors")}</option>
        {doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
      </select>
      <Button variant="secondary" size="sm" aria-label={t("day.prev")} onClick={() => setDate((d) => addDays(d, -1))}><ChevronRight size={16} aria-hidden="true" className="ltr:rotate-180" /></Button>
      <Button variant="secondary" size="sm" onClick={() => setDate(clinicToday())}><span className="numeric" data-testid="home-desk-date">{formatDate(`${date}T12:00:00Z`, locale, DATE_LABEL)}</span></Button>
      <Button variant="secondary" size="sm" aria-label={t("day.next")} onClick={() => setDate((d) => addDays(d, 1))}><ChevronLeft size={16} aria-hidden="true" className="ltr:rotate-180" /></Button>
    </div>
  );

  return (
    <Card title={t("home.desk.today")} icon={CalendarDays} actions={controls} padded={false} order={order} testId="home-desk-appointments">
      <div className="px-card-x py-card-y">
        <FilterPills value={filter} onChange={setFilter} testId="home-desk-filter" options={FILTERS.map((value) => ({ value, label: t(`home.desk.filter.${value}`) }))} />
      </div>
      {bookings === null ? <EmptyState title={t("home.couldNotLoad")} message={t("day.loadFailed")} /> : (
        <>
          <DataTable banded columns={columns} rows={rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)} rowKey={(row) => row.appointmentId} caption={t("home.desk.today")}
            empty={<EmptyState icon={CalendarDays} title={t("home.desk.today")} message={t("home.desk.noMatches")} />} />
          {rows.length > 0 && <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} onPage={setPage} />}
        </>
      )}
      <AppointmentDetailPanel appointmentId={openId} onClose={() => setOpenId(null)} onChanged={() => { void reload(); onChanged(); }} />
    </Card>
  );
}
