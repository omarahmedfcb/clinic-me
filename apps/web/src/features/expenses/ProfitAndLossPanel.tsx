// EXPENSES-DESIGN: the profit-and-loss statement, cash basis. Refunds are shown only where a branch can be held to them; the pie and
// the table read the same report, so both follow the range and the branch.
import { PieChart as PieIcon, Printer, Scale, TrendingDown, TrendingUp, Undo2, Wallet, type LucideIcon } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { StatCell, type Tone } from "../../design-system/StatTiles.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { cx } from "../../lib/cx.ts";
import { ExpensePie } from "./ExpensePie.tsx";
import { categoryLabel, type ProfitAndLoss } from "./expenses-api.ts";

type Line = ProfitAndLoss["categories"][number];

export function ProfitAndLossPanel({ report, onOpenCategory, onPrint }: { report: ProfitAndLoss; onOpenCategory: (categoryId: string) => void; onPrint: () => void }) {
  const { t, locale } = useLocale();
  const money = (minor: number) => formatMinor(minor, report.currency, locale);
  const columns: Column<Line>[] = [
    {
      key: "category", header: t("expenses.category"),
      render: (row) => (
        <button type="button" className="font-semibold text-primary underline-offset-2 hover:underline" onClick={() => onOpenCategory(row.categoryId)} data-testid={`pnl-open-${row.key ?? row.categoryId}`}>
          {categoryLabel(t, row)}
        </button>
      ),
    },
    { key: "amount", header: t("expenses.amount"), align: "end", render: (row) => <span className="numeric">{money(row.amountMinor)}</span> },
    { key: "share", header: t("pnl.share"), align: "end", render: (row) => <span className="numeric">{row.sharePercent}%</span> },
    { key: "count", header: t("pnl.count"), align: "end", render: (row) => <span className="numeric">{row.count}</span> },
  ];
  const figures: Array<{ label: string; value: string; testId: string; icon: LucideIcon; tone: Tone; plainText?: boolean }> = [
    { label: t("pnl.income"), value: money(report.incomeMinor), testId: "pnl-income", icon: TrendingUp, tone: "success" },
    { label: t("pnl.refunds"), value: report.refundsMinor === null ? t("pnl.refundsNotAttributable") : money(-report.refundsMinor), testId: "pnl-refunds",
      icon: Undo2, tone: "warning", plainText: report.refundsMinor === null },
    { label: t("pnl.expenses"), value: money(-report.expensesMinor), testId: "pnl-expenses", icon: TrendingDown, tone: "danger" },
    { label: t("pnl.net"), value: money(report.netMinor), testId: "pnl-net", icon: Wallet, tone: "primary" },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Card title={t("expenses.tab.pnl")} subtitle={t("pnl.cashBasis")} icon={Scale} order={0} padded={false}
        actions={<Button variant="secondary" icon={<Printer size={16} aria-hidden="true" />} onClick={onPrint} data-testid="pnl-print">{t("pnl.print")}</Button>}>
        <div className="grid grid-cols-1 sm:grid-cols-2" data-testid="pnl-figures">
          {figures.map((figure, index) => (
            <div key={figure.testId} className={cx(index >= 2 && "sm:border-t sm:border-border", index >= 1 && "max-sm:border-t max-sm:border-border")}>
              <StatCell label={figure.label} icon={figure.icon} tone={figure.tone} testId={`${figure.testId}-cell`} first={index % 2 === 0}
                value={<span data-testid={figure.testId} className={figure.plainText === true ? "block text-sm font-normal text-ink-muted" : undefined}>{figure.value}</span>} />
            </div>
          ))}
        </div>
      </Card>
      <div className="grid gap-4 min-[1200px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card title={t("pnl.chartTitle")} icon={PieIcon} order={1}>
          <ExpensePie report={report} />
        </Card>
        <Card title={t("pnl.expenses")} icon={TrendingDown} order={2} padded={false}>
          <DataTable banded columns={columns} rows={report.categories} rowKey={(row) => row.categoryId}
            empty={<EmptyState icon={TrendingDown} title={t("pnl.expenses")} message={t("pnl.chartEmpty")} />} />
        </Card>
      </div>
    </div>
  );
}
