// A small hand-written SVG pie (CHARTS-DESIGN Q1, no charting dependency), coloured from the --color-chart-a…h tokens, its strokes from
// CHART_STROKE, with a legend naming each slice and its share; the expenses pie and the accounting screen's two income pies draw with it.
import { CHART_STROKE } from "./chart-stroke.ts";

const FILL = ["fill-chart-a", "fill-chart-b", "fill-chart-c", "fill-chart-d", "fill-chart-e", "fill-chart-f", "fill-chart-g", "fill-chart-h"] as const;
const SWATCH = ["bg-chart-a", "bg-chart-b", "bg-chart-c", "bg-chart-d", "bg-chart-e", "bg-chart-f", "bg-chart-g", "bg-chart-h"] as const;
const R = 50;

export interface PieRow { key: string; label: string; amount: number; sharePercent?: number }

const point = (turn: number) => [R + R * Math.sin(2 * Math.PI * turn), R - R * Math.cos(2 * Math.PI * turn)] as const;

export function slicePath(from: number, to: number): string {
  const [x1, y1] = point(from);
  const [x2, y2] = point(to);
  return `M ${R} ${R} L ${x1} ${y1} A ${R} ${R} 0 ${to - from > 0.5 ? 1 : 0} 1 ${x2} ${y2} Z`;
}

/** Largest first; the share is the row's own when given (the report's), else rounded from the amounts. */
export function PieChart({ rows, testId, empty, title }: { rows: PieRow[]; testId: string; empty: string; title?: string }) {
  const slices = rows.filter((row) => row.amount > 0).sort((a, b) => b.amount - a.amount);
  const total = slices.reduce((sum, row) => sum + row.amount, 0);
  if (slices.length === 0) return <p className="text-sm text-ink-muted" data-testid={`${testId}-empty`}>{empty}</p>;
  let start = 0;
  const drawn = slices.map((row, index) => {
    const turn = row.amount / total;
    const slice = { row, index, from: start, to: start + turn, share: row.sharePercent ?? Math.round(turn * 100) };
    start += turn;
    return slice;
  });
  const label = drawn.map(({ row, share }) => `${row.label} ${share}%`).join("، ");
  return (
    <figure className="flex flex-wrap items-center gap-6" data-testid={testId}>
      {title === undefined ? null : <figcaption className="w-full text-sm font-semibold text-ink">{title}</figcaption>}
      <div dir="ltr" className="w-36 shrink-0">
        <svg viewBox={`0 0 ${2 * R} ${2 * R}`} className="block h-auto w-full" role="img" aria-label={label}>
          {drawn.length === 1
            ? <circle cx={R} cy={R} r={R} className={FILL[0]} data-testid={`${testId}-slice`} />
            : drawn.map(({ row, index, from, to }) => (
              <path key={row.key} d={slicePath(from, to)} className={`${FILL[index % FILL.length]} stroke-surface`} strokeWidth={CHART_STROKE.slice} data-testid={`${testId}-slice`} />
            ))}
        </svg>
      </div>
      <ul className="grid gap-1 text-sm text-ink" data-testid={`${testId}-legend`}>
        {drawn.map(({ row, index, share }) => (
          <li key={row.key} className="flex items-center gap-2" data-testid={`${testId}-legend-row`}>
            <span className={`inline-block h-3 w-3 rounded-sm ${SWATCH[index % SWATCH.length]}`} aria-hidden="true" />
            <span>{row.label}</span>
            <span className="numeric text-ink-muted">{share}%</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
