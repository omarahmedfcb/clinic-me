// «مواعيد استثنائية» (ruled 2026-11-26): one list merging the old working-days and breaks sections; a row is a weekday picked from the
// working days only, from, to, and a kind (exceptional hours or a break), with an add button. Rows are weekly, as the old days were.
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { CollapsibleSection } from "../visits/CollapsibleSection.tsx";
import { newRowId, type ExceptionalRow, type WorkingHoursPattern } from "./pattern.ts";
import { SaveBar } from "./SaveBar.tsx";
import { WEEKDAY_DISPLAY_ORDER } from "./schedules-api.ts";

interface Props {
  pattern: WorkingHoursPattern; rows: ExceptionalRow[]; onChange: (next: ExceptionalRow[]) => void;
  readOnly: boolean; saving: boolean; dirty: boolean; error: string | null; onSave: () => void;
}

export function ExceptionalSection({ pattern, rows, onChange, readOnly, saving, dirty, error, onSave }: Props) {
  const { t } = useLocale();
  const working = WEEKDAY_DISPLAY_ORDER.filter((weekday) => !pattern.daysOff.includes(weekday));
  const shown = rows.filter((row) => working.includes(row.weekday as never));
  const set = (id: string, patch: Partial<ExceptionalRow>) => onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const add = () => {
    const weekday = working[0];
    if (weekday === undefined) return;
    onChange([...rows, { id: newRowId(), weekday, kind: "hours", startTime: pattern.startTime, endTime: pattern.endTime }]);
  };

  return (
    <CollapsibleSection id="schedule-exceptional" title={t("schedules.exceptional.title")} defaultOpen={shown.length > 0}
      actions={readOnly ? undefined : <SaveBar dirty={dirty} saving={saving} onSave={onSave} testId="schedule-exceptional-save" />}>
      <p className="text-xs text-ink-muted">{t("schedules.exceptional.subtitle")}</p>
      {error !== null && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      {shown.length === 0 && <p className="text-sm text-ink-muted">{t("schedules.exceptional.empty")}</p>}
      <ul className="flex flex-col gap-3" data-testid="schedule-exceptional-rows">
        {shown.map((row) => (
          <li key={row.id} className="flex flex-wrap items-end gap-3 border-b border-border pb-3 last:border-b-0" data-testid="schedule-exceptional-row">
            <div className="w-36">
              <Select label={t("schedules.exceptional.day")} value={String(row.weekday)} disabled={readOnly} data-testid="exceptional-day"
                options={working.map((weekday) => ({ value: String(weekday), label: t(`schedules.weekday.${weekday}` as TranslationKey) }))}
                onChange={(e) => set(row.id, { weekday: Number(e.target.value) })} />
            </div>
            <div className="w-28">
              <TextInput type="time" label={t("schedules.weekly.from")} value={row.startTime} disabled={readOnly} data-testid="exceptional-from" onChange={(e) => set(row.id, { startTime: e.target.value })} />
            </div>
            <div className="w-28">
              <TextInput type="time" label={t("schedules.weekly.to")} value={row.endTime} disabled={readOnly} data-testid="exceptional-to"
                {...(row.endTime === row.startTime ? { error: t("schedules.pattern.emptyWindow") } : {})} onChange={(e) => set(row.id, { endTime: e.target.value })} />
            </div>
            <div className="w-40">
              <Select label={t("schedules.exceptional.kind")} value={row.kind} disabled={readOnly} data-testid="exceptional-kind"
                options={(["hours", "break"] as const).map((kind) => ({ value: kind, label: t(`schedules.exceptional.kind.${kind}`) }))}
                onChange={(e) => set(row.id, { kind: e.target.value as ExceptionalRow["kind"] })} />
            </div>
            {!readOnly && <Button variant="ghost" size="sm" onClick={() => onChange(rows.filter((other) => other.id !== row.id))}>{t("schedules.weekly.remove")}</Button>}
          </li>
        ))}
      </ul>
      {!readOnly && working.length > 0 && (
        <div><Button variant="secondary" size="sm" data-testid="schedule-exceptional-add" onClick={add}>{t("schedules.exceptional.add")}</Button></div>
      )}
    </CollapsibleSection>
  );
}
