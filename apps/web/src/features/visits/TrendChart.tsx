// CHARTS-DESIGN §6 (T): one series as a hand-written SVG line (ruled Q1, no charting dependency), strokes from CHART_STROKE, ringed
// points, the latest value at its end, a crosshair snapping to the nearest visit on hover or focus, and every value in a table on request.
import { useState } from "react";
import { CHART_STROKE } from "../../design-system/chart-stroke.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { dateFormatter } from "../../i18n/time.ts";
import type { TrendPoint } from "./trends-api.ts";

const W = 320;
const H = 132;
const PAD = { axis: 40, end: 44, top: 14, bottom: 26 };

/** Ruled 2026-11-21: a step or two down from the first cut, which read large once the chart stretched to the panel. */
export const TREND_TYPE = { title: "text-xs", unit: "text-[10px]", latest: "text-xs", axis: "text-[8px]", value: "text-[9px]" } as const;

const number = (value: number) => (Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100));

export function TrendChart({ title, unit, points, currentVisitId, testId }: {
  title: string; unit: string | null; points: TrendPoint[]; currentVisitId?: string; testId: string;
}) {
  const { t, locale } = useLocale();
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const day = dateFormatter(locale, { date: { day: "numeric", month: "short", year: "2-digit" } });
  const withUnit = (value: number) => (unit === null ? number(value) : `${number(value)} ${unit}`);
  const last = points.at(-1);

  const values = points.map((point) => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || Math.abs(high) || 1;
  const [yMin, yMax] = [low - span * 0.1, high + span * 0.1];
  const x = (i: number) => PAD.axis + (points.length === 1 ? 0 : (i * (W - PAD.axis - PAD.end)) / (points.length - 1));
  const y = (value: number) => PAD.top + ((yMax - value) * (H - PAD.top - PAD.bottom)) / (yMax - yMin);
  const nearest = (clientX: number, box: DOMRect) => {
    const svgX = ((clientX - box.left) / box.width) * W;
    let best = 0;
    points.forEach((_, i) => { if (Math.abs(x(i) - svgX) < Math.abs(x(best) - svgX)) best = i; });
    return best;
  };
  const shown = active === null ? null : (points[active] ?? null);

  return (
    <figure className="grid gap-2 rounded-xl border border-border bg-surface p-3" data-testid={testId}>
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className={`${TREND_TYPE.title} font-semibold text-ink`} data-testid={`${testId}-title`}>{title}{unit !== null && <span className={`ms-1 ${TREND_TYPE.unit} font-normal text-ink-muted`}>({unit})</span>}</span>
        {last !== undefined && <span className={`numeric ${TREND_TYPE.latest} font-semibold text-ink`} data-testid={`${testId}-latest`}>{withUnit(last.value)}</span>}
      </figcaption>

      {points.length < 2 ? (
        <p className="text-xs text-ink-muted" data-testid={`${testId}-one`}>
          {t("trends.onePoint")}{last !== undefined && <span className="numeric ms-1">{day.format(last.at)}</span>}
        </p>
      ) : (
        <div className="relative" dir="ltr">
          <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`${title}: ${points.map((p) => `${day.format(p.at)} ${withUnit(p.value)}`).join(", ")}`}
            onPointerMove={(event) => setActive(nearest(event.clientX, event.currentTarget.getBoundingClientRect()))} onPointerLeave={() => setActive(null)}>
            <line x1={PAD.axis} x2={W - PAD.end} y1={H - PAD.bottom} y2={H - PAD.bottom} className="stroke-border" strokeWidth={CHART_STROKE.axis} />
            <text x={PAD.axis - 6} y={y(high) + 4} textAnchor="end" className={`fill-ink-muted ${TREND_TYPE.axis}`} data-testid={`${testId}-axis`}>{number(high)}</text>
            <text x={PAD.axis - 6} y={y(low) + 4} textAnchor="end" className={`fill-ink-muted ${TREND_TYPE.axis}`} data-testid={`${testId}-axis`}>{number(low)}</text>
            <text x={x(0)} y={H - 8} textAnchor="start" className={`fill-ink-muted ${TREND_TYPE.axis}`} data-testid={`${testId}-axis`}>{day.format(points[0]!.at)}</text>
            <text x={x(points.length - 1)} y={H - 8} textAnchor="end" className={`fill-ink-muted ${TREND_TYPE.axis}`} data-testid={`${testId}-axis`}>{day.format(last!.at)}</text>
            {shown !== null && active !== null && <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={H - PAD.bottom} className="stroke-ink-subtle" strokeWidth={CHART_STROKE.guide} strokeDasharray="3 3" />}
            <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} fill="none" className="stroke-primary" strokeWidth={CHART_STROKE.line} strokeLinejoin="round" strokeLinecap="round" />
            {points.map((p, i) => (
              <circle key={p.visitId} cx={x(i)} cy={y(p.value)} r={p.visitId === currentVisitId ? 5.5 : 4} tabIndex={0}
                className={`${p.visitId === currentVisitId ? "fill-ink" : "fill-primary"} stroke-surface outline-none`} strokeWidth={CHART_STROKE.marker}
                data-testid={`${testId}-point`} data-current={p.visitId === currentVisitId ? "true" : undefined}
                aria-label={`${day.format(p.at)}: ${withUnit(p.value)}${p.visitId === currentVisitId ? ` (${t("trends.thisVisit")})` : ""}`}
                onFocus={() => setActive(i)} onBlur={() => setActive(null)} />
            ))}
            <text x={x(points.length - 1) + 8} y={y(last!.value) + 4} className={`fill-ink ${TREND_TYPE.value} font-semibold`} data-testid={`${testId}-value`}>{number(last!.value)}</text>
          </svg>
          {shown !== null && active !== null && (
            <div role="status" data-testid={`${testId}-tooltip`}
              className="pointer-events-none absolute top-0 rounded-md border border-border bg-surface px-2 py-1 text-xs text-ink shadow-sm"
              style={{ insetInlineStart: `${(x(active) / W) * 100}%`, transform: `translateX(${active > points.length / 2 ? "-105%" : "5%"})` }}>
              <span className="numeric block">{day.format(shown.at)}</span>
              <span className="numeric block font-semibold">{withUnit(shown.value)}</span>
            </div>
          )}
        </div>
      )}

      {points.length > 0 && (
        <div>
          <button type="button" className="text-xs text-primary underline" data-testid={`${testId}-table-toggle`} onClick={() => setTable((open) => !open)}>
            {table ? t("trends.hideTable") : t("trends.table")}
          </button>
          {table && (
            <table className="mt-1 w-full text-xs" data-testid={`${testId}-table`}>
              <tbody>
                {[...points].reverse().map((p) => (
                  <tr key={p.visitId} className="border-b border-border">
                    <td className="numeric py-1 text-ink-muted">{day.format(p.at)}{p.visitId === currentVisitId && <span className="ms-1">· {t("trends.thisVisit")}</span>}</td>
                    <td className="numeric py-1 text-end text-ink">{withUnit(p.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </figure>
  );
}
