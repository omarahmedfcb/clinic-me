// EXPENSES-DESIGN §7.9 (2026-11-22): the expenses' distribution by category as a pie (design-system/PieChart.tsx), each category named
// with the report's own share.
import { PieChart } from "../../design-system/PieChart.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { categoryLabel, type ProfitAndLoss } from "./expenses-api.ts";

export { slicePath } from "../../design-system/PieChart.tsx";

export function ExpensePie({ report }: { report: ProfitAndLoss }) {
  const { t } = useLocale();
  const rows = report.categories.map((row) => ({ key: row.categoryId, label: categoryLabel(t, row), amount: row.amountMinor, sharePercent: row.sharePercent }));
  return <PieChart rows={rows} testId="pnl-pie" empty={t("pnl.chartEmpty")} />;
}
