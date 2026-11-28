// HOME-DESIGN §2, §8: the doctor's day (the API narrows a DOCTOR; `pinOwn` narrows a practising owner or admin), the queue, the open visits. The next patient
// is whoever checked in and waited longest, else the next booked; a checked-in one starts as the queue starts it (move, then open).
import { useEffect, useState } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import { formatTime } from "../../i18n/time.ts";
import { loadDay } from "../appointments/book-api.ts";
import { loadQueue, moveQueue, type QueueEntry } from "../queue/queue-api.ts";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { useSession } from "../auth/session.tsx";
import { ownDoctorId } from "../auth/own-doctor.ts";
import { loadDoctors } from "../schedules/schedules-api.ts";
import { loadOpenVisits } from "../visits/OpenVisitTabs.tsx";
import { mayOpenVisit, openVisit } from "../visits/open-visit.ts";
import { doctorDay, settle, type DoctorDay } from "./home-api.ts";
import { alertTone, EmptyDay, Section, Tile, Tiles } from "./HomeTiles.tsx";
import { PendingApprovals } from "./PendingApprovals.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
interface Loaded { day: DoctorDay | null; next: QueueEntry | null; drafts: number | null }

const CHECKED_IN = new Set(["ARRIVED", "WAITING"]);
const UPCOMING = new Set(["BOOKED", "CONFIRMED"]);

export function nextPatient(entries: readonly QueueEntry[]): QueueEntry | null {
  const since = (entry: QueueEntry) => entry.waitingStartedAt ?? entry.arrivedAt ?? entry.scheduledStart;
  const present = entries.filter((entry) => CHECKED_IN.has(entry.status)).sort((a, b) => since(a).localeCompare(since(b)));
  const upcoming = entries.filter((entry) => UPCOMING.has(entry.status)).sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart));
  return present[0] ?? upcoming[0] ?? null;
}

export function DoctorHome({ authFetch, onNavigate, pinOwn = false }: { authFetch: AuthFetch; onNavigate: (path: string) => void; pinOwn?: boolean }) {
  const { t, locale } = useLocale();
  const { me } = useSession();
  const { push } = useToast();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const date = clinicToday();
      const own = pinOwn ? await settle(async () => ownDoctorId(me, await loadDoctors(authFetch))) : null;
      if (pinOwn && own === null) { if (!cancelled) setLoaded({ day: null, next: null, drafts: null }); return; }
      const [bookings, queue, open] = await Promise.all([
        settle(() => loadDay(authFetch, date, own ?? "")), settle(() => loadQueue(authFetch, date)), settle(() => loadOpenVisits(authFetch)),
      ]);
      const entries = (queue?.entries ?? []).filter((entry) => own === null || entry.doctorId === own);
      if (!cancelled) setLoaded({ day: bookings === null ? null : doctorDay(bookings), next: nextPatient(entries), drafts: open === null ? null : open.length });
    })();
    return () => { cancelled = true; };
  }, [authFetch, me, pinOwn]);

  if (loaded === null) return null;
  const { day, next } = loaded;
  const queue = () => onNavigate("/queue");
  const mayStart = next !== null && next.status === "WAITING" && mayOpenVisit(me.permissions, next.status);
  const startVisit = async () => {
    if (next === null || starting) return;
    setStarting(true);
    const outcome = await moveQueue(authFetch, next.appointmentId, "start", next.status);
    setStarting(false);
    if (outcome.ok) return openVisit(next.appointmentId);
    push("error", t(outcome.refusal.notWaiting === true ? "queue.refusal.notWaiting" : outcome.refusal.kind === "error" ? "queue.refusal.error" : "queue.refusal.refusedPlain"));
    queue();
  };
  return (
    <div className="grid gap-6" data-testid="home-doctor">
      <PendingApprovals authFetch={authFetch} pinOwn={pinOwn} />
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
        <Tile label={t("home.doctor.next")} testId="home-doctor-next" onOpen={mayStart ? () => void startVisit() : queue}
          value={next === null ? <span className="text-sm font-normal text-ink-muted">{t("home.doctor.noNext")}</span>
            : <><bdi className="block text-base" data-testid="home-doctor-next-name">{next.patientName ?? ""}</bdi>
              <span className="block text-sm font-normal text-ink-muted" data-testid="home-doctor-next-time">{formatTime(next.scheduledStart, locale)}</span>
              {mayStart && (
                <span className="mt-2 inline-block rounded-md bg-primary px-3 py-1 text-sm font-medium text-white" data-testid="home-doctor-start-visit">
                  {t("home.doctor.startVisit")}
                </span>
              )}</>} />
        <Tile label={t("home.doctor.drafts")} value={loaded.drafts} onOpen={() => onNavigate("/visits")} testId="home-doctor-drafts" tone={alertTone(loaded.drafts, "danger")} />
      </Tiles>
    </div>
  );
}
