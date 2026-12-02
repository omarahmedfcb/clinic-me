import { UserX } from "lucide-react";
import { Avatar } from "../../design-system/Avatar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatTime } from "../../i18n/time.ts";
import type { NoShowCandidate, QueueEntry, QueueMove } from "./queue-api.ts";

export function NoShowCard({
  candidates,
  rows,
  busyId,
  act,
  mayConfirm,
}: {
  candidates: NoShowCandidate[];
  rows: QueueEntry[];
  busyId: string | null;
  act: (entry: QueueEntry, move: QueueMove) => Promise<void>;
  // Ruled 2026-11-20: only someone who may act on the row confirms it absent; a non-practising owner reads the list.
  mayConfirm: (doctorId: string | undefined) => boolean;
}) {
  const { t, locale } = useLocale();
  return (
      <Card title={t("queue.noShow.title")} icon={UserX}>
        <p className="text-sm text-ink-muted">{t("queue.noShow.subtitle")}</p>
        {candidates.length === 0 ? (
          <p className="py-3 text-sm text-ink-subtle">{t("queue.noShow.empty")}</p>
        ) : (
          <>
            <p className="py-2 text-xs text-warning">{t("queue.noShow.warning")}</p>
            <ul className="flex flex-col gap-2">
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
                    className="flex min-h-14 flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2"
                  >
                    <Avatar name={candidate.patientName ?? ""} src={null} size="md" />
                    <div className="min-w-48 flex-1">
                      <div className="font-semibold text-ink">{candidate.patientName}</div>
                      <div className="text-xs text-ink-muted">
                        {t("queue.noShow.since").replace("{time}", formatTime(candidate.eligibleSince, locale))}
                      </div>
                    </div>
                    {mayConfirm(entry?.doctorId) && <Button
                      size="sm"
                      variant="danger"
                      data-testid="queue-no-show-confirm"
                      disabled={entry === undefined || busyId === candidate.appointmentId}
                      onClick={() => {
                        if (entry !== undefined) void act(entry, "no-show");
                      }}
                    >
                      {t("queue.noShow.confirm")}
                    </Button>}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>
  );
}
