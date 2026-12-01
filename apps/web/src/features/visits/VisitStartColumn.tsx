// DESIGN-SYSTEM.md v2 §5.1, the visit screen's start column: the patient summary (the allergy notice, the file, the clinical profile),
// the vital signs, and the latest three previous visits, each opening in the history window that carries its addenda.
import { useEffect, useState, type ReactNode } from "react";
import { Activity, FolderOpen, History, TriangleAlert, UserRound } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
import { loadVisitHistory, type VisitHistoryEntry } from "../patients/patients-api.ts";
import type { PatientHeader } from "./draft-api.ts";
import { ALLERGY_TONES, allergyText } from "./PatientHeader.tsx";
import { previousVisits } from "./PatientHistoryModal.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function VisitSummaryCard({ header, onOpenFile, children }: { header: PatientHeader | null; onOpenFile?: (patientId: string) => void; children: ReactNode }) {
  const { t } = useLocale();
  const allergy = header === null ? null : allergyText(header, t);
  return (
    <Card title={t("visit.summary.title")} icon={UserRound} testId="visit-summary">
      <div className="grid gap-3">
        {allergy !== null && (
          <p data-testid="allergy-notice" data-tone={allergy.tone} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${ALLERGY_TONES[allergy.tone]}`}>
            <TriangleAlert size={16} aria-hidden="true" className="shrink-0" />
            {allergy.tone === "warning" ? t("header.allergiesNotReviewed") : allergy.text}
          </p>
        )}
        {header !== null && onOpenFile !== undefined && (
          <Button size="sm" variant="secondary" icon={<FolderOpen size={16} aria-hidden="true" />} data-testid="visit-open-file" onClick={() => onOpenFile(header.patientId)}>
            {t("visit.summary.openFile")}
          </Button>
        )}
        {children}
      </div>
    </Card>
  );
}

export function VitalsCard({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  return <Card title={t("vitals.title")} icon={Activity} testId="visit-vitals">{children}</Card>;
}

export function PreviousVisitsCard({ authFetch, patientId, currentAppointmentId, onOpen }: {
  authFetch: AuthFetch; patientId: string | null; currentAppointmentId: string; onOpen: (appointmentId: string) => void;
}) {
  const { t, locale } = useLocale();
  const [visits, setVisits] = useState<VisitHistoryEntry[] | "failed" | null>(null);
  useEffect(() => {
    if (patientId === null) return;
    let cancelled = false;
    void loadVisitHistory(authFetch, patientId).then((rows) => { if (!cancelled) setVisits(rows); }).catch(() => { if (!cancelled) setVisits("failed"); });
    return () => { cancelled = true; };
  }, [authFetch, patientId]);
  const latest = Array.isArray(visits) ? previousVisits(visits, currentAppointmentId).slice(0, 3) : [];

  return (
    <Card title={t("history.title")} icon={History} testId="visit-previous">
      {visits === "failed" ? <p className="text-sm text-danger">{t("visit.previous.failed")}</p>
        : visits === null ? null
          : latest.length === 0 ? <p className="text-sm text-ink-muted">{t("history.none")}</p> : (
            <ul className="grid gap-2">
              {latest.map((visit) => (
                <li key={visit.id} data-testid={`previous-visit-${visit.id}`} className="rounded-xl border border-border px-3 py-2">
                  <p className="numeric text-sm font-semibold text-ink">{formatDate(visit.visitDate, locale, NUMERIC_DATE)}</p>
                  <p className="text-xs text-ink-muted">{visit.serviceName ?? "—"}<span className="ms-3">{visit.doctorName ?? "—"}</span></p>
                  <button type="button" className="mt-1 text-sm font-medium text-primary underline-offset-4 hover:underline" onClick={() => onOpen(visit.appointmentId as string)}>
                    {t("visit.previous.open")}
                  </button>
                </li>
              ))}
            </ul>
          )}
    </Card>
  );
}
