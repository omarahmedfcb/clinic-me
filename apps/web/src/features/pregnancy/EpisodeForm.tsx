// CHARTS-DESIGN §11.1: a pregnancy's facts — dating by LMP or by ultrasound (the EDD computed on the server, never typed), G/P/A, and
// closing with its outcome. Editing a saved pregnancy needs a reason. Nothing is written before Save.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { DELIVERY_MODES, OUTCOMES, type EpisodeInput, type EpisodeState } from "./pregnancy-api.ts";

type Form = { dating: "LMP" | "ULTRASOUND"; lmp: string; scanDate: string; scanWeeks: string; scanDays: string; gravida: string; para: string; abortions: string;
  closed: boolean; outcome: string; outcomeOn: string; mode: string; reason: string };

const formOf = (state: EpisodeState | null, closing: boolean): Form => ({
  dating: state?.dating ?? "LMP", lmp: state?.lmp ?? "", scanDate: state?.scanDate ?? "",
  scanWeeks: state?.scanGestationalDays == null ? "" : String(Math.floor(state.scanGestationalDays / 7)),
  scanDays: state?.scanGestationalDays == null ? "" : String(state.scanGestationalDays % 7),
  gravida: String(state?.gravida ?? 1), para: String(state?.para ?? 0), abortions: String(state?.abortions ?? 0),
  closed: closing || (state?.closed ?? false), outcome: state?.outcome ?? "", outcomeOn: state?.outcomeOn ?? "", mode: state?.deliveryMode ?? "", reason: "",
});
const orNull = (value: string) => (value === "" ? null : value);
const BIRTHS = new Set(["LIVE_BIRTH", "STILLBIRTH"]);

export function EpisodeForm({ episodeId, state, closing = false, onSave, onCancel }: {
  episodeId?: string; state: EpisodeState | null; closing?: boolean; onSave: (input: EpisodeInput) => Promise<string | null>; onCancel: () => void;
}) {
  const { t } = useLocale();
  const [form, setForm] = useState<Form>(() => formOf(state, closing));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));
  const editing = episodeId !== undefined;

  async function save() {
    setBusy(true);
    const scan = form.dating === "ULTRASOUND" ? Number(form.scanWeeks || 0) * 7 + Number(form.scanDays || 0) : null;
    const refused = await onSave({
      ...(editing ? { episodeId, reason: form.reason.trim() } : {}), dating: form.dating, lmp: orNull(form.lmp),
      scanDate: form.dating === "ULTRASOUND" ? orNull(form.scanDate) : null, scanGestationalDays: scan,
      gravida: Number(form.gravida), para: Number(form.para), abortions: Number(form.abortions), closed: form.closed,
      outcome: form.closed ? orNull(form.outcome) : null, outcomeOn: form.closed ? orNull(form.outcomeOn) : null,
      deliveryMode: form.closed && BIRTHS.has(form.outcome) ? orNull(form.mode) : null,
    });
    setBusy(false);
    setError(refused);
  }

  return (
    <div className="grid max-w-[720px] gap-3 rounded-lg border border-border bg-surface p-3" data-testid="pregnancy-episode-form">
      <div className="grid gap-2 sm:grid-cols-2">
        <Select label={t("pregnancy.dating")} value={form.dating} data-testid="pregnancy-dating"
          options={(["LMP", "ULTRASOUND"] as const).map((value) => ({ value, label: t(`pregnancy.dating.${value}`) }))}
          onChange={(e) => set({ dating: e.target.value as Form["dating"] })} />
        <TextInput label={t("pregnancy.lmp")} type="date" numeric value={form.lmp} data-testid="pregnancy-lmp" onChange={(e) => set({ lmp: e.target.value })} />
        {form.dating === "ULTRASOUND" && (
          <>
            <TextInput label={t("pregnancy.scanDate")} type="date" numeric value={form.scanDate} data-testid="pregnancy-scan-date" onChange={(e) => set({ scanDate: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <TextInput label={t("pregnancy.scanWeeks")} type="number" numeric min={5} max={42} value={form.scanWeeks} data-testid="pregnancy-scan-weeks" onChange={(e) => set({ scanWeeks: e.target.value })} />
              <TextInput label={t("pregnancy.scanDays")} type="number" numeric min={0} max={6} value={form.scanDays} data-testid="pregnancy-scan-days" onChange={(e) => set({ scanDays: e.target.value })} />
            </div>
          </>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <TextInput label={t("pregnancy.gravida")} type="number" numeric min={1} max={30} value={form.gravida} data-testid="pregnancy-gravida" onChange={(e) => set({ gravida: e.target.value })} />
        <TextInput label={t("pregnancy.para")} type="number" numeric min={0} max={29} value={form.para} data-testid="pregnancy-para" onChange={(e) => set({ para: e.target.value })} />
        <TextInput label={t("pregnancy.abortions")} type="number" numeric min={0} max={29} value={form.abortions} data-testid="pregnancy-abortions" onChange={(e) => set({ abortions: e.target.value })} />
      </div>
      {form.closed && (
        <div className="grid gap-2 sm:grid-cols-3" data-testid="pregnancy-close-fields">
          <Select label={t("pregnancy.outcome")} value={form.outcome} placeholder="—" data-testid="pregnancy-outcome"
            options={OUTCOMES.map((value) => ({ value, label: t(`pregnancy.outcome.${value}` as TranslationKey) }))} onChange={(e) => set({ outcome: e.target.value })} />
          <TextInput label={t("pregnancy.outcomeOn")} type="date" numeric value={form.outcomeOn} data-testid="pregnancy-outcome-on" onChange={(e) => set({ outcomeOn: e.target.value })} />
          {BIRTHS.has(form.outcome) && (
            <Select label={t("pregnancy.deliveryMode")} value={form.mode} placeholder="—" data-testid="pregnancy-delivery-mode"
              options={DELIVERY_MODES.map((value) => ({ value, label: t(`pregnancy.mode.${value}` as TranslationKey) }))} onChange={(e) => set({ mode: e.target.value })} />
          )}
        </div>
      )}
      {editing && <TextInput label={t("pregnancy.reason")} value={form.reason} maxLength={500} data-testid="pregnancy-episode-reason" onChange={(e) => set({ reason: e.target.value })} />}
      {error !== null && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex gap-2">
        <Button size="sm" loading={busy} disabled={editing && form.reason.trim() === ""} data-testid="pregnancy-episode-save" onClick={() => void save()}>{t("pregnancy.save")}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>{t("pregnancy.cancel")}</Button>
      </div>
    </div>
  );
}
