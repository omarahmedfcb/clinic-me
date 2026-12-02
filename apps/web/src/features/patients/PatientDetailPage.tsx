import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, CalendarDays, ClipboardList, ShieldCheck, Users, Wallet } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { FamilyLinks } from "./FamilyLinks.tsx";
import { AddCoverageForm } from "./AddCoverageForm.tsx";
import { EditPatientCard } from "./EditPatientCard.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { StatusPill } from "../../design-system/StatusPill.tsx";
import type { AppointmentStatus } from "../../domain/appointment-status.ts";
import { WhatsAppConsentPanel } from "./WhatsAppConsentPanel.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { dateFormatter } from "../../i18n/time.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useSession } from "../auth/session.tsx";
import { CreditPanel } from "../billing/CreditPanel.tsx";
import { ArchiveSummaryLine } from "../archive/ArchiveSummaryLine.tsx";
import { CoverageGroup, HouseholdCard, PatientIdentityCard } from "./PatientProfileCards.tsx";
import {
  loadAppointmentHistory,
  loadHousehold,
  type Household,
  loadInsurance,
  loadBalance,
  loadPatient,
  loadVisitHistory,
  type AppointmentHistoryEntry,
  type OutstandingBalance,
  type PatientProfile,
  type PatientCoverage,
  type VisitHistoryEntry,
} from "./patients-api.ts";

/**
 * The patient detail screen — `PHASE-3.md` Q18, ruled by the founder on 2026-09-01 and unbuilt
 * until now. Its backend shipped across Phase 1 and PR #45; the screen did not exist on any branch.
 *
 * **On it, by ruling:** identity, contact, visit history *metadata*, appointment history,
 * outstanding balance. **Not on it, by the same ruling:** editing, clinical content, attachments.
 *
 * ## The §8 boundary is the point of this screen
 *
 * This is the first surface on which the clinical visibility split becomes visible to a user.
 * Reception sees visit **dates, doctor, service, status, follow-up** and never diagnosis, plan,
 * notes or prescription items — and the mechanism is that those live on different endpoints under
 * `visits.readContent`, which is NONE for OWNER, ADMIN and RECEPTIONIST. Nothing on this page
 * filters a clinical field out of a response; it never receives one.
 *
 * ## Two things deliberately absent
 *
 * **No edit controls.** Q18 says "not on it: editing" in as many words. `PATCH /patients/:id`
 * exists for reception to correct demographics, and wiring it here would be building past the
 * ruling — flagged for the founder rather than assumed either way.
 *
 * **No transfer state.** `PHASE-3.md` Q19 asks whether a pending transfer belongs on this screen
 * and is still OPEN. The recommendation there is yes; until it is ruled, a screen that showed it
 * would be inventing the answer.
 */

interface DetailData {
  patient: PatientProfile;
  balance: OutstandingBalance;
  appointments: AppointmentHistoryEntry[];
  visits: VisitHistoryEntry[];
  /** `null` when the caller lacks `patients.write` — the block is omitted, not an error. */
  insurance: PatientCoverage | null;
}

