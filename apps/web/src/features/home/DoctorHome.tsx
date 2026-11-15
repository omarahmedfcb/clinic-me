// HOME-DESIGN §2: the doctor's day, from the day's bookings (own, as the API narrows), the queue, and the open visits.
// "Start the day" goes to the queue; the next patient is whoever has waited longest.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatTime } from "../../i18n/time.ts";
import { loadDay } from "../appointments/book-api.ts";
import { loadQueue, type QueueEntry } from "../queue/queue-api.ts";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { loadOpenVisits } from "../visits/OpenVisitTabs.tsx";
import { doctorDay, settle, type DoctorDay } from "./home-api.ts";
import { alertTone, EmptyDay, Section, Tile, Tiles } from "./HomeTiles.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
interface Loaded { day: DoctorDay | null; next: QueueEntry | null; drafts: number | null }

export function DoctorHome({ authFetch, onNavigate }: { authFetch: AuthFetch; onNavigate: (path: string) => void }) {
  const { t, locale } = useLocale();
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const date = clinicToday();
      const [bookings, queue, open] = await Promise.all([
        settle(() => loadDay(authFetch, date)), settle(() => loadQueue(authFetch, date)), settle(() => loadOpenVisits(authFetch)),
      ]);
      const waiting = (queue?.entries ?? []).filter((entry) => entry.status === "WAITING")
        .sort((a, b) => (a.waitingStartedAt ?? a.scheduledStart).localeCompare(b.waitingStartedAt ?? b.scheduledStart));
      if (!cancelled) setLoaded({ day: bookings === null ? null : doctorDay(bookings), next: waiting[0] ?? null, drafts: open === null ? null : open.length });
    })();
    return () => { cancelled = true; };
  }, [authFetch]);

  if (loaded === null) return null;
  const { day } = loaded;
  const queue = () => onNavigate("/queue");
  return (
    <div className="grid gap-6" data-testid="home-doctor">
      <Section title={t("home.doctor.today")} testId="home-doctor-today">
        {day !== null && day.total === 0 ? <EmptyDay /> : (
          <Tiles>
            <Tile label={t("home.doctor.arrived")} value={day?.arrived ?? null} onOpen={queue} testId="home-doctor-arrived" tone="success" />
            <Tile label={t("home.doctor.waiting")} value={day?.waiting ?? null} onOpen={queue} testId="home-doctor-waiting" tone="info" />
            <Tile label={t("home.doctor.inConsultation")} value={day?.inConsultation ?? null} onOpen={queue} testId="home-doctor-in-consultation" tone="info" />
            <Tile label={t("home.doctor.done")} value={day?.done ?? null} onOpen={queue} testId="home-doctor-done" tone="success" />
          </Tiles>
        )}
      </Section>
      <Tiles>
        <Tile label={t("home.doctor.next")} testId="home-doctor-next" onOpen={queue}
          value={loaded.next === null ? <span className="text-sm font-normal text-ink-muted">{t("home.doctor.noNext")}</span>
            : <><bdi className="block text-base" data-testid="home-doctor-next-name">{loaded.next.patientName ?? ""}</bdi>
              <span className="block text-sm font-normal text-ink-muted" data-testid="home-doctor-next-time">{formatTime(loaded.next.scheduledStart, locale)}</span></>} />
        <Tile label={t("home.doctor.drafts")} value={loaded.drafts} onOpen={() => onNavigate("/visits")} testId="home-doctor-drafts" tone={alertTone(loaded.drafts, "danger")} />
      </Tiles>
      <div><Button data-testid="home-start-day" onClick={queue}>{t("home.doctor.start")}</Button></div>
    </div>
  );
}
