// DESIGN-SYSTEM.md v2 stage 3a: one queue row as a person's row: initials, the name opening the detail, the badges beside it
// (coverage beside who the person is, Q18; an open transfer as a badge, never a second list, Q16), the status pill and the row's actions.
import { Avatar } from "../../design-system/Avatar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { StatusPill } from "../../design-system/StatusPill.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatTime } from "../../i18n/time.ts";
import { PendingBadge } from "../appointments/PendingBadge.tsx";
import { TransferBadge } from "../transfers/TransferPanel.tsx";
import type { Transfer } from "../transfers/transfers-api.ts";
import type { QueueEntry, QueueMove } from "./queue-api.ts";
import { MOVE_LABEL } from "./queue-moves.ts";
import { CoverageBadge, VisitStatusBadge } from "./QueueBadges.tsx";

export function QueueRow({ entry, move, busy, transfer, now, canOpenVisit, forDoctor, offerTransfer, transferBusy, onOpen, onOpenVisit, onAct, onTransfer }: {
  entry: QueueEntry; move: QueueMove | null; busy: boolean; transfer: Transfer | undefined; now: Date; canOpenVisit: boolean;
  forDoctor: boolean; offerTransfer: boolean; transferBusy: boolean;
  onOpen: () => void; onOpenVisit: () => void; onAct: (move: QueueMove) => void; onTransfer: () => void;
}) {
  const { t, locale } = useLocale();
  const name = entry.patientName ?? "";
  return (
    <li className="flex min-h-14 flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2">
      <Avatar name={name} src={null} size="md" />
      <div className="min-w-48 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onOpen}
            className="font-semibold text-ink underline decoration-border-strong underline-offset-2 hover:decoration-ink">
            {entry.patientName}
          </button>
          {entry.isWalkIn && <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-xs text-ink-muted">{t("queue.walkIn")}</span>}
          <CoverageBadge coverage={entry.coverage} />
          <VisitStatusBadge visitStatus={entry.visitStatus} />
          {entry.pendingApproval === true && <PendingBadge forDoctor={forDoctor} />}
          {transfer !== undefined && <TransferBadge transfer={transfer} now={now} />}
        </div>
        <div className="text-xs text-ink-muted">
          <span className="numeric">{formatTime(entry.scheduledStart, locale)}</span>
          {" · "}
          {entry.waitedMs === null
            ? t("queue.notArrived")
            : t("queue.waitingFor").replace("{minutes}", String(Math.max(0, Math.round(entry.waitedMs / 60_000))))}
        </div>
      </div>
      <StatusPill status={entry.status} />
      <div className="flex flex-wrap gap-2">
        {canOpenVisit && <Button size="sm" variant="secondary" onClick={onOpenVisit}>{t("queue.action.openVisit")}</Button>}
        {move !== null && (
          <Button size="sm" disabled={busy} onClick={() => onAct(move)}>{busy ? t("queue.action.working") : t(MOVE_LABEL[move])}</Button>
        )}
        {offerTransfer && <Button size="sm" variant="secondary" disabled={transferBusy} onClick={onTransfer}>{t("transfer.action")}</Button>}
      </div>
    </li>
  );
}
