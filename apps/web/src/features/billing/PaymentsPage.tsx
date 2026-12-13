// «المدفوعات» — R2. One screen, three readings of it: reception works the list, a flagged doctor
// works their own patients' half of it, and an admin reads the day without being able to take it.

import { useEffect, useState, type ReactNode } from "react";
import { Banknote, FileText, Hourglass, ReceiptText, Scale, Tag, Wallet } from "lucide-react";
import { Avatar } from "../../design-system/Avatar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { StatCell, StatStrip } from "../../design-system/StatTiles.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { loadPaymentsOverview, type PaymentsOverview } from "./billing-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type Charge = PaymentsOverview["charges"][number];
type Receipt = PaymentsOverview["receipts"][number];

function Person({ name, meta }: { name: string; meta?: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar name={name} src={null} size="sm" />
      <span className="min-w-0">
        <bdi className="block truncate font-semibold text-ink">{name}</bdi>
        {meta !== undefined && <span className="block truncate text-xs text-ink-subtle">{meta}</span>}
      </span>
    </span>
  );
}

export function PaymentsPage({
  authFetch,
  currency,
  onOpenCharge,
}: {
  authFetch: AuthFetch;
  currency: string;
  /** The desk, which is where issuing and collecting actually happen. */
  onOpenCharge: (chargeId: string) => void;
}) {
  const { t, locale } = useLocale();
  const [overview, setOverview] = useState<PaymentsOverview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void loadPaymentsOverview(authFetch).then((value) => {
      if (cancelled) return;
      setOverview(value);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [authFetch]);

  const money = (minor: number): string => formatMinor(minor, currency, locale);

  if (loading) return <p className="p-6 text-sm text-ink-muted">{t("payments.loading")}</p>;

  const chargeColumns: Column<Charge>[] = [
    { key: "patient", header: t("payments.column.patient"), render: (charge) => <Person name={charge.patientName} /> },
    { key: "doctor", header: t("payments.column.doctor"), render: (charge) => <bdi className="text-ink-muted">{charge.doctorName}</bdi> },
    { key: "paid", header: t("payments.paid"), align: "end", render: (charge) => <span className="numeric text-ink">{money(charge.paidMinor)}</span> },
    { key: "balance", header: t("payments.balance"), align: "end", render: (charge) => <span className="numeric font-semibold text-ink">{money(charge.balanceMinor)}</span> },
    ...(overview?.mayCollect === true ? [{
      key: "action", header: t("payments.column.action"), align: "end" as const, render: (charge: Charge) => (
        <Button size="sm" variant="secondary" icon={<Wallet size={16} aria-hidden="true" />} data-testid={`open-${charge.chargeId}`}
          onClick={() => onOpenCharge(charge.chargeId)}>{t("payments.open")}</Button>
      ),
    }] : []),
  ];
  const receiptColumns: Column<Receipt>[] = [
    { key: "number", header: t("payments.receiptNo"), render: (receipt) => <span className="numeric font-semibold">{receipt.receiptNumberPrinted}</span> },
    { key: "patient", header: t("payments.column.patient"), render: (receipt) => <Person name={receipt.patientName} /> },
    { key: "method", header: t("payments.column.method"), render: (receipt) => <span className="text-ink-muted">{t(`payment.method.${receipt.method}` as TranslationKey)}</span> },
    { key: "amount", header: t("payments.column.amount"), align: "end", render: (receipt) => <span className="numeric text-ink">{money(receipt.amountMinor)}</span> },
  ];

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-4" data-testid="payments-page">
      <PageHeader level={1} icon={Wallet} title={t("payments.title")} subtitle={overview === null ? undefined : <span className="numeric">{overview.day}</span>} />

      {overview !== null && !overview.mayCollect && (
        <p className="text-xs text-ink-muted" data-testid="payments-read-only">{t("payments.readOnly")}</p>
      )}

      <StatStrip testId="payments-summary" stackOnMobile>
        <StatCell testId="collected-today" icon={Banknote} tone="success" label={t("payments.collectedToday")}
          value={overview === null ? null : money(overview.collectedTodayMinor)} />
        <StatCell testId="outstanding" icon={Hourglass} tone="warning" label={t("payments.outstanding")}
          value={overview === null ? null : money(overview.outstandingMinor)} />
      </StatStrip>

      {overview === null ? (
        <Card order={1}><EmptyState icon={Wallet} title={t("home.couldNotLoad")} message={t("payments.loadFailed")} /></Card>
      ) : (
        <div className="grid items-start gap-4 min-[1200px]:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-4">
            <Card title={t("payments.charges")} icon={FileText} padded={false} order={1}>
              <div data-testid="payments-charges">
                <DataTable banded columns={chargeColumns} rows={overview.charges} rowKey={(charge) => charge.chargeId} caption={t("payments.charges")}
                  empty={<EmptyState icon={FileText} title={t("payments.charges")} message={t("payments.noCharges")} />} />
              </div>
            </Card>
            <Card title={t("payments.receipts")} icon={ReceiptText} padded={false} order={2}>
              <div data-testid="payments-receipts">
                <DataTable banded columns={receiptColumns} rows={overview.receipts} rowKey={(receipt) => receipt.paymentId} caption={t("payments.receipts")}
                  empty={<EmptyState icon={ReceiptText} title={t("payments.receipts")} message={t("payments.noReceipts")} />} />
              </div>
            </Card>
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <Card title={t("payments.byMethod")} icon={Banknote} order={3}>
              <ul className="grid gap-2 text-sm" data-testid="by-method">
                {overview.byMethod.map((row) => (
                  <li key={row.method} className="flex items-baseline justify-between gap-3">
                    <span className="text-ink-muted">{t(`payment.method.${row.method}` as TranslationKey)}</span>
                    <span className="numeric font-semibold text-ink">{money(row.totalMinor)}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title={t("payments.adjustments")} icon={Scale} order={4}>
              {overview.adjustments.length === 0 ? (
                <p className="text-sm text-ink-muted">{t("payments.noAdjustments")}</p>
              ) : (
                <ul className="grid gap-3 text-sm" data-testid="payments-adjustments">
                  {overview.adjustments.map((row) => (
                    <li key={row.visitId} className="flex items-start justify-between gap-3">
                      <Person name={row.patientName} meta={row.reason === null ? row.doctorName : `${row.doctorName} · ${row.reason}`} />
                      <span className="numeric shrink-0 text-ink">{money(row.amountMinor)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title={t("payments.aboveCeiling")} icon={Tag} order={5}>
              {overview.aboveCeiling.length === 0 ? (
                <p className="text-sm text-ink-muted">{t("payments.noAboveCeiling")}</p>
              ) : (
                <ul className="grid gap-3 text-sm" data-testid="payments-above-ceiling">
                  {overview.aboveCeiling.map((row) => (
                    <li key={row.chargeId} className="flex items-start justify-between gap-3">
                      <Person name={row.patientName} meta={row.authorisedBy ?? undefined} />
                      <span className="numeric shrink-0 text-ink">{money(-row.discountMinor)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </main>
  );
}
