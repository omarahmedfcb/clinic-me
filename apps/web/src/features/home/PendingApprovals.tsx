// SCHEDULE-DESIGN §7, after the #295 reviews: one card on the doctor's home showing the oldest thing waiting on them — a booking past a
// cap or a transfer from another doctor, in one order by when it was raised — decided through its own endpoint, then the next.
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Textarea } from "../../design-system/fields.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import { formatDateTime } from "../../i18n/time.ts";
import { useSession } from "../auth/session.tsx";
import { isDoctorRole, ownDoctorId } from "../auth/own-doctor.ts";
import { decideBooking, loadPendingBookings, type PendingBooking } from "../schedules/schedule-settings-api.ts";
import { loadDoctors } from "../schedules/schedules-api.ts";
import { decideTransfer, loadTransfers, type Transfer } from "../transfers/transfers-api.ts";
import { Section } from "./HomeTiles.tsx";
import { OPEN_DECISIONS_EVENT, takeDecisionsRequest } from "./open-decisions.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
export type Decision =
  | { kind: "booking"; id: string; raisedAt: string; booking: PendingBooking }
  | { kind: "transfer"; id: string; raisedAt: string; transfer: Transfer };

export function inOrder(bookings: readonly PendingBooking[], transfers: readonly Transfer[]): Decision[] {
  const all: Decision[] = [
    ...bookings.map((booking) => ({ kind: "booking" as const, id: booking.appointmentId, raisedAt: booking.pendingSince, booking })),
    ...transfers.map((transfer) => ({ kind: "transfer" as const, id: transfer.id, raisedAt: transfer.requestedAt, transfer })),
  ];
  return all.sort((a, b) => Date.parse(a.raisedAt) - Date.parse(b.raisedAt) || a.id.localeCompare(b.id));
}

async function loadDecisions(authFetch: AuthFetch, doctorId: string | null): Promise<{ queue: Decision[]; failed: boolean }> {
  const [bookings, transfers] = await Promise.all([
    loadPendingBookings(authFetch).catch(() => null),
    doctorId === null ? Promise.resolve([]) : loadTransfers(authFetch).catch(() => null),
  ]);
  const incoming = (transfers ?? []).filter((transfer) => transfer.status === "PENDING" && transfer.toDoctorId === doctorId);
  return { queue: inOrder(bookings ?? [], incoming), failed: bookings === null || transfers === null };
}

