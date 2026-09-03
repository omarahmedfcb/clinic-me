import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { formatMinor, intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useSession } from "../auth/session.tsx";
import {
  loadAppointmentHistory,
  loadBalance,
  loadPatient,
  loadVisitHistory,
  type AppointmentHistoryEntry,
  type OutstandingBalance,
  type PatientProfile,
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
}

export function PatientDetailPage({ patientId, onBack }: { patientId: string; onBack: () => void }) {
  const { t, locale } = useLocale();
  const { me, authFetch } = useSession();

  const [data, setData] = useState<DetailData | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setFailed(false);
    try {
      const [patient, balance, appointments, visits] = await Promise.all([
        loadPatient(authFetch, patientId),
        loadBalance(authFetch, patientId),
        loadAppointmentHistory(authFetch, patientId),
        loadVisitHistory(authFetch, patientId),
      ]);
      setData({ patient, balance, appointments, visits });
    } catch {
      setFailed(true);
    }
  }, [authFetch, patientId]);

  useEffect(() => {
    void load();
  }, [load]);

  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(intlLocale(locale), { year: "numeric", month: "short", day: "numeric" }),
    [locale],
  );

  const appointmentColumns = useMemo<Column<AppointmentHistoryEntry>[]>(
    () => [
      {
        key: "date",
        header: t("patients.detail.date"),
        render: (row) => <span className="numeric">{dateFormat.format(new Date(row.scheduledStart))}</span>,
      },
      { key: "doctor", header: t("patients.detail.doctor"), render: (row) => row.doctorName ?? "—" },
      { key: "service", header: t("patients.detail.service"), render: (row) => row.serviceName ?? "—" },
      { key: "status", header: t("patients.detail.status"), render: (row) => row.status },
    ],
    [t, dateFormat],
  );

  const visitColumns = useMemo<Column<VisitHistoryEntry>[]>(
    () => [
      {
        key: "date",
        header: t("patients.detail.date"),
        render: (row) => <span className="numeric">{dateFormat.format(new Date(row.visitDate))}</span>,
      },
      { key: "doctor", header: t("patients.detail.doctor"), render: (row) => row.doctorName ?? "—" },
      { key: "service", header: t("patients.detail.service"), render: (row) => row.serviceName ?? "—" },
      {
        key: "followUp",
        header: t("patients.detail.followUp"),
        render: (row) =>
          row.followUpDate === null ? (
            "—"
          ) : (
            <span className="numeric">{dateFormat.format(new Date(row.followUpDate))}</span>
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

  const { patient, balance, appointments, visits } = data;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <div>
        <Button variant="secondary" onClick={onBack}>
          {t("patients.detail.back")}
        </Button>
      </div>

      <Card
        title={patient.fullNameAr}
        subtitle={patient.fullNameEn ?? undefined}
      >
        <dl className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
          <Row label={t("patients.detail.phone")} value={patient.phoneE164} numeric />
          {patient.secondaryPhone !== null && (
            <Row label={t("patients.detail.phone2")} value={patient.secondaryPhone} numeric />
          )}
          {patient.dateOfBirth !== null && (
            <Row
              label={t("patients.detail.dateOfBirth")}
              value={dateFormat.format(new Date(patient.dateOfBirth))}
              numeric
            />
          )}
          {patient.gender !== null && <Row label={t("patients.detail.gender")} value={patient.gender} />}
          {patient.address !== null && <Row label={t("patients.detail.address")} value={patient.address} />}
          <Row label={t("patients.detail.status")} value={patient.status} />
        </dl>
      </Card>

      <Card title={t("patients.detail.balance")}>
        {/*
          Zero with no payments at all is not "paid up" — nothing has ever been billed. Rendering
          both as the same reassuring zero is the kind of confident wrong answer this project keeps
          finding, so the two are worded differently.
        */}
        {balance.paymentCount === 0 ? (
          <p className="text-sm text-ink-muted">{t("patients.detail.balance.nothingBilled")}</p>
        ) : (
          <p className="numeric text-2xl font-semibold">
            {formatMinor(balance.outstandingMinor, me.currency, locale)}
          </p>
        )}
      </Card>

      <Card title={t("patients.detail.appointments")} padded={false}>
        <DataTable
          columns={appointmentColumns}
          rows={appointments}
          rowKey={(row) => row.id}
          caption={t("patients.detail.appointments")}
          empty={<EmptyState title={t("patients.detail.noAppointments")} message="" />}
        />
      </Card>

      <Card title={t("patients.detail.visits")} subtitle={t("patients.detail.visitsNote")} padded={false}>
        <DataTable
          columns={visitColumns}
          rows={visits}
          rowKey={(row) => row.id}
          caption={t("patients.detail.visits")}
          empty={<EmptyState title={t("patients.detail.noVisits")} message="" />}
        />
      </Card>
    </div>
  );
}

function Row({ label, value, numeric = false }: { label: string; value: string; numeric?: boolean }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className={numeric ? "numeric text-sm" : "text-sm"}>{value}</dd>
    </div>
  );
}
