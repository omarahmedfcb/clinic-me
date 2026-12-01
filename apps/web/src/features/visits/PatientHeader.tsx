// The visit's patient strip (Q21; DESIGN-SYSTEM.md v2 §5.1): initials, name, sex and age, the allergy pill, the visit's status and date,
// all from the safety summary the screen loads once; «لم تُسجل» only when nobody reviewed the list, since an empty list is not a finding.
import { useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";
import { Avatar } from "../../design-system/Avatar.tsx";
import { StatusPill } from "../../design-system/StatusPill.tsx";
import type { AppointmentStatus } from "../../domain/appointment-status.ts";
import { ageInYears } from "../../domain/age.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { loadPatientHeader, type PatientHeader as Header } from "./draft-api.ts";
import { CompleteIntakeCard } from "./CompleteIntakeCard.tsx";
import type { VisitVitals } from "../pregnancy/AntenatalRow.tsx";
import { RecordsMenu } from "../records/RecordsMenu.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function usePatientHeader(authFetch: AuthFetch, appointmentId: string): { header: Header | null; reload: () => void } {
  const [header, setHeader] = useState<Header | null>(null);
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void loadPatientHeader(authFetch, appointmentId).then((value) => { if (!cancelled) setHeader(value); });
    return () => { cancelled = true; };
  }, [authFetch, appointmentId, reloads]);
  return { header, reload: () => setReloads((n) => n + 1) };
}

export function allergyText(header: Header, t: (key: TranslationKey) => string): { tone: "danger" | "warning" | "plain"; text: string } {
  if (header.allergies.length > 0) return { tone: "danger", text: t("header.allergies").replace("{list}", header.allergies.map((allergy) => allergy.substance).join("، ")) };
  return header.allergiesReviewedAt === null ? { tone: "warning", text: t("header.allergyPill.notReviewed") } : { tone: "plain", text: t("header.noAllergies") };
}

export const ALLERGY_TONES = { danger: "bg-danger-soft text-danger", warning: "bg-amber-soft text-amber-ink", plain: "bg-surface-sunken text-ink-muted" } as const;

export function PatientHeader({ authFetch, appointmentId, header, onReload, status, visitDate, onOpenHistory, vitals, onVitals }: {
  authFetch: AuthFetch; appointmentId: string; header: Header; onReload: () => void; status: AppointmentStatus; visitDate: Date;
  onOpenHistory: () => void; vitals?: VisitVitals; onVitals?: (next: VisitVitals) => void;
}) {
  const { t, locale } = useLocale();
  const years = ageInYears(header.dateOfBirth ?? null, new Date());
  const age = years === null ? t("header.ageUnknown") : t("header.age").replace("{years}", String(years));
  const gender = header.gender === null ? null : t(`header.gender.${header.gender}` as TranslationKey);
  const allergy = allergyText(header, t);

  return (
    <header data-testid="patient-header" className="sticky top-0 z-10 mb-4 rounded-card border border-border/70 bg-surface-raised px-card-x py-card-y shadow-card">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={header.fullNameAr} src={null} size="header" />
          <div className="min-w-0">
            <p className="font-heading text-lg font-bold text-ink">
              <button type="button" className="text-start underline-offset-4 hover:text-primary hover:underline" onClick={onOpenHistory} data-testid="patient-history-open">
                {header.fullNameAr}
              </button>
            </p>
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-ink-muted">
              {gender !== null && <span>{gender}</span>}
              <span>
                {age}
                {header.dateOfBirth !== null && header.dateOfBirthEstimated === true && (
                  <span className="ms-2 text-xs text-warning" data-testid="header-birth-estimated">{t("patients.birthEstimated")}</span>
                )}
              </span>
              <span dir="ltr">{header.phoneE164}</span>
            </p>
          </div>
        </div>
        <p data-testid={allergy.tone === "danger" ? "allergy-alert" : "allergy-pill"} data-tone={allergy.tone} role={allergy.tone === "danger" ? "alert" : undefined}
          className={`rounded-full px-3 py-1 text-sm font-semibold ${ALLERGY_TONES[allergy.tone]}`}>
          {allergy.text}
        </p>
        <div className="ms-auto flex flex-wrap items-center gap-3">
          <StatusPill status={status} />
          <span data-testid="visit-date" className="numeric inline-flex items-center gap-1.5 text-sm text-ink-muted">
            <CalendarDays size={16} aria-hidden="true" />{formatDate(visitDate.toISOString(), locale, NUMERIC_DATE)}
          </span>
          <RecordsMenu authFetch={authFetch} patientId={header.patientId} appointmentId={appointmentId} vitals={vitals} onVitals={onVitals} />
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
        <span>{t("header.visits").replace("{count}", String(header.visitCount))}</span>
        <span>{header.lastVisitAt === null ? t("header.noVisits") : t("header.lastVisit").replace("{at}", formatDate(header.lastVisitAt, locale, NUMERIC_DATE))}</span>
        <span>
          {header.coverage.standing === "NONE"
            ? t("header.coverage.NONE")
            : t(`header.coverage.${header.coverage.standing}` as TranslationKey).replace("{insurer}", header.coverage.insurerName ?? "")}
        </span>
      </div>

      <CompleteIntakeCard authFetch={authFetch} patientId={header.patientId} missing={header.missingIntakeFields} dateOfBirth={header.dateOfBirth}
        gender={header.gender} phoneE164={header.phoneE164} onSaved={onReload} />
    </header>
  );
}
