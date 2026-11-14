// The dental chart (CHARTS-DESIGN §4): two arches of hand-drawn occlusal crowns, five surfaces each, an LTR island in English.
// With onChange it records (pick a tooth, then its conditions); without, it is the read-only picture a past visit and the report show.
import { useId, useState } from "react";
import { Select } from "../../../design-system/fields.tsx";
import {
  CONDITION_MARK, canSwitchTo, emptyChart, type Dentition, type OdontogramValue, type Surface, type ToothRecord,
} from "./odontogram-model.ts";
import { CHART_WIDTH, MIDLINE, OCCLUSAL_Y, frameFor, layoutFor, type PlacedTooth } from "./odontogram-layout.ts";
import { ToothPanel } from "./ToothPanel.tsx";

const FILL: Record<string, string> = {
  CARIES: "var(--color-danger)", FILLED: "var(--color-info)", FRACTURED: "var(--color-amber)", SEALANT: "var(--color-success)",
};
const DENTITIONS: { value: Dentition; label: string }[] = [
  { value: "PERMANENT", label: "Permanent" }, { value: "PRIMARY", label: "Primary" }, { value: "MIXED", label: "Mixed" },
];

type Point = [number, number];
type Shape = "INCISOR" | "CANINE" | "PREMOLAR" | "UPPER_MOLAR" | "LOWER_MOLAR";
const OUTLINE: Record<Shape, Point[]> = {
  INCISOR: [[-1, 0.3], [-0.95, 1.12], [0.95, 1.12], [1, 0.3], [1.04, -0.1], [0.45, -0.8], [0.15, -0.95], [0.05, -1.02], [-0.05, -1.02], [-0.15, -0.95], [-0.45, -0.8], [-1.04, -0.1], [-1, 0.3]],
  CANINE: [[-1, 0.15], [-0.85, 0.68], [-0.4, 1], [0, 1], [0.4, 1], [0.85, 0.68], [1, 0.15], [0.85, -0.4], [0.35, -0.9], [0, -1], [-0.35, -0.9], [-0.85, -0.4], [-1, 0.15]],
  PREMOLAR: [[-0.95, 0.1], [-0.98, 0.7], [-0.55, 1], [0, 1], [0.55, 1], [0.98, 0.7], [0.95, 0.1], [0.93, -0.05], [0.85, -0.1], [0.88, -0.25], [0.9, -0.7], [0.45, -0.92], [0, -0.92], [-0.45, -0.92], [-0.9, -0.7], [-0.88, -0.25], [-0.85, -0.1], [-0.93, -0.05], [-0.95, 0.1]],
  UPPER_MOLAR: [[-1, 0.05], [-1.02, 0.6], [-0.75, 1], [-0.35, 0.98], [-0.15, 0.97], [-0.05, 0.86], [0.05, 0.9], [0.35, 1.02], [0.82, 0.92], [0.92, 0.5], [1, 0.2], [0.98, -0.25], [0.85, -0.5], [0.72, -0.75], [0.5, -0.9], [0.25, -0.85], [0.12, -0.83], [0.05, -0.95], [-0.1, -0.97], [-0.55, -1.05], [-0.98, -0.75], [-1, -0.35], [-1.01, -0.2], [-1, -0.05], [-1, 0.05]],
  LOWER_MOLAR: [[-1, 0], [-1.02, 0.62], [-0.8, 0.98], [-0.45, 0.97], [-0.3, 0.97], [-0.22, 0.86], [-0.12, 0.88], [0.05, 1], [0.35, 0.98], [0.45, 0.86], [0.5, 0.8], [0.55, 0.8], [0.62, 0.78], [0.85, 0.72], [1, 0.45], [1, 0.1], [1, -0.35], [0.9, -0.85], [0.45, -0.9], [0.25, -0.92], [0.12, -0.82], [0.02, -0.86], [-0.35, -1], [-0.95, -0.9], [-1, -0.4], [-1.01, -0.25], [-1, -0.12], [-1, 0]],
};
const TABLE: Record<Shape, { kx: number; ky: number; oy: number }> = {
  INCISOR: { kx: 0.7, ky: 0.22, oy: 0.38 }, CANINE: { kx: 0.5, ky: 0.35, oy: 0.25 }, PREMOLAR: { kx: 0.6, ky: 0.5, oy: 0.02 },
  UPPER_MOLAR: { kx: 0.6, ky: 0.58, oy: 0 }, LOWER_MOLAR: { kx: 0.64, ky: 0.58, oy: 0 },
};
const GROOVES: Record<Shape, Point[][]> = {
  INCISOR: [[[-0.82, 0.36], [-0.3, 0.52], [0.3, 0.52], [0.82, 0.36]], [[-0.38, -0.5], [-0.15, -0.72], [0.15, -0.72], [0.38, -0.5]]],
  CANINE: [[[-0.82, 0.16], [-0.35, 0.36], [0, 0.42]], [[0, 0.42], [0.35, 0.36], [0.82, 0.16]], [[0, 0.42], [0.04, 0], [0, -0.5]]],
  PREMOLAR: [[[-0.55, 0.02], [-0.2, 0.1], [0.2, 0.1], [0.55, 0.02]], [[-0.55, 0.02], [-0.75, 0.32]], [[-0.55, 0.02], [-0.7, -0.26]], [[0.55, 0.02], [0.75, 0.32]], [[0.55, 0.02], [0.7, -0.26]]],
  UPPER_MOLAR: [[[-0.6, 0.15], [-0.05, 0.15], [0.4, -0.05], [0.7, 0.05]], [[0.02, 0.86], [-0.05, 0.15]], [[0.4, -0.05], [0.18, -0.78]]],
  LOWER_MOLAR: [[[-0.68, 0.05], [-0.1, 0], [0.3, 0.05], [0.72, 0]], [[-0.12, 0.86], [-0.1, 0]], [[0.58, 0.78], [0.3, 0.05]], [[0.02, -0.84], [0.05, 0.02]]],
};
const SIDES: Record<"M" | "D" | "B" | "L", Point[]> = {
  M: [[0, 0], [-1.4, -1.4], [-1.4, 1.4]], D: [[0, 0], [1.4, 1.4], [1.4, -1.4]], B: [[0, 0], [-1.4, 1.4], [1.4, 1.4]], L: [[0, 0], [1.4, -1.4], [-1.4, -1.4]],
};

