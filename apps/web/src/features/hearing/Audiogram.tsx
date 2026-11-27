// CHARTS-DESIGN §14.2: the audiogram as a fixed SVG from the numbers, English and LTR. ASHA 1990 symbols: right O, left X, bone < >, masked
// air △ □, masked bone [ ]; no response an arrow down and outward; right the palette's red, left its blue, grid and labels muted ink.
import type { CSSProperties } from "react";
import { DB_TICKS, height, MARGIN, plotHeight, plotWidth, width, xOf, yOf } from "./audiogram-geometry.ts";
import { FREQUENCIES, type Audiogram as Value, type Cell, type Conduction, type Ear } from "./hearing-rules.ts";

const COLOUR: Record<Ear, string> = { right: "var(--color-danger)", left: "var(--color-info)" }; // rtl-allow-physical: anatomical ears
const GRID = { stroke: "var(--color-ink-subtle)", strokeOpacity: 0.35 } as const;
const R = 6;

function Symbol({ ear, conduction, cell, x, y }: { ear: Ear; conduction: Conduction; cell: Cell; x: number; y: number }) {
  const stroke = COLOUR[ear];
  const common = { stroke, strokeWidth: 1.6, fill: "none" } as const;
  const side = ear === "right" ? -1 : 1;
  const bx = conduction === "bone" ? x + side * 9 : x;
  let mark;
  if (conduction === "air" && !cell.masked) mark = ear === "right" ? <circle cx={bx} cy={y} r={R} {...common} /> : <path d={`M${bx - R} ${y - R}L${bx + R} ${y + R}M${bx + R} ${y - R}L${bx - R} ${y + R}`} {...common} />;
  else if (conduction === "air") mark = ear === "right"
    ? <path d={`M${bx} ${y - R}L${bx + R} ${y + R}L${bx - R} ${y + R}Z`} {...common} />
    : <rect x={bx - R} y={y - R} width={R * 2} height={R * 2} {...common} />;
  else if (!cell.masked) mark = <path d={ear === "right" ? `M${bx + 4} ${y - R}L${bx - 4} ${y}L${bx + 4} ${y + R}` : `M${bx - 4} ${y - R}L${bx + 4} ${y}L${bx - 4} ${y + R}`} {...common} />;
  else mark = <path d={ear === "right" ? `M${bx + 3} ${y - R}L${bx - 3} ${y - R}L${bx - 3} ${y + R}L${bx + 3} ${y + R}` : `M${bx - 3} ${y - R}L${bx + 3} ${y - R}L${bx + 3} ${y + R}L${bx - 3} ${y + R}`} {...common} />;
  return (
    <g data-testid={`audiogram-${ear}-${conduction}-${cell.masked ? "masked-" : ""}${cell.noResponse ? "nr-" : ""}point`}>
      {mark}
      {cell.noResponse && <path d={`M${bx + side * 3} ${y + R}l${side * 8} 9m0 0l${-side * 5} -1m${side * 5} 1l-1 -5`} {...common} data-testid={`audiogram-${ear}-${conduction}-nr`} />}
    </g>
  );
}

export function Audiogram({ value, style, testId = "audiogram" }: { value: Value; style?: CSSProperties; testId?: string }) {
  const airLine = (ear: Ear) => FREQUENCIES.flatMap((frequency) => {
    const cell = value[ear].air[`${frequency}`];
    return cell === undefined || cell.noResponse ? [] : [`${xOf(frequency)},${yOf(cell.db)}`];
  }).join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Audiogram" direction="ltr" data-testid={testId} style={{ display: "block", ...style }}>
      <rect x={MARGIN.axis} y={MARGIN.top} width={plotWidth} height={plotHeight} fill="var(--color-surface)" stroke="var(--color-ink-muted)" strokeWidth={1} />
      {DB_TICKS.map((db) => (
        <g key={db}>
          <line x1={MARGIN.axis} x2={MARGIN.axis + plotWidth} y1={yOf(db)} y2={yOf(db)} {...(db === 0 ? { stroke: "var(--color-ink-subtle)" } : GRID)} strokeWidth={db === 0 ? 1 : 0.6} />
          <text x={MARGIN.axis - 4} y={yOf(db) + 3} fontSize={9} textAnchor="end" fill="var(--color-ink-muted)">{db}</text>
        </g>
      ))}
      {FREQUENCIES.map((frequency) => (
        <g key={frequency}>
          <line x1={xOf(frequency)} x2={xOf(frequency)} y1={MARGIN.top} y2={MARGIN.top + plotHeight} {...GRID} strokeWidth={0.6} />
          <text x={xOf(frequency)} y={MARGIN.top - 6} fontSize={9} textAnchor="middle" fill="var(--color-ink-muted)">{frequency >= 1000 ? `${frequency / 1000}k` : frequency}</text>
        </g>
      ))}
      {(["right", "left"] as const).map((ear) => (
        <g key={ear}>
          <polyline points={airLine(ear)} fill="none" stroke={COLOUR[ear]} strokeWidth={1.2} data-testid={`audiogram-${ear}-air-line`} />
          {(["air", "bone"] as const).flatMap((conduction) => FREQUENCIES.flatMap((frequency) => {
            const cell = value[ear][conduction][`${frequency}`];
            return cell === undefined ? [] : [<Symbol key={`${conduction}-${frequency}`} ear={ear} conduction={conduction} cell={cell} x={xOf(frequency)} y={yOf(cell.db)} />];
          }))}
        </g>
      ))}
      <text x={MARGIN.axis} y={10} fontSize={8} fill="var(--color-ink-muted)">Hz</text>
      <text x={4} y={MARGIN.top + 8} fontSize={8} fill="var(--color-ink-muted)">dB HL</text>
    </svg>
  );
}
