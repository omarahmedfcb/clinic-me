// «تقارير المدفوعات» — Phase 5 PR 14. A day or a month: what came in, what is still owed, per
// doctor, plus the two things an admin oversees — price adjustments and discounts above the ceiling.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Banknote, BadgePercent, ChartPie, Hourglass, Scale, Stethoscope, Wallet, type LucideIcon } from "lucide-react";
import { Avatar } from "../../design-system/Avatar.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { PieChart } from "../../design-system/PieChart.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { StatCell, StatStrip } from "../../design-system/StatTiles.tsx";
import { FilterPills } from "../../design-system/table-controls.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import {
  loadPaymentsReport,
  type DoctorTotals,
  type PaymentsReport,
  type ReportPeriod,
} from "./reports-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

const patientCell = (name: string): ReactNode => (
  <span className="flex items-center gap-2"><Avatar name={name} src={null} size="sm" /><bdi className="font-semibold">{name}</bdi></span>
);

function TableCard<Row>({ title, icon, testId, order, columns, rows, rowKey, none }: {
  title: string; icon: LucideIcon; testId: string; order: number; columns: Column<Row>[]; rows: Row[]; rowKey: (row: Row) => string; none: string;
}) {
  return (
    <Card title={title} icon={icon} padded={false} order={order}>
      <div data-testid={testId}>
        <DataTable banded columns={columns} rows={rows} rowKey={rowKey} caption={title} empty={<EmptyState icon={icon} title={title} message={none} />} />
      </div>
    </Card>
  );
}