export function PendingApprovals({ authFetch, pinOwn = false }: { authFetch: AuthFetch; pinOwn?: boolean }) {
  const { t, locale } = useLocale();
  const { me } = useSession();
  const [doctorId, setDoctorId] = useState<string | null | undefined>(undefined);
  const [state, setState] = useState<{ queue: Decision[]; failed: boolean } | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<{ id: string; note: string; tried: boolean } | null>(null);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isDoctorRole(me) && !pinOwn) { setDoctorId(null); return; }
    void loadDoctors(authFetch).then((doctors) => setDoctorId(ownDoctorId(me, doctors)), () => setDoctorId(null));
  }, [authFetch, me, pinOwn]);

  const load = useCallback(async () => {
    if (doctorId !== undefined) setState(await loadDecisions(authFetch, doctorId));
  }, [authFetch, doctorId]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const open = () => { takeDecisionsRequest(); void load().then(() => card.current?.scrollIntoView?.({ block: "start" })); };
    window.addEventListener(OPEN_DECISIONS_EVENT, open);
    return () => window.removeEventListener(OPEN_DECISIONS_EVENT, open);
  }, [load]);
  useEffect(() => { if (state !== undefined && takeDecisionsRequest()) card.current?.scrollIntoView?.({ block: "start" }); }, [state]);

  if (state === undefined) return null;
  const current = state.queue[0];
  if (current === undefined && !state.failed) return null;

  const act = async (run: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    const refused = await run();
    setBusy(false);
    if (refused !== null) setError(refused);
    await load();
  };
  const approve = (decision: Decision) => act(async () => {
    if (decision.kind === "transfer") { const r = await decideTransfer(authFetch, decision.id, "accept", ""); return r.ok ? null : r.refusal.message; }
    const r = await decideBooking(authFetch, decision.id, "approve");
    return r.ok ? null : refusalText(r.refusal, t);
  });
  const decline = (decision: Decision) => {
    if (decision.kind === "transfer") { setRejecting({ id: decision.id, note: "", tried: false }); return; }
    void act(async () => { const r = await decideBooking(authFetch, decision.id, "decline"); return r.ok ? null : refusalText(r.refusal, t); });
  };
  const submitReject = () => {
    if (rejecting === null) return;
    if (rejecting.note.trim() === "") { setRejecting({ ...rejecting, tried: true }); return; }
    const { id, note } = rejecting;
    setRejecting(null);
    void act(async () => { const r = await decideTransfer(authFetch, id, "reject", note); return r.ok ? null : r.refusal.message; });
  };

  return (
    <div ref={card}>
      <Section title={t("pending.title")} testId="home-pending">
        {current !== undefined && <DecisionCard key={current.id} decision={current} position={1} total={state.queue.length} busy={busy}
          onApprove={() => void approve(current)} onDecline={() => decline(current)} locale={locale} t={t} />}
        {state.failed && <p role="alert" className="text-sm text-danger">{t("pending.failed")}</p>}
        {error !== null && <p role="alert" className="text-sm text-danger">{error}</p>}
      </Section>
      <Modal open={rejecting !== null} onOpenChange={(open) => { if (!open) setRejecting(null); }} title={t("pending.rejectTitle")}
        footer={<>
          <Button variant="secondary" onClick={() => setRejecting(null)}>{t("pending.cancel")}</Button>
          <Button data-testid="reject-submit" onClick={submitReject}>{t("transfer.decide.reject")}</Button>
        </>}>
        <Textarea label={t("transfer.decide.note")} hint={t("transfer.decide.noteHint")} rows={3} value={rejecting?.note ?? ""} data-testid="reject-note"
          onChange={(event) => setRejecting((now) => (now === null ? now : { ...now, note: event.target.value }))} />
        {rejecting?.tried === true && <p role="alert" className="text-sm text-danger" data-testid="reject-note-required">{t("pending.noteRequired")}</p>}
      </Modal>
    </div>
  );
}

function DecisionCard({ decision, position, total, busy, onApprove, onDecline, locale, t }: {
  decision: Decision; position: number; total: number; busy: boolean; onApprove: () => void; onDecline: () => void;
  locale: "ar" | "en"; t: ReturnType<typeof useLocale>["t"];
}) {
  const transfer = decision.kind === "transfer" ? decision.transfer : null;
  const booking = decision.kind === "booking" ? decision.booking : null;
  const kind = transfer !== null ? t("pending.kind.transfer").replace("{from}", transfer.fromDoctorName) : t("pending.kind.booking");
  const patient = transfer?.patientName ?? booking?.patientName ?? "";
  const at = transfer?.requestedAt ?? booking?.scheduledStart ?? "";
  const asker = transfer?.initiatedByName ?? booking?.requestedByName ?? null;
  return (
    <div className="grid gap-2 rounded-xl border border-warning bg-warning-soft p-3 animate-[toast-in_200ms_ease-out]" data-testid={`decision-${decision.id}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-warning">{kind}</span>
        <span className="numeric text-xs text-ink-muted" data-testid="decision-position">
          {t("pending.position").replace("{i}", String(position)).replace("{n}", String(total))}
        </span>
      </div>
      <bdi className="text-sm font-semibold text-ink">{patient}</bdi>
      <span className="flex flex-wrap gap-x-2 text-xs text-ink-muted">
        {booking !== null && <span>{locale === "ar" ? booking.serviceNameAr : booking.serviceNameEn}</span>}
        <span className="numeric">{formatDateTime(at, locale)}</span>
        {asker !== null && <span>{t("pending.askedBy").replace("{name}", asker)}</span>}
      </span>
      <span className="flex gap-2">
        <Button size="sm" loading={busy} data-testid="decision-approve" onClick={onApprove}>
          {transfer !== null ? t("transfer.decide.accept") : t("pending.approve")}
        </Button>
        <Button size="sm" variant="secondary" disabled={busy} data-testid="decision-decline" onClick={onDecline}>
          {transfer !== null ? t("transfer.decide.reject") : t("pending.decline")}
        </Button>
      </span>
    </div>
  );
}
