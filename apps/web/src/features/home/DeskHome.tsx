// HOME-DESIGN §3 and DESIGN-SYSTEM.md v2 §5: the desk's day: four tiles, the doctors' day, collection and failed WhatsApp messages;
// `full` (the reception's own home) adds the appointments table and the earliest free time. Each read is made only when the role may.
import { useCallback, useEffect, useState } from "react";
import { CalendarDays, CircleCheck, Clock, MessageCircleWarning, TriangleAlert, Wallet } from "lucide-react";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadDay } from "../appointments/book-api.ts";
import { useSession } from "../auth/session.tsx";
import { loadPaymentsOverview } from "../billing/billing-api.ts";
import { loadDay as loadDayDescription } from "../day-view/day-view-api.ts";
import { loadDoctors, type DoctorSummary } from "../schedules/schedules-api.ts";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { AppointmentsCard } from "./AppointmentsCard.tsx";
import { CollectionCard, DoctorsDayCard, NextFreeBanner } from "./DeskCards.tsx";
import { deskDay, earliestFree, loadFailedToday, settle, type DeskDay } from "./home-api.ts";
import { alertTone, EmptyDay, Tile, Tiles } from "./HomeTiles.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
interface Payments { count: number; minor: number; collectedMinor: number }
interface Loaded { day: DeskDay | null; payments: Payments | null; failed: number | null }
interface Doctors { list: DoctorSummary[]; next: { doctorName: string; start: string } | null }

export function DeskHome({ authFetch, onNavigate, now, full = false }: { authFetch: AuthFetch; onNavigate: (path: string) => void; now: Date; full?: boolean }) {
  const { t, locale } = useLocale();
  const { me } = useSession();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [doctors, setDoctors] = useState<Doctors | null>(null);
  const mayReadPayments = (me.permissions["payments.read"] ?? "none") !== "none";
  const mayReadAppointments = (me.permissions["appointments.read"] ?? "none") !== "none";
  const mayBook = (me.permissions["appointments.write"] ?? "none") !== "none";

  const load = useCallback(async () => {
    const [bookings, payments, failed] = await Promise.all([
      settle(() => loadDay(authFetch, clinicToday())),
      mayReadPayments ? settle(async () => {
        const overview = await loadPaymentsOverview(authFetch);
        if (overview === null) throw new Error("no overview");
        return { count: overview.charges.filter((charge) => charge.balanceMinor > 0).length, minor: overview.outstandingMinor, collectedMinor: overview.collectedTodayMinor };
      }) : Promise.resolve(null),
      settle(() => loadFailedToday(authFetch)),
    ]);
    setLoaded({ day: bookings === null ? null : deskDay(bookings, now), payments, failed });
  }, [authFetch, mayReadPayments, now]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!mayReadAppointments) return;
    let cancelled = false;
    void (async () => {
      const list = (await settle(() => loadDoctors(authFetch))) ?? [];
      const days = full ? await Promise.all(list.map(async (doctor) => {
        const day = await settle(() => loadDayDescription(authFetch, doctor.id, clinicToday()));
        return { doctorName: `${doctor.title} ${doctor.fullName}`, free: day?.free ?? [] };
      })) : [];
      if (!cancelled) setDoctors({ list, next: earliestFree(days, new Date()) });
    })();
    return () => { cancelled = true; };
  }, [authFetch, full, mayReadAppointments]);

  if (loaded === null) return null;
  const { day, payments } = loaded;
  const specialties = new Map((doctors?.list ?? []).map((doctor) => [doctor.id, doctor.specialty]));
  const photos = new Map((doctors?.list ?? []).map((doctor) => [doctor.id, { membershipId: doctor.membershipId, hasPhoto: doctor.hasPhoto }]));
  const unpaid = mayReadPayments ? (
    <Tile label={t("home.desk.unpaid")} onOpen={() => onNavigate("/payments")} testId="home-desk-unpaid" tone={alertTone(payments?.count ?? null, "warning")} icon={Wallet}
      value={payments === null ? null : <>{payments.count}<span className="ms-2 text-sm font-normal text-ink-muted">{formatMinor(payments.minor, me.currency, locale)}</span></>} />
  ) : null;
  const failed = <Tile label={t("home.desk.failed")} value={loaded.failed} testId="home-desk-failed" tone={alertTone(loaded.failed, "danger")} icon={MessageCircleWarning} order={6} />;
  return (
    <div className="grid gap-4" data-testid="home-desk">
      <section data-testid="home-desk-today" aria-label={t("home.desk.today")}>
        {day !== null && day.total === 0 ? <EmptyDay /> : (
          <Tiles>
            <Tile label={t("home.desk.bookings")} value={day?.total ?? null} onOpen={() => onNavigate("/day")} testId="home-desk-bookings" icon={CalendarDays} order={0} />
            <Tile label={t("home.desk.arrived")} value={day?.arrived ?? null} onOpen={() => onNavigate("/queue")} testId="home-desk-arrived" tone="success" icon={CircleCheck} order={1} />
            <Tile label={t("home.desk.waiting")} value={day?.waiting ?? null} onOpen={() => onNavigate("/queue")} testId="home-desk-waiting" tone={alertTone(day?.waiting ?? null, "warning")} icon={Clock} order={2} />
            <Tile label={t("home.desk.late")} value={day?.late ?? null} onOpen={() => onNavigate("/day")} testId="home-desk-late" tone={alertTone(day?.late ?? null, "danger")} icon={TriangleAlert} order={3} />
          </Tiles>
        )}
      </section>
      <div className={full ? "grid gap-4 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]" : "grid gap-4 lg:grid-cols-2"}>
        {full && mayReadAppointments && (
          <AppointmentsCard order={4} onChanged={() => void load()} doctors={(doctors?.list ?? []).map((doctor) => ({ id: doctor.id, name: `${doctor.title} ${doctor.fullName}` }))} />
        )}
        <div className="grid content-start gap-4">
          {day !== null && day.total > 0 && <DoctorsDayCard perDoctor={day.perDoctor} specialties={specialties} doctors={photos} onNavigate={onNavigate} order={4} />}
          {mayReadPayments && (
            <CollectionCard order={5} onNavigate={onNavigate} unpaid={unpaid}
              collected={payments === null ? null : formatMinor(payments.collectedMinor, me.currency, locale)} />
          )}
          {failed}
        </div>
      </div>
      {full && mayReadAppointments && doctors !== null && <NextFreeBanner next={doctors.next} mayBook={mayBook} onNavigate={onNavigate} />}
    </div>
  );
}
