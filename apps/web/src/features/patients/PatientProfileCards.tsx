// DESIGN-SYSTEM.md v2 stage 3a: the patient file's identity card (initials, name, the D26 badge, the details), its cover groups and
// its household, split from PatientDetailPage.tsx. Both empty household cases stay worded apart: no household, or recorded before households (D28).
import type { ReactNode } from "react";
import { House, Pencil } from "lucide-react";
import { Avatar } from "../../design-system/Avatar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { ageInYears } from "../../domain/age.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { Coverage, Household, PatientProfile } from "./patients-api.ts";

export function PatientIdentityCard({ patient, formatDate, onEdit }: { patient: PatientProfile; formatDate: (iso: string) => string; onEdit?: () => void }) {
  const { t } = useLocale();
  const age = ageInYears(patient.dateOfBirth, new Date());
  return (
    <Card order={0} testId="patient-identity">
      <div className="flex flex-wrap items-start gap-4">
        <Avatar name={patient.fullNameAr} src={null} size="lg" />
        <div className="min-w-0 flex-1">
          <h3 className="font-heading text-xl font-bold text-ink"><bdi>{patient.fullNameAr}</bdi></h3>
          {patient.fullNameEn !== null && <p className="text-sm text-ink-muted">{patient.fullNameEn}</p>}
          {patient.missingIntakeFields.length > 0 && (
            <p data-testid="incomplete-badge" className="mt-1 inline-flex w-fit rounded-full bg-warning-soft px-2 py-0.5 text-[11px] text-warning">
              {t("patients.incomplete")}
            </p>
          )}
        </div>
        {onEdit !== undefined && (
          <Button size="sm" variant="secondary" data-testid="edit-patient-button" icon={<Pencil size={16} aria-hidden="true" />} onClick={onEdit}>
            {t("patients.detail.editButton")}
          </Button>
        )}
      </div>
      <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-3 border-t border-border pt-4 sm:grid-cols-2 xl:grid-cols-3">
        <Row label={t("patients.detail.phone")} value={patient.phoneE164} numeric />
        {patient.secondaryPhone !== null && <Row label={t("patients.detail.phone2")} value={patient.secondaryPhone} numeric />}
        <Row label={t("patients.detail.dateOfBirth")} value={patient.dateOfBirth === null ? t("patients.ageUnknown") : formatDate(patient.dateOfBirth)}
          numeric={patient.dateOfBirth !== null}
          note={patient.dateOfBirth !== null && patient.dateOfBirthEstimated === true
            ? <span className="ms-2 text-xs text-warning" data-testid="birth-date-estimated">{t("patients.birthEstimated")}</span> : undefined} />
        <Row label={t("patients.detail.age")} value={age === null ? t("patients.ageUnknown") : String(age)} numeric={age !== null} />
        {patient.gender !== null && <Row label={t("patients.detail.gender")} value={t(`intake.gender.${patient.gender}` as TranslationKey)} />}
        {patient.address !== null && <Row label={t("patients.detail.address")} value={patient.address} />}
        <Row label={t("patients.detail.status")} value={t(`patient.status.${patient.status}` as TranslationKey)} />
      </dl>
    </Card>
  );
}

function Row({ label, value, numeric = false, note }: { label: string; value: string; numeric?: boolean; note?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="text-sm font-medium text-ink">
        <span className={numeric ? "numeric" : undefined}>{value}</span>
        {note}
      </dd>
    </div>
  );
}

const BADGE = { success: "bg-success-soft text-success", info: "bg-info-soft text-info", muted: "bg-surface-sunken text-ink-muted" } as const;

export function CoverageGroup({ label, rows, tone }: { label: string; rows: Coverage[]; tone: keyof typeof BADGE }) {
  const { t } = useLocale();
  if (rows.length === 0) return null;
  return (
    <div>
      <span className={`inline-flex w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[tone]}`}>{label}</span>
      <ul className="mt-2 flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row.coverageId} className="rounded-xl border border-border bg-surface p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">{row.insurerName}</span>
              <span className="numeric text-xs text-ink-muted">{row.policyNumber}</span>
            </div>
            <div className="numeric text-xs text-ink-subtle">{row.validFrom} — {row.validTo ?? t("patients.insurance.openEnded")}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HouseholdCard({ household, patientId, order }: { household: Household | null; patientId: string; order: number }) {
  const { t } = useLocale();
  const others = (household?.members ?? []).filter((member) => member.id !== patientId);
  return (
    <Card title={t("patients.family.title")} icon={House} order={order}>
      {household === null || others.length === 0 ? (
        <p className="text-sm text-ink-subtle" data-testid="family-empty">{t(household === null ? "patients.family.legacy" : "patients.family.none")}</p>
      ) : (
        <ul className="grid gap-2" data-testid="family-list">
          {others.map((member) => (
            <li key={member.id} className="flex items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2">
              <Avatar name={member.fullNameAr} src={null} size="sm" />
              <bdi className="min-w-0 flex-1 truncate text-sm font-semibold">{member.fullNameAr}</bdi>
              <span className="text-xs text-ink-muted">{t(`intake.rel.${member.relationshipToContact}` as TranslationKey)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
