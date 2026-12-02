import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select } from "../../design-system/fields.tsx";
import { isDoctorRole } from "../auth/own-doctor.ts";
import { CalendarPlus, ListOrdered, Printer, Stethoscope } from "lucide-react";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { BookAppointmentDialog } from "../booking/BookAppointmentDialog.tsx";
import { AppointmentDetailPanel } from "../appointment-detail/AppointmentDetailPanel.tsx";
import { mayOpenVisit, openVisit } from "../visits/open-visit.ts";
import { RequestTransferDialog, TransferDecisionList } from "../transfers/TransferPanel.tsx";
import { moveQueue, type QueueEntry, type QueueMove } from "./queue-api.ts";
import { nextMove } from "./queue-moves.ts";
import { QueueRow } from "./QueueRow.tsx";
import { DayListSheet } from "./DayListSheet.tsx";
import { NoShowCard } from "./NoShowCard.tsx";
import { TransferRejections } from "./TransferRejections.tsx";
import { useQueue } from "./use-queue.ts";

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

export function QueuePage({ onOpenMonth }: { onOpenMonth?: () => void } = {}) {
  const { t } = useLocale();
  const {
    authFetch, me, push, entries, candidates, doctors, failed, busyId, setBusyId, openId, setOpenId,
    booking, setBooking, bookingBusy, transferFor, setTransferFor, transferBusy, rejections,
    setRejections, now, refresh, myDoctorId, practisingDoctorId, pendingByAppointment, pending, book, submitTransfer,
    decide, doctorName, refusalMessage, canCompleteVisit, canQueueActions, canPauseResume,
    canTransfer, canWriteVisits, canBook,
  } = useQueue();
  // Ruled 2026-11-19: everyone but a plain doctor filters by doctor; a practising owner or admin starts on their own doctor record.
  const [filter, setFilter] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const showFilter = !isDoctorRole(me) && doctors.length > 1;
  const shownDoctor = showFilter ? (filter ?? practisingDoctorId ?? "") : "";
  const queueActionsFull = me.permissions["appointments.queueActions"] === "full";

  async function act(entry: QueueEntry, move: QueueMove): Promise<void> {
    if (busyId !== null) return;
    setBusyId(entry.appointmentId);
    try {
      // The status this render is showing — the whole point of the compare-and-set.
      const outcome = await moveQueue(authFetch, entry.appointmentId, move, entry.status);
      if (!outcome.ok) {
        push("error", refusalMessage(outcome.refusal, entry));
        return;
      }
      // Starting a consultation IS opening the record — a doctor who pressed "start" has begun the
      // visit, and making them then find the way in was the gap that shipped with the screen.
      // Only for the doctor: reception may start a consultation and has nothing to write.
      if (move === "start" && canWriteVisits) openVisit(entry.appointmentId);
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

  const rows = (entries ?? []).filter((entry) => shownDoctor === "" || entry.doctorId === shownDoctor);
  const byDoctor = new Map<string, QueueEntry[]>();
  for (const entry of rows) {
    byDoctor.set(entry.doctorId, [...(byDoctor.get(entry.doctorId) ?? []), entry]);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader level={1} icon={ListOrdered} title={t("queue.title")} subtitle={t("queue.subtitle")} actions={<>
        {onOpenMonth !== undefined && (
          <Button variant="secondary" data-testid="queue-open-month" onClick={onOpenMonth}>{t("home.openMonth")}</Button>
        )}
        <Button variant="secondary" data-testid="queue-print-day" icon={<Printer size={16} aria-hidden="true" />} onClick={() => setPrinting(true)}>{t("queue.printDay")}</Button>
        {canBook && <Button data-testid="queue-book" icon={<CalendarPlus size={16} aria-hidden="true" />} onClick={() => setBooking(true)}>{t("booking.action")}</Button>}
      </>} />
      {printing && <DayListSheet authFetch={authFetch} entries={rows} doctorName={doctorName} now={now}
        doctorLabel={shownDoctor === "" ? null : doctorName(shownDoctor)} onDone={() => setPrinting(false)} />}

      {showFilter && (
        <div className="max-w-xs">
          <Select label={t("book.doctor")} value={shownDoctor} data-testid="queue-doctor-filter"
            options={[{ value: "", label: t("book.allDoctors") }, ...doctors.map((doctor) => ({ value: doctor.id, label: doctorName(doctor.id) }))]}
            onChange={(event) => setFilter(event.target.value)} />
        </div>
      )}

      {booking && (
        <BookAppointmentDialog
          open
          onOpenChange={(next) => {
            if (!next) setBooking(false);
          }}
          doctors={doctors}
          pinnedDoctorId={isDoctorRole(me) || me.permissions["appointments.write"] === "own" ? practisingDoctorId : null}
          busy={bookingBusy}
          authFetch={authFetch}
          onBook={(slot, patient) => void book(slot, patient)}
        />
      )}

      {/*
       * A rejection has to REACH reception, not merely change a status. A toast would not do it --
       * reception may be away from the desk when the doctor answers, and a toast nobody saw is the
       * "silently reverts" failure with extra steps. This stays until acknowledged.
       */}
      <TransferRejections rejections={rejections} setRejections={setRejections} />

      {/* Reception sees every open request, each doctor sees their own — and an owner sees none,
          because deciding a hand-off is not theirs since 2026-09-06. */}
      {canTransfer && (
      <TransferDecisionList
        transfers={pending}
        ownDoctorId={myDoctorId}
        now={now}
        busyId={transferBusy}
        onDecide={(transfer, decision, note) => void decide(transfer, decision, note)}
      />
      )}

      {transferFor !== null && (
        <RequestTransferDialog
          open
          onOpenChange={(open) => {
            if (!open) setTransferFor(null);
          }}
          doctors={doctors}
          currentDoctorId={transferFor.doctorId}
          patientName={transferFor.patientName ?? ""}
          busy={transferBusy === transferFor.appointmentId}
          onSubmit={(toDoctorId, reason) => void submitTransfer(transferFor, toDoctorId, reason)}
        />
      )}

      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={ListOrdered} title={t("queue.empty.title")} message={t("queue.empty.body")}
            action={canBook ? <Button onClick={() => setBooking(true)}>{t("booking.action")}</Button> : undefined} />
        </Card>
      ) : (
        // Grouped by doctor, all doctors at once (Q11): reception works the room, not a doctor.
        [...byDoctor.entries()].map(([doctorId, group], index) => (
          <Card key={doctorId} title={doctorName(doctorId)} icon={Stethoscope} order={index}
            actions={<span className="numeric rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary">{group.length}</span>}>
            <ul className="flex flex-col gap-2">
              {group.map((entry) => {
                // The doctor's moves only on the caller's own doctor record's rows; the desk's, where the level allows (own: only those).
                const mine = practisingDoctorId !== null && entry.doctorId === practisingDoctorId;
                return (
                  <QueueRow key={entry.appointmentId} entry={entry} now={now} forDoctor={canWriteVisits}
                    move={nextMove(entry.status, canCompleteVisit && mine, canQueueActions && (queueActionsFull || mine), canPauseResume && mine)}
                    busy={busyId === entry.appointmentId} transfer={pendingByAppointment.get(entry.appointmentId)}
                    canOpenVisit={mine && mayOpenVisit(me.permissions, entry.status) && entry.status === "IN_CONSULTATION"}
                    offerTransfer={canTransfer && !pendingByAppointment.has(entry.appointmentId)} transferBusy={transferBusy === entry.appointmentId}
                    onOpen={() => setOpenId(entry.appointmentId)} onOpenVisit={() => openVisit(entry.appointmentId)}
                    onAct={(move) => void act(entry, move)} onTransfer={() => setTransferFor(entry)} />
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
      <NoShowCard candidates={candidates} rows={rows} busyId={busyId} act={act}
        mayConfirm={(rowDoctorId) => canQueueActions && (queueActionsFull || (practisingDoctorId !== null && rowDoctorId === practisingDoctorId))} />

      <AppointmentDetailPanel
        appointmentId={openId}
        onClose={() => setOpenId(null)}
        onChanged={() => void refresh()}
      />
    </div>
  );
}