const n = (value: number) => Math.round(value * 10) / 10;
const r3 = (value: number) => Math.round(value * 1000) / 1000;
const shapeOf = (placed: PlacedTooth): Shape => (placed.type === "MOLAR" ? (placed.upper ? "UPPER_MOLAR" : "LOWER_MOLAR") : placed.type);
function outlinePath(shape: Shape, sx: number, sy: number, k = { kx: 1, ky: 1, oy: 0 }): string {
  const pts = OUTLINE[shape].map(([x, y]) => `${n(x * k.kx * sx)},${n((y * k.ky + k.oy) * sy)}`);
  const curves = [];
  for (let i = 1; i < pts.length; i += 3) curves.push(`C ${pts[i]} ${pts[i + 1]} ${pts[i + 2]}`);
  return `M ${pts[0]} ${curves.join(" ")} Z`;
}
function linePath(points: Point[], sx: number, sy: number): string {
  const p = points.map(([x, y]) => [n(x * sx), n(y * sy)] as Point);
  const mid = (a: Point, b: Point) => `${n((a[0] + b[0]) / 2)},${n((a[1] + b[1]) / 2)}`;
  const curves = p.slice(1, -1).map((point, i) => `Q ${point.join(",")} ${mid(point, p[i + 2] as Point)}`);
  return `M ${p[0]?.join(",")} ${curves.join(" ")} L ${p[p.length - 1]?.join(",")}`;
}
const fillOf = (record: ToothRecord | undefined, surface: Surface) => {
  const condition = record?.surfaces?.[surface]?.[0];
  return condition === undefined ? "var(--color-surface)" : FILL[condition];
};

