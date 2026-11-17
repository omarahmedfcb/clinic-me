// CHARTS-DESIGN §11.2: one antenatal visit, a compact row expanding in place. Weight and BP are the visit's vitals (Q15): editable here only
// on today's visit, through the visit screen's own state and save, never stored by the record. A re-save needs a reason.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { DIPSTICK, ga, MOVEMENTS, OEDEMA, type AntenatalInput, type AntenatalRow as Row, type GestationalAge } from "./pregnancy-api.ts";

export type VisitVitals = { weightKg?: number; systolic?: number; diastolic?: number };
type Form = { fundal: string; fhr: string; notHeard: boolean; movement: string; protein: string; glucose: string; oedema: string; notes: string };

const formOf = (row: Row | null): Form => ({
  fundal: row?.current.fundalHeightCm == null ? "" : String(row.current.fundalHeightCm), fhr: row?.current.fetalHeartBpm == null ? "" : String(row.current.fetalHeartBpm),
  notHeard: row?.current.fetalHeartNotHeard ?? false, movement: row?.current.fetalMovement ?? "", protein: row?.current.urineProtein ?? "",
  glucose: row?.current.urineGlucose ?? "", oedema: row?.current.oedema ?? "", notes: row?.current.notes ?? "",
});
const orNull = (value: string) => (value === "" ? null : value);
const numOrNull = (value: string) => (value.trim() === "" ? null : Number(value));
const stamp = (iso: string) => iso.slice(0, 16).replace("T", " ");

