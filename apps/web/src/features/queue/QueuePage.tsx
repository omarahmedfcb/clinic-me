import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState, StatusBadge } from "../../design-system/display.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import type { AppointmentStatus } from "../../domain/appointment-status.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { QUEUE_POLL_MS } from "../../lib/polling.ts";
import { AppointmentDetailPanel } from "../appointment-detail/AppointmentDetailPanel.tsx";
import { useSession } from "../auth/session.tsx";
import { loadDoctors, type DoctorSummary } from "../schedules/schedules-api.ts";
import {
  loadNoShowCandidates,
  loadQueue,
  moveQueue,
  type NoShowCandidate,
  type QueueEntry,
  type QueueMove,
  type QueueRefusal,
} from "./queue-api.ts";

/**
 * Reception's queue — `PHASE-3.md` checkpoint 5.
 *
 * The screen a receptionist has open all day, so the gate is a real one reaching competence in
 * under ten minutes. Everything here is shaped by that: one row per patient, one obvious next
 * action on each, and no vocabulary from the state machine on screen.
 *
 * ## Polling (Q1)
 *
 * Five seconds while the tab is visible, **stopped entirely when it is hidden**, and one immediate
 * refetch on becoming visible again. The interval lives in `lib/polling.ts` beside the
 * notification one so the difference between five and fifteen seconds reads as a decision.
 *
 * ## Refresh after every mutation (Q2)
 *
 * Every action refetches on completion — success or refusal. That bounds a stale window by one
 * request instead of by one poll interval, which is what makes two receptionists converge instead
 * of drifting until the next tick.
 *
 * ## The status sent is the one on screen
 *
 * `expectedStatus` is read from the row this render is showing, never recomputed at click time.
 * Sending a freshly-fetched status would defeat the compare-and-set entirely: the check exists to
 * notice that *the screen* was out of date.
 */

const MOVE_LABEL: Record<QueueMove, TranslationKey> = {
  "check-in": "queue.action.checkIn",
  start: "queue.action.start",
  complete: "queue.action.complete",
  "no-show": "queue.action.noShow",
};

/** The one obvious next action for a row, or none when the patient has left the queue. */
function nextMove(status: AppointmentStatus): QueueMove | null {
  switch (status) {
    case "BOOKED":
    case "CONFIRMED":
      return "check-in";
    case "ARRIVED":
    case "WAITING":
      return "start";
    case "IN_CONSULTATION":
      return "complete";
    default:
      return null;
  }
}

