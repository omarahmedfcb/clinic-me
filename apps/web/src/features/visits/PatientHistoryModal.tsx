// Ruled 2026-11-26: the patient's previous visits, opened from their name on the visit screen; each opens in full (VisitDetailView, where
// a completed one takes an addendum), and «إغلاق» returns to the visit in progress.
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
import { loadVisitHistory, type VisitHistoryEntry } from "../patients/patients-api.ts";
import { VisitDetailView } from "./VisitDetailView.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const fullVisit = (appointmentId: string, back: () => void) => <VisitDetailView appointmentId={appointmentId} onBack={back} />;

export const previousVisits = (visits: VisitHistoryEntry[], currentAppointmentId: string): VisitHistoryEntry[] =>
  visits.filter((visit) => visit.appointmentId !== null && visit.appointmentId !== currentAppointmentId).sort((a, b) => b.visitDate.localeCompare(a.visitDate));

export function PatientHistoryModal({ authFetch, patientId, patientName, currentAppointmentId, onClose, renderVisit = fullVisit, initialVisit = null }: {
  authFetch: AuthFetch; patientId: string; patientName: string; currentAppointmentId: string; onClose: () => void;
  renderVisit?: (appointmentId: string, back: () => void) => ReactNode; initialVisit?: string | null;
}) {
  const { t, locale } = useLocale();
  const [visits, setVisits] = useState<VisitHistoryEntry[] | null>(null);
  const [open, setOpen] = useState<string | null>(initialVisit);
  useEffect(() => {
    let cancelled = false;
    void loadVisitHistory(authFetch, patientId).then((rows) => { if (!cancelled) setVisits(rows); }).catch(() => { if (!cancelled) setVisits([]); });
    return () => { cancelled = true; };
  }, [authFetch, patientId]);
  const previous = previousVisits(visits ?? [], currentAppointmentId);

  return (
    <Modal open onOpenChange={(next) => { if (!next) onClose(); }} title={`${t("history.title")} — ${patientName}`}
      footer={<Button variant="secondary" onClick={onClose} data-testid="history-close">{t("common.close")}</Button>}>
      {open !== null ? renderVisit(open, () => setOpen(null)) : visits === null ? null : previous.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("history.none")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {previous.map((visit) => (
            <li key={visit.id}>
              <button type="button" data-testid={`history-visit-${visit.id}`} onClick={() => setOpen(visit.appointmentId)}
                className="flex w-full flex-wrap items-baseline justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-start hover:border-border-strong">
                <span className="numeric text-sm text-ink">{formatDate(visit.visitDate, locale, NUMERIC_DATE)}</span>
                <span className="text-xs text-ink-muted">{visit.serviceName ?? "—"}<span className="ms-3">{visit.doctorName ?? "—"}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
