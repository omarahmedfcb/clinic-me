import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { StatusBadge } from "../../design-system/display.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useSession } from "../auth/session.tsx";
import { ErrorBoundary } from "../../design-system/ErrorBoundary.tsx";
import { ClinicalSection } from "./ClinicalSection.tsx";
import {
  cancelAppointment,
  loadDetail,
  loadSummary,
  type AppointmentDetail,
  type ClinicalSummary,
} from "./detail-api.ts";

/**
 * The appointment detail panel — `PHASE-4.md`.
 *
 * Opened from the day view and from the queue. What it shows is decided by **which requests
 * succeed**, not by a role check written here: the clinical sections come from endpoints guarded by
 * `visits.readContent`, which only a doctor holds. Reception's panel is missing the clinical
 * sections because the server refuses them, not because this component chose to hide them.
 *
 * That distinction is the point. A component that decided for itself would be one edit away from
 * showing a diagnosis to reception, and nothing about the response would have said so.
 */
interface Props {
  appointmentId: string | null;
  onClose: () => void;
  /** Called after any mutation, so the calling screen can refetch and converge. */
  onChanged: () => void;
}

export function AppointmentDetailPanel({ appointmentId, onClose, onChanged }: Props) {
  const { t } = useLocale();
  const { authFetch } = useSession();
  const { push } = useToast();

  const [detail, setDetail] = useState<AppointmentDetail | null>(null);
  const [summary, setSummary] = useState<ClinicalSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");

  const refresh = useCallback(async (): Promise<void> => {
    if (appointmentId === null) return;
    setLoading(true);
    try {
      const next = await loadDetail(authFetch, appointmentId);
      setDetail(next);
      // A 403 here is reception's expected answer, and returns null rather than throwing.
      setSummary(await loadSummary(authFetch, appointmentId));
    } catch {
      push("error", t("detail.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [appointmentId, authFetch, push, t]);

  useEffect(() => {
    if (appointmentId === null) {
      setDetail(null);
      setSummary(null);
      setReason("");
      return;
    }
    void refresh();
  }, [appointmentId, refresh]);

  async function onCancel(): Promise<void> {
    if (detail === null || reason.trim().length === 0) return;
    setCancelling(true);
    try {
      const result = await cancelAppointment(authFetch, detail.appointmentId, reason.trim());
      if (result.ok) {
        push("success", t("detail.cancelled"));
        onChanged();
        onClose();
      } else {
        push("error", t("detail.cancelFailed"));
      }
    } finally {
      setCancelling(false);
    }
  }

  const money = (minor: number): string => (minor / 100).toFixed(2);

  return (
    <Drawer
      open={appointmentId !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={detail?.patientNameAr ?? t("detail.title")}
    >
      {loading && detail === null ? (
        <div className="flex justify-center py-10">
          <Spinner size="lg" />
        </div>
      ) : detail === null ? (
        <p className="py-6 text-sm text-ink-muted">{t("detail.loadFailed")}</p>
      ) : (
        <div className="flex flex-col gap-5">
          <section className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <StatusBadge status={detail.status} />
              <span className="numeric text-sm text-ink-muted">
                {new Date(detail.scheduledStart).toLocaleString([], {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </span>
            </div>
            <Row label={t("detail.service")} value={detail.serviceNameAr} />
            <Row label={t("detail.doctor")} value={detail.doctorName} />
            {detail.complaintSummary !== null && (
              <Row label={t("detail.complaint")} value={detail.complaintSummary} />
            )}
          </section>

          {/*
            Contact details and payment: reception's half. Present for a doctor too — CLAUDE.md
            puts visit metadata and payments on the reception-visible side, and nothing here is
            clinical content.
          */}
          <section className="flex flex-col gap-2 border-t border-border pt-4">
            <h4 className="text-sm font-semibold text-ink">{t("detail.contact")}</h4>
            <Row label={t("detail.phone")} value={detail.phoneE164} numeric />
            {detail.secondaryPhone !== null && (
              <Row label={t("detail.phone2")} value={detail.secondaryPhone} numeric />
            )}
            {detail.address !== null && <Row label={t("detail.address")} value={detail.address} />}
          </section>

          <section className="flex flex-col gap-2 border-t border-border pt-4">
            <h4 className="text-sm font-semibold text-ink">{t("detail.payment")}</h4>
            {detail.payment === null ? (
              // Not the same as a zero balance, and must not read as one.
              <p className="text-sm text-ink-subtle">{t("detail.payment.none")}</p>
            ) : (
              <>
                <Row label={t("detail.payment.due")} value={money(detail.payment.amountDueMinor)} numeric />
                <Row label={t("detail.payment.paid")} value={money(detail.payment.amountPaidMinor)} numeric />
              </>
            )}
          </section>

          {/* Doctor only. Absent for reception because the server refused it, not because of a branch here. */}
          {summary !== null && (
            /* Scoped so a clinical-section fault shows there, leaving the rest of the panel usable. */
            <ErrorBoundary where="Clinical summary">
              <ClinicalSection appointmentId={detail.appointmentId} summary={summary} />
            </ErrorBoundary>
          )}

          <section className="flex flex-col gap-2 border-t border-border pt-4">
            <h4 className="text-sm font-semibold text-ink">{t("detail.actions")}</h4>
            <label className="text-xs text-ink-muted" htmlFor="cancel-reason">
              {t("detail.cancelReason")}
            </label>
            <input
              id="cancel-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className="w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm text-start"
              placeholder={t("detail.cancelReason.placeholder")}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="danger"
                size="sm"
                disabled={cancelling || reason.trim().length === 0}
                onClick={() => void onCancel()}
              >
                {t("detail.cancel")}
              </Button>
            </div>
            {/*
              Reschedule and change-service are the SAME call: a slot token carries doctor,
              service, start and end together, so booking a token minted for another service is
              the service change. scheduled_start is written in exactly two places in the API,
              both from a verified token — there is no second write path, and both go through the
              no_double_booking exclusion constraint.
            */}
            <p className="text-xs text-ink-subtle">{t("detail.reschedule.note")}</p>
          </section>
        </div>
      )}
    </Drawer>
  );
}

function Row({ label, value, numeric = false }: { label: string; value: string | null; numeric?: boolean }) {
  if (value === null) return null;
  return (
    <div className="flex justify-between gap-4 text-sm">
      <span className="text-ink-muted">{label}</span>
      <span className={numeric ? "numeric text-ink" : "text-ink"}>{value}</span>
    </div>
  );
}