function Tooth({ placed, record, clipId, selected, onSelect }: { placed: PlacedTooth; record: ToothRecord | undefined; clipId: string; selected: boolean; onSelect?: () => void }) {
  const { tooth, centre, distal, buccal } = placed;
  const shape = shapeOf(placed);
  const [sx, sy] = [placed.width / 2, placed.depth / 2];
  const marks = record?.tooth ?? [];
  const words = marks.filter((mark) => mark !== "MISSING").map((mark) => CONDITION_MARK[mark] ?? mark);
  const mark = words.length > 1 ? `${words[0]}+` : (words[0] ?? "");
  const outline = outlinePath(shape, sx, sy);
  return (
    <g data-testid={`tooth-${tooth}`} aria-label={`Tooth ${tooth}`}
      {...(onSelect === undefined ? {} : { role: "button", tabIndex: 0, onClick: onSelect, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(); } }, style: { cursor: "pointer" } })}>
      <g transform={`matrix(${[...distal, ...buccal].map(r3).join(" ")} ${n(centre[0])} ${n(centre[1])})`}>
        <clipPath id={clipId}><path d={outline} /></clipPath>
        <g clipPath={`url(#${clipId})`}>
          {(Object.keys(SIDES) as (keyof typeof SIDES)[]).map((surface) => (
            <polygon key={surface} data-surface={surface} points={SIDES[surface].map(([x, y]) => `${n(x * sx)},${n(y * sy)}`).join(" ")}
              fill={fillOf(record, surface)} stroke="var(--color-border-strong)" strokeWidth={0.6} />
          ))}
        </g>
        <path data-surface="O" d={outlinePath(shape, sx, sy, TABLE[shape])} fill={fillOf(record, "O")} stroke="var(--color-border-strong)" strokeWidth={0.7} />
        {GROOVES[shape].map((points, index) => (
          <path key={index} d={linePath(points, sx, sy)} fill="none" stroke="var(--color-ink-muted)" strokeWidth={0.9} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />
        ))}
        <path data-part="outline" d={outline} fill="none" stroke={selected ? "var(--color-primary)" : "var(--color-ink)"} strokeWidth={selected ? 3.2 : 1.8} strokeLinejoin="round" pointerEvents="none" />
        {marks.includes("MISSING") && (
          <path d={`M ${n(-sx * 0.7)},${n(-sy * 0.7)} L ${n(sx * 0.7)},${n(sy * 0.7)} M ${n(sx * 0.7)},${n(-sy * 0.7)} L ${n(-sx * 0.7)},${n(sy * 0.7)}`} stroke="var(--color-ink)" strokeWidth={1.8} pointerEvents="none" />
        )}
      </g>
      <text x={n(placed.label[0])} y={n(placed.label[1])} textAnchor="middle" dominantBaseline="central" fontSize={placed.primary ? 8.5 : 10}
        fill="var(--color-ink-muted)">{tooth}</text>
      <text x={n(centre[0])} y={n(centre[1])} textAnchor="middle" dominantBaseline="central" fontSize={n(Math.min(10, placed.width * 0.36))} fontWeight={700}
        fill="var(--color-ink)" stroke="var(--color-surface)" strokeWidth={2.5} paintOrder="stroke" pointerEvents="none">{mark}</text>
    </g>
  );
}

export function Odontogram({ value, onChange, testId = "odontogram" }: { value: OdontogramValue | undefined; onChange?: (next: OdontogramValue) => void; testId?: string }) {
  const chart = value ?? emptyChart();
  const [selected, setSelected] = useState<string | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const frame = frameFor(chart.dentition);
  return (
    <div className="flex flex-col gap-3" dir="ltr" lang="en" data-testid={testId}>
      {onChange !== undefined && (
        <div className="max-w-xs">
          <Select label="Dentition" value={chart.dentition} data-testid={`${testId}-dentition`}
            options={DENTITIONS.map((option) => ({ ...option, disabled: !canSwitchTo(chart, option.value) }))}
            onChange={(e) => { setSelected(null); onChange({ ...chart, dentition: e.target.value as Dentition }); }} />
        </div>
      )}
      <svg viewBox={`0 ${n(frame.top)} ${CHART_WIDTH} ${n(frame.height)}`} className="w-full" style={{ maxWidth: CHART_WIDTH }} role="img" aria-label={`Dental chart, ${chart.dentition.toLowerCase()} dentition`}>
        <line x1={MIDLINE} y1={n(frame.top + 8)} x2={MIDLINE} y2={n(frame.top + frame.height - 8)} stroke="var(--color-border)" strokeDasharray="3 4" />
        <line x1={MIDLINE - 40} y1={n(OCCLUSAL_Y)} x2={MIDLINE + 40} y2={n(OCCLUSAL_Y)} stroke="var(--color-border)" strokeDasharray="3 4" />
        <text x={10} y={n(frame.top + 18)} fontSize={11} fill="var(--color-ink-subtle)">Right</text>
        <text x={CHART_WIDTH - 10} y={n(frame.top + 18)} fontSize={11} textAnchor="end" fill="var(--color-ink-subtle)">Left</text>
        {layoutFor(chart.dentition).map((placed) => (
          <Tooth key={placed.tooth} placed={placed} record={chart.teeth[placed.tooth]} clipId={`${uid}-t${placed.tooth}`} selected={selected === placed.tooth}
            {...(onChange === undefined ? {} : { onSelect: () => setSelected(selected === placed.tooth ? null : placed.tooth) })} />
        ))}
      </svg>
      {onChange !== undefined && selected !== null && (
        <ToothPanel tooth={selected} chart={chart} onChange={onChange} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}
