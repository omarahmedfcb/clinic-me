// EXPENSES-DESIGN §7.9 (2026-11-22): the expenses' distribution by category as a small hand-written SVG pie, as the trends are drawn
// (CHARTS-DESIGN Q1, no charting dependency), its colours the --color-chart-a…h tokens, and a legend naming each category and its share.
import { useLocale } from "../../i18n/locale-context.tsx";
import { categoryLabel, type ProfitAndLoss } from "./expenses-api.ts";

const FILL = ["fill-chart-a", "fill-chart-b", "fill-chart-c", "fill-chart-d", "fill-chart-e", "fill-chart-f", "fill-chart-g", "fill-chart-h"] as const;
const SWATCH = ["bg-chart-a", "bg-chart-b", "bg-chart-c", "bg-chart-d", "bg-chart-e", "bg-chart-f", "bg-chart-g", "bg-chart-h"] as const;
const R = 50;

const point = (turn: number) => [R + R * Math.sin(2 * Math.PI * turn), R - R * Math.cos(2 * Math.PI * turn)] as const;

export function slicePath(from: number, to: number): string {
  const [x1, y1] = point(from);
  const [x2, y2] = point(to);
  return `M ${R} ${R} L ${x1} ${y1} A ${R} ${R} 0 ${to - from > 0.5 ? 1 : 0} 1 ${x2} ${y2} Z`;
}

export function ExpensePie({ report }: { report: ProfitAndLoss }) {
  const { t } = useLocale();
  const slices = report.categories.filter((row) => row.amountMinor > 0).sort((a, b) => b.amountMinor - a.amountMinor);
  if (slices.length === 0) return <p className="text-sm text-ink-muted" data-testid="pnl-pie-empty">{t("pnl.chartEmpty")}</p>;
  let start = 0;
  const drawn = slices.map((row, index) => {
    const turn = row.amountMinor / report.expensesMinor;
    const slice = { row, index, from: start, to: start + turn };
    start += turn;
    return slice;
  });
  const label = drawn.map(({ row }) => `${categoryLabel(t, row)} ${row.sharePercent}%`).join("، ");
  return (
    <figure className="flex flex-wrap items-center gap-6" data-testid="pnl-pie">
      <div dir="ltr" className="w-36 shrink-0">
        <svg viewBox={`0 0 ${2 * R} ${2 * R}`} className="block h-auto w-full" role="img" aria-label={label}>
          {drawn.length === 1
            ? <circle cx={R} cy={R} r={R} className={FILL[0]} data-testid="pnl-pie-slice" />
            : drawn.map(({ row, index, from, to }) => (
              <path key={row.categoryId} d={slicePath(from, to)} className={`${FILL[index % FILL.length]} stroke-surface`} strokeWidth={1} data-testid="pnl-pie-slice" />
            ))}
        </svg>
      </div>
      <ul className="grid gap-1 text-sm text-ink" data-testid="pnl-pie-legend">
        {drawn.map(({ row, index }) => (
          <li key={row.categoryId} className="flex items-center gap-2" data-testid="pnl-pie-legend-row">
            <span className={`inline-block h-3 w-3 rounded-sm ${SWATCH[index % SWATCH.length]}`} aria-hidden="true" />
            <span>{categoryLabel(t, row)}</span>
            <span className="numeric text-ink-muted">{row.sharePercent}%</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