export function ReportsPage({ authFetch, currency, showPies = false, embedded = false }: { authFetch: AuthFetch; currency: string; showPies?: boolean; embedded?: boolean }) {
  const { t, locale } = useLocale();
  // MONTH, not DAY, ruled 2026-09-14: a day with no receipts yet is every morning, and zeroes read as broken.
  const [period, setPeriod] = useState<ReportPeriod>("MONTH");
  const [on, setOn] = useState("");
  const [report, setReport] = useState<PaymentsReport | null>(null);
  const [failed, setFailed] = useState(false);

  const money = (minor: number): string => formatMinor(minor, currency, locale);

  const load = useCallback(async () => {
    try {
      setReport(await loadPaymentsReport(authFetch, { period, on }));
      setFailed(false);
    } catch {
      setReport(null);
      setFailed(true);
    }
  }, [authFetch, period, on]);

  useEffect(() => {
    void load();
  }, [load]);

  const choosePeriod = (next: ReportPeriod): void => {
    setPeriod(next);
    setOn((current) =>
      current === "" ? "" : next === "MONTH" ? current.slice(0, 7) : `${current.slice(0, 7)}-01`,
    );
  };

  const doctorColumns: Column<DoctorTotals>[] = [
    { key: "doctor", header: t("reports.doctor"), render: (row) => <bdi className="font-semibold">{row.doctorName}</bdi> },
    { key: "collected", header: t("reports.collected"), align: "end", render: (row) => <span className="numeric">{money(row.collectedMinor)}</span> },
    { key: "charged", header: t("reports.charged"), align: "end", render: (row) => <span className="numeric">{money(row.chargedMinor)}</span> },
    { key: "outstanding", header: t("reports.outstanding"), align: "end", render: (row) => <span className="numeric">{money(row.outstandingMinor)}</span> },
    { key: "charges", header: t("reports.chargeCount"), align: "end", render: (row) => <span className="numeric">{row.charges}</span> },
  ];
  const range = report === null ? "" : t("reports.range").replace("{from}", report.from).replace("{to}", report.to);

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-4">
      {embedded ? <p className="text-sm text-ink-muted">{t("reports.subtitle")}</p> : <PageHeader level={1} icon={ChartPie} title={t("reports.title")} subtitle={t("reports.subtitle")} />}

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div role="group" aria-label={t("reports.period")} className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">{t("reports.period")}</span>
            <FilterPills value={period} onChange={choosePeriod} testId="report-period"
              options={(["DAY", "MONTH"] as const).map((value) => ({ value, label: t(`reports.period.${value}` as TranslationKey) }))} />
          </div>
          <div className="min-w-48">
            <TextInput label={t("reports.on")} type={period === "MONTH" ? "month" : "date"} numeric value={on} data-testid="report-on"
              onChange={(event) => setOn(event.target.value)} />
          </div>
        </div>
      </Card>

      {failed ? (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" data-testid="report-failed">{t("reports.loadFailed")}</p>
      ) : report === null ? (
        <Spinner />
      ) : (
        <div className="flex flex-col gap-4" data-testid="report">
          {report.scope === "OWN" && <p className="text-xs text-ink-muted" data-testid="report-own-scope">{t("reports.ownScope")}</p>}

          <StatStrip testId="report-summary">
            <StatCell testId="report-collected" icon={Banknote} tone="success" label={t("reports.collected")} value={money(report.collectedMinor)} />
            <StatCell testId="report-outstanding" icon={Hourglass} tone="warning" label={t("reports.outstanding")} value={money(report.outstandingMinor)} />
          </StatStrip>

          <div className="grid items-start gap-4 min-[1200px]:grid-cols-[320px_minmax(0,1fr)]">
            <Card title={t("payments.byMethod")} subtitle={range} icon={Wallet} order={1}>
              <ul className="flex flex-col gap-2" data-testid="report-by-method">
                {report.byMethod.length === 0 ? (
                  <li className="text-sm text-ink-muted">{t("reports.none")}</li>
                ) : report.byMethod.map((row) => (
                  <li key={row.method} className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-ink-muted">{t(`payment.method.${row.method}` as TranslationKey)}</span>
                    <span className="numeric font-semibold text-ink">{money(row.totalMinor)}</span>
                  </li>
                ))}
              </ul>
            </Card>
            {showPies ? (
              <Card title={t("accounting.income")} subtitle={range} icon={ChartPie} order={2}>
                <div className="grid gap-6 md:grid-cols-2">
                  <PieChart testId="income-by-service" title={t("accounting.byServiceType")} empty={t("reports.none")}
                    rows={(report.byServiceType ?? []).map((row) => ({ key: row.type, label: t(row.type === "NONE" ? "accounting.noVisit" : row.type === "OTHER" ? "accounting.otherLines" : (`services.type.${row.type}` as TranslationKey)), amount: row.totalMinor }))} />
                  <PieChart testId="income-by-doctor" title={t("accounting.byDoctor")} empty={t("reports.none")}
                    rows={report.byDoctor.map((row) => ({ key: row.doctorId, label: row.doctorName, amount: row.collectedMinor }))} />
                </div>
              </Card>
            ) : (
              <TableCard title={t("reports.byDoctor")} icon={Stethoscope} testId="report-by-doctor" order={2} columns={doctorColumns} rows={report.byDoctor}
                rowKey={(row) => row.doctorId} none={t("reports.none")} />
            )}
          </div>

          {showPies && (
            <TableCard title={t("reports.byDoctor")} icon={Stethoscope} testId="report-by-doctor" order={3} columns={doctorColumns} rows={report.byDoctor}
              rowKey={(row) => row.doctorId} none={t("reports.none")} />
          )}

          <TableCard title={t("reports.outstandingList")} icon={Hourglass} testId="report-outstanding-list" order={4} rows={report.outstanding} rowKey={(row) => row.chargeId} none={t("reports.none")}
            columns={[
              { key: "patient", header: t("reports.patient"), render: (row) => patientCell(row.patientName) },
              { key: "doctor", header: t("reports.doctor"), render: (row) => <bdi className="text-ink-muted">{row.doctorName}</bdi> },
              { key: "issuedOn", header: t("reports.issuedOn"), render: (row) => <span className="numeric">{row.issuedOn}</span> },
              { key: "balance", header: t("reports.balance"), align: "end", render: (row) => <span className="numeric font-semibold">{money(row.balanceMinor)}</span> },
            ]} />

          <TableCard title={t("reports.adjustments")} icon={Scale} testId="report-adjustments" order={5} rows={report.adjustments} rowKey={(row) => row.visitId} none={t("reports.none")}
            columns={[
              { key: "patient", header: t("reports.patient"), render: (row) => patientCell(row.patientName) },
              { key: "doctor", header: t("reports.doctor"), render: (row) => <bdi className="text-ink-muted">{row.doctorName}</bdi> },
              { key: "amount", header: t("reports.amount"), align: "end", render: (row) => <span className="numeric">{money(row.amountMinor)}</span> },
              { key: "reason", header: t("reports.reason"), render: (row) => row.reason ?? "—" },
            ]} />

          <TableCard title={t("reports.aboveCeiling")} icon={BadgePercent} testId="report-above-ceiling" order={6} rows={report.aboveCeiling} rowKey={(row) => row.chargeId} none={t("reports.none")}
            columns={[
              { key: "patient", header: t("reports.patient"), render: (row) => patientCell(row.patientName) },
              { key: "doctor", header: t("reports.doctor"), render: (row) => <bdi className="text-ink-muted">{row.doctorName}</bdi> },
              { key: "discount", header: t("reports.discount"), align: "end", render: (row) => <span className="numeric">{money(row.discountMinor)}</span> },
              { key: "reason", header: t("reports.reason"), render: (row) => row.reason ?? "—" },
              { key: "authorisedBy", header: t("reports.authorisedBy"), render: (row) => row.authorisedBy ?? "—" },
            ]} />
        </div>
      )}
    </main>
  );
}