function today(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function clockOf(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function QueuePage() {
  const { t } = useLocale();
  const { authFetch } = useSession();
  const { push } = useToast();

  const [entries, setEntries] = useState<QueueEntry[] | null>(null);
  const [candidates, setCandidates] = useState<NoShowCandidate[]>([]);
  const [doctors, setDoctors] = useState<DoctorSummary[]>([]);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** Which row's detail panel is open. Null closes it. */
  const [openId, setOpenId] = useState<string | null>(null);

  const date = today();

  // Kept in a ref so the poll effect does not restart every time a refresh lands. Restarting the
  // interval on each tick would make the real period drift with response time.
  const refreshRef = useRef<() => Promise<void>>(async () => {});

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const [queue, pending] = await Promise.all([
        loadQueue(authFetch, date),
        loadNoShowCandidates(authFetch, date),
      ]);
      setEntries(queue.entries);
      setCandidates(pending);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [authFetch, date]);

  refreshRef.current = refresh;

  useEffect(() => {
    void loadDoctors(authFetch)
      .then(setDoctors)
      .catch(() => setDoctors([]));
  }, [authFetch]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /**
   * The poll, and the reason it is not a bare `setInterval`.
   *
   * A backgrounded tab left overnight would poll 5,760 times to learn nothing, so the timer is
   * cleared on hide rather than left running against a hidden document. Becoming visible refetches
   * immediately — a receptionist returning to the tab must not look at a fifteen-second-old queue
   * while waiting for the next tick.
   */
  useEffect(() => {
    let timer: number | undefined;

    const start = (): void => {
      if (timer !== undefined) return;
      timer = window.setInterval(() => void refreshRef.current(), QUEUE_POLL_MS);
    };

    const stop = (): void => {
      if (timer === undefined) return;
      window.clearInterval(timer);
      timer = undefined;
    };

    const onVisibility = (): void => {
      if (document.visibilityState === "visible") {
        void refreshRef.current();
        start();
      } else {
        stop();
      }
    };

    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const doctorName = useCallback(
    (doctorId: string): string => {
      const doctor = doctors.find((d) => d.id === doctorId);
      return doctor === undefined ? t("queue.noDoctor") : `${doctor.title} ${doctor.fullName}`.trim();
    },
    [doctors, t],
  );

  /** Turns a refusal into the sentence a receptionist reads. Never a status code. */
  const refusalMessage = useCallback(
    (refusal: QueueRefusal, entry: QueueEntry): string => {
      if (refusal.kind === "gone") return t("queue.refusal.gone");
      if (refusal.kind === "error") return t("queue.refusal.error");

      const status = refusal.currentStatus;
      if (status === undefined) {
        return refusal.kind === "moved-on"
          ? t("queue.refusal.movedOn.plain")
          : t("queue.refusal.refusedPlain");
      }

      const sentence = t(`queue.moved.${status}` as TranslationKey).replace(
        "{doctor}",
        doctorName(entry.doctorId),
      );
      return `${sentence} — ${t("queue.refusal.suffix")}`;
    },
    [doctorName, t],
  );

  async function act(entry: QueueEntry, move: QueueMove): Promise<void> {
    if (busyId !== null) return;
    setBusyId(entry.appointmentId);
    try {
      // The status this render is showing — the whole point of the compare-and-set.
      const outcome = await moveQueue(authFetch, entry.appointmentId, move, entry.status);
      if (!outcome.ok) {
        push("error", refusalMessage(outcome.refusal, entry));
      }
    } finally {
      setBusyId(null);
      // Refreshed on refusal as well as on success: a refusal means the screen was wrong, which is
      // precisely when it most needs replacing.
      await refresh();
    }
  }

  if (entries === null && !failed) {
    return (
      <div className="flex min-h-64 items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  if (failed && entries === null) {
    return (
      <EmptyState
        title={t("queue.loadFailed")}
        message={t("queue.subtitle")}
        action={<Button onClick={() => void refresh()}>{t("queue.retry")}</Button>}
      />
    );
  }

  const rows = entries ?? [];
  const byDoctor = new Map<string, QueueEntry[]>();
  for (const entry of rows) {
    byDoctor.set(entry.doctorId, [...(byDoctor.get(entry.doctorId) ?? []), entry]);
  }

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-xl font-semibold text-ink">{t("queue.title")}</h1>
        <p className="text-sm text-ink-muted">{t("queue.subtitle")}</p>
      </header>

      {rows.length === 0 ? (
        <EmptyState title={t("queue.empty.title")} message={t("queue.empty.body")} />
      ) : (
        // Grouped by doctor, all doctors at once (Q11): reception works the room, not a doctor.
        [...byDoctor.entries()].map(([doctorId, group]) => (
          <Card key={doctorId} title={doctorName(doctorId)}>
            <ul className="flex flex-col">
              {group.map((entry) => {
                const move = nextMove(entry.status);
                const busy = busyId === entry.appointmentId;
                return (
                  <li
                    key={entry.appointmentId}
                    className="flex flex-wrap items-center gap-3 border-b border-border py-3 last:border-0"
                  >
                    {/*
                      The patient's name opens the detail panel. A button rather than a click
                      handler on the row: the row also carries an action button, and a whole
                      clickable row containing another control is a target people hit by accident.
                    */}
                    <div className="min-w-48 flex-1">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setOpenId(entry.appointmentId)}
                          className="font-medium text-ink underline decoration-border-strong underline-offset-2 hover:decoration-ink"
                        >
                          {entry.patientName}
                        </button>
                        {entry.isWalkIn && (
                          <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-xs text-ink-muted">
                            {t("queue.walkIn")}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-ink-muted">
                        <span className="numeric">{clockOf(entry.scheduledStart)}</span>
                        {" · "}
                        {entry.waitedMs === null
                          ? t("queue.notArrived")
                          : t("queue.waitingFor").replace(
                              "{minutes}",
                              String(Math.max(0, Math.round(entry.waitedMs / 60_000))),
                            )}
                      </div>
                    </div>

                    <StatusBadge status={entry.status} />

                    <div className="flex gap-2">
                      {move !== null && (
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() => void act(entry, move)}
                        >
                          {busy ? t("queue.action.working") : t(MOVE_LABEL[move])}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))
      )}

      {/*
       * The no-show list. Q8: it proposes and a human confirms — there is deliberately no
       * "mark all" here, and the warning is on screen rather than in a comment, because the
       * failure it prevents is marking a patient absent who is sitting in the waiting room.
       */}
      <Card title={t("queue.noShow.title")}>
        <p className="text-sm text-ink-muted">{t("queue.noShow.subtitle")}</p>
        {candidates.length === 0 ? (
          <p className="py-3 text-sm text-ink-subtle">{t("queue.noShow.empty")}</p>
        ) : (
          <>
            <p className="py-2 text-xs text-warning">{t("queue.noShow.warning")}</p>
            <ul className="flex flex-col">
              {candidates.map((candidate) => {
                /*
                 * The row as the queue is currently showing it, so `expectedStatus` is the real
                 * one. A candidate is BOOKED *or* CONFIRMED and `/no-shows/pending` does not say
                 * which — hardcoding either would send a wrong expectation half the time and the
                 * compare-and-set would correctly refuse an action nobody got wrong. Both statuses
                 * are on the queue, so the row is always in the list this screen already has.
                 */
                const entry = rows.find((r) => r.appointmentId === candidate.appointmentId);
                return (
                  <li
                    key={candidate.appointmentId}
                    className="flex flex-wrap items-center gap-3 border-b border-border py-3 last:border-0"
                  >
                    <div className="min-w-48 flex-1">
                      <div className="font-medium text-ink">{candidate.patientName}</div>
                      <div className="text-xs text-ink-muted">
                        {t("queue.noShow.since").replace("{time}", clockOf(candidate.eligibleSince))}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={entry === undefined || busyId === candidate.appointmentId}
                      onClick={() => {
                        if (entry !== undefined) void act(entry, "no-show");
                      }}
                    >
                      {t("queue.noShow.confirm")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>

      <AppointmentDetailPanel
        appointmentId={openId}
        onClose={() => setOpenId(null)}
        onChanged={() => void refresh()}
      />
    </div>
  );
}
