// One tooth's record (CHARTS-DESIGN §4.2): tooth-level conditions, each surface's conditions under the name it has on
// that tooth (I for O on a front tooth, P for L on the upper arch), and a short note kept as typed.
import { Button } from "../../../design-system/Button.tsx";
import { TextInput } from "../../../design-system/fields.tsx";
import {
  NOTE_MAX, SURFACES, SURFACE_CONDITIONS, TOOTH_CONDITIONS, conditionLabel, setNote, surfaceLabel, toggleSurfaceCondition, toggleToothCondition,
  type OdontogramValue,
} from "./odontogram-model.ts";
import type { Speech } from "../section-labels.ts";

function Chip({ on, label, testId, onClick }: { on: boolean; label: string; testId: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} data-testid={testId} onClick={onClick}
      className={`rounded-full border px-2 py-0.5 text-xs ${on ? "border-primary bg-primary-soft text-ink" : "border-border text-ink-muted"}`}>
      {label}
    </button>
  );
}

export function ToothPanel({ tooth, chart, onChange, onClose, speech }: {
  tooth: string; chart: OdontogramValue; onChange: (next: OdontogramValue) => void; onClose: () => void; speech: Speech;
}) {
  const { t } = speech;
  const record = chart.teeth[tooth] ?? {};
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface-sunken p-3" data-testid={`tooth-panel-${tooth}`}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-ink">{t("odontogram.tooth").replace("{tooth}", tooth)}</p>
        <Button size="sm" variant="ghost" data-testid="tooth-panel-close" onClick={onClose}>{t("odontogram.panelDone")}</Button>
      </div>
      <div className="flex flex-wrap gap-1">
        {TOOTH_CONDITIONS.map((condition) => (
          <Chip key={condition} on={(record.tooth ?? []).includes(condition)} label={conditionLabel(condition, t)}
            testId={`tooth-condition-${condition}`} onClick={() => onChange(toggleToothCondition(chart, tooth, condition))} />
        ))}
      </div>
      <div className="grid gap-1">
        {SURFACES.map((surface) => (
          <div key={surface} className="flex flex-wrap items-center gap-1">
            <span className="w-6 text-xs font-semibold text-ink" dir="ltr">{surfaceLabel(tooth, surface)}</span>
            {SURFACE_CONDITIONS.map((condition) => (
              <Chip key={condition} on={(record.surfaces?.[surface] ?? []).includes(condition)} label={conditionLabel(condition, t)}
                testId={`surface-${surface}-${condition}`} onClick={() => onChange(toggleSurfaceCondition(chart, tooth, surface, condition))} />
            ))}
          </div>
        ))}
      </div>
      <TextInput label={t("odontogram.note")} value={record.note ?? ""} maxLength={NOTE_MAX} data-testid="tooth-note" onChange={(e) => onChange(setNote(chart, tooth, e.target.value))} />
    </div>
  );
}