export function PatientDetailPage({ patientId, onBack }: { patientId: string; onBack: () => void }) {
  const { t, locale } = useLocale();
  const { me, authFetch } = useSession();
  // Q42: reception edits what it already reads. `patients.write` is the capability the API uses.
  const canWrite = me.permissions["patients.write"] !== "none";
  const [editing, setEditing] = useState(false);

  const [data, setData] = useState<DetailData | null>(null);
  const [failed, setFailed] = useState(false);
  /**
   * `null` covers two different things and the section says which: no household on this number, and
   * a patient recorded before intake linked records to households at all (D28). Legacy rows carry
   * no `contact_id`, so this must render, not throw.
   */
  const [household, setHousehold] = useState<Household | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setFailed(false);
    try {
      const [patient, balance, appointments, visits, insurance] = await Promise.all([
        loadPatient(authFetch, patientId),
        loadBalance(authFetch, patientId),
        loadAppointmentHistory(authFetch, patientId),
        loadVisitHistory(authFetch, patientId),
        loadInsurance(authFetch, patientId),
      ]);
      setData({ patient, balance, appointments, visits, insurance });
      // Separate from the Promise.all above: a household lookup that fails must not blank the whole
      // record. It returns null on any non-OK response, so this cannot reject.
      setHousehold(await loadHousehold(authFetch, patient.phoneE164));
    } catch {
      setFailed(true);
    }
  }, [authFetch, patientId]);

  useEffect(() => {
    void load();
  }, [load]);

  const dateFormat = useMemo(
    () => dateFormatter(locale),
    [locale],
  );

  const appointmentColumns = useMemo<Column<AppointmentHistoryEntry>[]>(
    () => [
      {
        key: "date",
        header: t("patients.detail.date"),
        render: (row) => <span className="numeric font-semibold">{dateFormat.format(row.scheduledStart)}</span>,
      },
      { key: "doctor", header: t("patients.detail.doctor"), render: (row) => <bdi>{row.doctorName ?? "—"}</bdi> },
      { key: "service", header: t("patients.detail.service"), render: (row) => row.serviceName ?? "—" },
      {
        key: "status",
        header: t("patients.detail.status"),
        render: (row) => <StatusPill status={row.status as AppointmentStatus} />,
      },
    ],
    [t, dateFormat],
  );

  const visitColumns = useMemo<Column<VisitHistoryEntry>[]>(
    () => [
      {
        key: "date",
        header: t("patients.detail.date"),
        render: (row) => <span className="numeric font-semibold">{dateFormat.format(row.visitDate)}</span>,
      },
      { key: "doctor", header: t("patients.detail.doctor"), render: (row) => <bdi>{row.doctorName ?? "—"}</bdi> },
      { key: "service", header: t("patients.detail.service"), render: (row) => row.serviceName ?? "—" },
      {
        key: "followUp",
        header: t("patients.detail.followUp"),
        render: (row) =>
          row.followUpDate === null ? (
            "—"
          ) : (
            <span className="numeric">{dateFormat.format(row.followUpDate)}</span>
          ),
      },
    ],
    [t, dateFormat],
  );

  if (failed) {
    return (
      <EmptyState
        title={t("patients.detail.loadFailed")}
        message=""
        action={<Button onClick={() => void load()}>{t("patients.retry")}</Button>}
      />
    );
  }

  if (data === null) return <Spinner />;

  const { patient, balance, appointments, visits, insurance } = data;
  const back = (onClick: () => void) => (
    <div>
      <Button variant="secondary" size="sm" icon={<ArrowRight size={16} aria-hidden="true" className="ltr:rotate-180" />} onClick={onClick}>
        {t("patients.detail.back")}
      </Button>
    </div>
  );

  if (editing) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        {back(() => setEditing(false))}
        <EditPatientCard
          authFetch={authFetch}
          patient={patient}
          onSaved={() => {
            setEditing(false);
            void load();
          }}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4" data-testid="patient-file">
      {back(onBack)}

      <PatientIdentityCard patient={patient} formatDate={(iso) => dateFormat.format(iso)} onEdit={canWrite ? () => setEditing(true) : undefined} />

      <div className="grid items-start gap-4 min-[1200px]:grid-cols-[340px_minmax(0,1fr)]" data-testid="patient-file-columns">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title={t("patients.detail.balance")} icon={Wallet} order={1}>
            {/* Zero with no payments is not "paid up": nothing has ever been billed, so the two are worded apart. */}
            {balance.paymentCount === 0 ? (
              <p className="text-sm text-ink-muted">{t("patients.detail.balance.nothingBilled")}</p>
            ) : (
              <p className="numeric font-heading text-2xl font-bold text-primary">
                {formatMinor(balance.outstandingMinor, me.currency, locale)}
              </p>
            )}
          </Card>

          {/* Lapsed cover is shown, not hidden, and future cover for the mirror reason (Q18); recording it is Q42. */}
          {insurance !== null && (
            <Card title={t("patients.detail.insurance")} icon={ShieldCheck} order={2}>
              {insurance.active.length === 0 &&
              insurance.lapsed.length === 0 &&
              insurance.future.length === 0 ? (
                <p className="text-sm text-ink-subtle">{t("patients.insurance.none")}</p>
              ) : (
                <div className="flex flex-col gap-4">
                  <CoverageGroup label={t("patients.insurance.ACTIVE")} rows={insurance.active} tone="success" />
                  <CoverageGroup label={t("patients.insurance.FUTURE")} rows={insurance.future} tone="info" />
                  <CoverageGroup label={t("patients.insurance.LAPSED")} rows={insurance.lapsed} tone="muted" />
                </div>
              )}
              {canWrite && (
                <AddCoverageForm authFetch={authFetch} patientId={patient.id} onAdded={() => void load()} />
              )}
            </Card>
          )}

          <WhatsAppConsentPanel authFetch={authFetch} patientId={patient.id} canRevoke={canWrite} />

          {/* Clinic credit (ruling 5): read by whoever may read payments, refunded by whoever may record money. */}
          {me.permissions["payments.read"] !== "none" && (
            <CreditPanel
              authFetch={authFetch}
              patientId={patient.id}
              currency={me.currency}
              allowRefund={me.permissions["payments.record"] !== "none"}
            />
          )}

          <Card title={t("family.title")} icon={Users} order={3}>
            <FamilyLinks patientId={data.patient.id} />
          </Card>

          <HouseholdCard household={household} patientId={data.patient.id} order={4} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card title={t("patients.detail.appointments")} icon={CalendarDays} padded={false} order={5}>
            <DataTable
              banded
              columns={appointmentColumns}
              rows={appointments}
              rowKey={(row) => row.id}
              caption={t("patients.detail.appointments")}
              empty={<EmptyState icon={CalendarDays} title={t("patients.detail.noAppointments")} message="" />}
            />
          </Card>

          <ArchiveSummaryLine authFetch={authFetch} patientId={patientId} />

          <Card title={t("patients.detail.visits")} subtitle={t("patients.detail.visitsNote")} icon={ClipboardList} padded={false} order={6}>
            <DataTable
              banded
              columns={visitColumns}
              rows={visits}
              rowKey={(row) => row.id}
              caption={t("patients.detail.visits")}
              empty={<EmptyState icon={ClipboardList} title={t("patients.detail.noVisits")} message="" />}
            />
          </Card>
        </div>
      </div>
    </div>
  );
}