export function AntenatalRow({ row, date, age, expanded, readOnly, vitals, onVitals, onToggle, onSave }: {
  row: Row | null; date: string; age: GestationalAge | null; expanded: boolean; readOnly: boolean;
  vitals?: VisitVitals; onVitals?: (next: VisitVitals) => void; onToggle: () => void; onSave: (input: Omit<AntenatalInput, "episodeId">) => Promise<string | null>;
}) {
  const { t } = useLocale();
  const [form, setForm] = useState<Form>(() => formOf(row));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));
  const correcting = row !== null;
  const changed = JSON.stringify(form) !== JSON.stringify(formOf(row));
  const shownVitals = vitals ?? row?.vitals ?? {};
  const live = onVitals !== undefined && !readOnly;
  const key = row?.visitId ?? "new";
  const bp = shownVitals.systolic != null && shownVitals.diastolic != null ? `${shownVitals.systolic}/${shownVitals.diastolic}` : null;
  const summary = [shownVitals.weightKg != null ? `${shownVitals.weightKg} kg` : null, bp, row?.current.fundalHeightCm != null ? `FH ${row.current.fundalHeightCm}` : null,
    row?.current.fetalHeartBpm != null ? `FHR ${row.current.fetalHeartBpm}` : null].filter((part) => part !== null).join(" · ");

  useEffect(() => {
    if (!expanded) { setForm(formOf(row)); setReason(""); setError(null); setHistory(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  async function save() {
    setBusy(true);
    const refused = await onSave({
      ...(correcting ? { visitId: row.visitId, reason: reason.trim() } : {}), fundalHeightCm: numOrNull(form.fundal), fetalHeartBpm: form.notHeard ? null : numOrNull(form.fhr),
      fetalHeartNotHeard: form.notHeard, fetalMovement: orNull(form.movement), urineProtein: orNull(form.protein), urineGlucose: orNull(form.glucose),
      oedema: orNull(form.oedema), notes: orNull(form.notes.trim()),
    });
    setBusy(false);
    setError(refused);
  }
  const vital = (name: "weightKg" | "systolic" | "diastolic", label: TranslationKey) => (
    <TextInput label={t(label)} type="number" numeric value={shownVitals[name] == null ? "" : String(shownVitals[name])} disabled={!live} data-testid={`antenatal-${name}-${key}`}
      onChange={(e) => onVitals?.({ ...vitals, [name]: e.target.value === "" ? undefined : Number(e.target.value) })} />
  );

  return (
    <li className="rounded-lg border border-border bg-surface" data-testid={`antenatal-row-${key}`}>
      <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-start" aria-expanded={expanded} data-testid={`antenatal-toggle-${key}`} onClick={onToggle}>
        <span className="text-sm font-semibold text-ink"><span className="numeric">{age === null ? date : t("pregnancy.week").replace("{ga}", ga(age))}</span></span>
        <span className="numeric text-xs text-ink-muted">{date}</span>
        {summary !== "" && <span className="numeric ms-auto text-xs text-ink-muted" dir="ltr">{summary}</span>}
      </button>
      {expanded && (
        <div className="grid gap-2 border-t border-border px-3 py-3" data-testid={`antenatal-details-${key}`}>
          <div className="grid gap-2 sm:grid-cols-3">
            {vital("weightKg", "pregnancy.weight")}{vital("systolic", "pregnancy.systolic")}{vital("diastolic", "pregnancy.diastolic")}
          </div>
          {!live && <p className="text-xs text-ink-muted">{t("pregnancy.vitalsLocked")}</p>}
          <div className="grid gap-2 lg:grid-cols-2">
            <TextInput label={t("pregnancy.fundal")} type="number" numeric step="0.5" min={10} max={45} value={form.fundal} disabled={readOnly} data-testid={`antenatal-fundal-${key}`} onChange={(e) => set({ fundal: e.target.value })} />
            <div className="grid grid-cols-[1fr_auto] items-end gap-2">
              <TextInput label={t("pregnancy.fhr")} type="number" numeric min={60} max={220} value={form.fhr} disabled={readOnly || form.notHeard} data-testid={`antenatal-fhr-${key}`} onChange={(e) => set({ fhr: e.target.value })} />
              <label className="flex items-center gap-1 pb-2 text-xs text-ink"><input type="checkbox" checked={form.notHeard} disabled={readOnly} onChange={(e) => set({ notHeard: e.target.checked, fhr: "" })} />{t("pregnancy.fhrNotHeard")}</label>
            </div>
            <Select label={t("pregnancy.movement")} value={form.movement} placeholder="—" disabled={readOnly} data-testid={`antenatal-movement-${key}`}
              options={MOVEMENTS.map((value) => ({ value, label: t(`pregnancy.movement.${value}` as TranslationKey) }))} onChange={(e) => set({ movement: e.target.value })} />
            <Select label={t("pregnancy.oedema")} value={form.oedema} placeholder="—" disabled={readOnly}
              options={OEDEMA.map((value) => ({ value, label: t(`pregnancy.oedema.${value}` as TranslationKey) }))} onChange={(e) => set({ oedema: e.target.value })} />
            <Select label={t("pregnancy.protein")} value={form.protein} placeholder="—" disabled={readOnly}
              options={DIPSTICK.map((value) => ({ value, label: t(`pregnancy.dipstick.${value}` as TranslationKey) }))} onChange={(e) => set({ protein: e.target.value })} />
            <Select label={t("pregnancy.glucose")} value={form.glucose} placeholder="—" disabled={readOnly}
              options={DIPSTICK.map((value) => ({ value, label: t(`pregnancy.dipstick.${value}` as TranslationKey) }))} onChange={(e) => set({ glucose: e.target.value })} />
          </div>
          <TextInput label={t("pregnancy.notes")} value={form.notes} maxLength={500} disabled={readOnly} onChange={(e) => set({ notes: e.target.value })} />
          {row !== null && (
            <p className="text-xs text-ink-muted">
              {t("pregnancy.savedBy").replace("{name}", row.current.recordedBy).replace("{when}", stamp(row.current.recordedAt))}
              {row.trail.length > 1 && <button type="button" className="ms-2 underline" onClick={() => setHistory(!history)}>{t("pregnancy.history").replace("{n}", String(row.trail.length))}</button>}
            </p>
          )}
          {history && row !== null && (
            <ul className="grid gap-1 text-xs text-ink-muted" data-testid={`antenatal-trail-${key}`}>
              {[...row.trail].reverse().map((entry) => (
                <li key={entry.recordedAt}>{`${stamp(entry.recordedAt)} · ${entry.recordedBy}`}{entry.reason !== null && ` · ${t("pregnancy.reasonShort").replace("{reason}", entry.reason)}`}</li>
              ))}
            </ul>
          )}
          {error !== null && <p role="alert" className="text-sm text-danger">{error}</p>}
          {!readOnly && changed && correcting && (
            <TextInput label={t("pregnancy.reason")} value={reason} maxLength={500} data-testid={`antenatal-reason-${key}`} onChange={(e) => setReason(e.target.value)} />
          )}
          {!readOnly && changed && (
            <div><Button size="sm" variant="secondary" loading={busy} disabled={correcting && reason.trim() === ""} data-testid={`antenatal-save-${key}`} onClick={() => void save()}>{t("pregnancy.save")}</Button></div>
          )}
        </div>
      )}
    </li>
  );
}
