// HOME-DESIGN §2, §8 and DESIGN-SYSTEM.md v2 §5: the doctor's day (the API narrows a DOCTOR; `pinOwn` narrows a practising owner or
// admin). The next patient is whoever checked in and waited longest, else the next booked; a waiting one starts as the queue starts it.
import { useEffect, useState } from "react";
import { CircleCheck, FilePlus2, FileClock, FolderOpen, MapPin, Stethoscope, Users } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { HeroCard } from "../../design-system/HeroCard.tsx";
import { Avatar } from "../../design-system/Avatar.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import { formatTime } from "../../i18n/time.ts";
import { loadDay } from "../appointments/book-api.ts";
import { loadQueue, moveQueue, type QueueEntry } from "../queue/queue-api.ts";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { useSession } from "../auth/session.tsx";
import { ownDoctorId } from "../auth/own-doctor.ts";
import { NewPatientDialog } from "../patients/NewPatientDialog.tsx";
import { loadDoctors } from "../schedules/schedules-api.ts";
import { canOpen } from "../shell/navigation.ts";
import { loadOpenVisits } from "../visits/OpenVisitTabs.tsx";
import { mayOpenVisit, openVisit } from "../visits/open-visit.ts";
import { DoctorSchedule } from "./DoctorSchedule.tsx";
import { doctorDay, settle, type DoctorDay } from "./home-api.ts";
import { alertTone, EmptyDay, StatCell, StatStrip, Tile } from "./HomeTiles.tsx";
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
  const [intakeOpen, setIntakeOpen] = useState(false);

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
  const mayCreatePatients = (me.permissions["patients.write"] ?? "none") !== "none";
  const patientPath = next?.patientId === undefined ? null : `/patients/${next.patientId}`;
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
    <div className="grid gap-4" data-testid="home-doctor">
      <PendingApprovals authFetch={authFetch} pinOwn={pinOwn} />
      <section data-testid="home-doctor-today" aria-label={t("home.doctor.today")}>
        {day !== null && day.total === 0 ? <EmptyDay /> : (
          <StatStrip testId="home-doctor-strip" order={0}>
            <StatCell label={t("home.doctor.arrived")} value={day?.arrived ?? null} onOpen={queue} testId="home-doctor-arrived" tone="success" icon={MapPin} />
            <StatCell label={t("home.doctor.waiting")} value={day?.waiting ?? null} onOpen={queue} testId="home-doctor-waiting" tone="info" icon={Users} />
            <StatCell label={t("home.doctor.inConsultation")} value={day?.inConsultation ?? null} onOpen={queue} testId="home-doctor-in-consultation" tone="info" icon={Stethoscope} />
            <StatCell label={t("home.doctor.done")} value={day?.done ?? null} onOpen={queue} testId="home-doctor-done" tone="success" icon={CircleCheck} />
          </StatStrip>
        )}
      </section>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
        <div className="grid content-start gap-4">
          <HeroCard label={t("home.doctor.next")} testId="home-doctor-next-card" order={1}>
            {next === null ? <p className="text-sm text-white/90">{t("home.doctor.noNext")}</p> : (
              <div className="flex items-center gap-3">
                <Avatar name={next.patientName ?? ""} src={null} size="lg" />
                <div className="min-w-0">
                  <bdi className="block truncate font-heading text-xl font-bold" data-testid="home-doctor-next-name">{next.patientName ?? ""}</bdi>
                  <span className="block text-sm text-white/85" data-testid="home-doctor-next-time">{formatTime(next.scheduledStart, locale)}</span>
                </div>
              </div>
            )}
            <button type="button" data-testid="home-doctor-next" disabled={starting} onClick={mayStart ? () => void startVisit() : queue}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 font-semibold text-primary hover:bg-primary-soft">
              <Stethoscope size={18} aria-hidden="true" />
              {mayStart ? <span data-testid="home-doctor-start-visit">{t("home.doctor.startVisit")}</span> : <span>{t("shell.nav.queue")}</span>}
            </button>
            {next !== null && patientPath !== null && canOpen(patientPath, me.permissions) && (
              <button type="button" data-testid="home-doctor-open-patient" onClick={() => onNavigate(patientPath)}
                className="mt-2 flex w-full items-center justify-center gap-2 text-sm text-white underline underline-offset-4">
                <FolderOpen size={16} aria-hidden="true" />{t("home.doctor.openPatient")}
              </button>
            )}
          </HeroCard>
          <Tile label={t("home.doctor.drafts")} value={loaded.drafts} onOpen={() => onNavigate("/visits")} testId="home-doctor-drafts"
            tone={alertTone(loaded.drafts, "danger")} icon={FileClock} order={2} />
          <Card title={t("home.doctor.quick")} order={3}>
            <div className="grid grid-cols-2 gap-2">
              {mayCreatePatients && (
                <Button variant="secondary" icon={<FilePlus2 size={18} aria-hidden="true" />} data-testid="home-quick-new-patient" onClick={() => setIntakeOpen(true)}>{t("intake.new")}</Button>
              )}
              <Button variant="secondary" icon={<Users size={18} aria-hidden="true" />} data-testid="home-quick-queue" onClick={queue}>{t("shell.nav.queue")}</Button>
            </div>
          </Card>
        </div>
        {(me.permissions["appointments.read"] ?? "none") !== "none" && <DoctorSchedule pinOwn={pinOwn} waiting={day?.waiting ?? null} onNavigate={onNavigate} />}
      </div>
      {intakeOpen && (
        <NewPatientDialog onClose={() => setIntakeOpen(false)} onCreated={(id) => { setIntakeOpen(false); onNavigate(`/patients/${id}`); }}
          onOpenExisting={(id) => { setIntakeOpen(false); onNavigate(`/patients/${id}`); }} />
      )}
    </div>
  );
}
