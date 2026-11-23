// EXPENSES-DESIGN: the profit-and-loss statement, cash basis. Refunds are shown only where a branch can be held to them; the pie and
// the table read the same report, so both follow the range and the branch.
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, type Column } from "../../design-system/display.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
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
        <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => onOpenCategory(row.categoryId)} data-testid={`pnl-open-${row.key ?? row.categoryId}`}>
          {categoryLabel(t, row)}
        </button>
      ),
    },
    { key: "amount", header: t("expenses.amount"), align: "end", render: (row) => <span className="numeric">{money(row.amountMinor)}</span> },
    { key: "share", header: t("pnl.share"), align: "end", render: (row) => <span className="numeric">{row.sharePercent}%</span> },
    { key: "count", header: t("pnl.count"), align: "end", render: (row) => <span className="numeric">{row.count}</span> },
  ];
  const line = (label: string, value: string, testId: string, strong = false) => (
    <div className={`flex justify-between py-2 ${strong ? "border-t border-border font-semibold" : ""}`}>
      <span>{label}</span>
      <span className="numeric" data-testid={testId}>{value}</span>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <Card title={t("expenses.tab.pnl")} subtitle={t("pnl.cashBasis")} actions={<Button variant="secondary" onClick={onPrint} data-testid="pnl-print">{t("pnl.print")}</Button>}>
        {line(t("pnl.income"), money(report.incomeMinor), "pnl-income")}
        {line(t("pnl.refunds"), report.refundsMinor === null ? t("pnl.refundsNotAttributable") : money(-report.refundsMinor), "pnl-refunds")}
        {line(t("pnl.expenses"), money(-report.expensesMinor), "pnl-expenses")}
        {line(t("pnl.net"), money(report.netMinor), "pnl-net", true)}
      </Card>
      <Card title={t("pnl.chartTitle")}>
        <ExpensePie report={report} />
      </Card>
      <Card title={t("pnl.expenses")}>
        <DataTable columns={columns} rows={report.categories} rowKey={(row) => row.categoryId} />
      </Card>
    </div>
  );
}
