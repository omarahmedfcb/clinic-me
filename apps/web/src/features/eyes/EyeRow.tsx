// CHARTS-DESIGN §12.1: one eye examination, a compact row expanding in place to the two eyes side by side (OD, OS) at most 640 px wide:
// acuity three ways, IOP, and the spectacle prescription. Nothing is written before Save; a re-save needs a reason.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { rangeText } from "../../i18n/refusals.ts";

/** A refused save: every out-of-range field (`od.add`, `pd`) shown under its own input, or one message for any other refusal. */
export interface Refused { message: string | null; fields: string[] }
import { diopter, EMPTY_SIDE, VISUAL_ACUITY, type EyeInput, type EyeRow as Row, type EyeSide } from "./eyes-api.ts";

type Eye = "od" | "os";
type Form = Record<Eye, Record<keyof EyeSide, string>> & { pd: string; nearPd: string };
const KEYS: (keyof EyeSide)[] = ["vaUnaided", "vaCorrected", "vaPinhole", "iop", "sphere", "cylinder", "axis", "add"];
const NUMBERS = new Set<keyof EyeSide>(["iop", "sphere", "cylinder", "axis", "add"]);
const text = (value: number | null | undefined) => (value == null ? "" : String(value));
const numberOf = (value: string) => (value.trim() === "" ? null : Number(value));

const formOf = (row: Row | null): Form => {
  const of = (side: EyeSide) => Object.fromEntries(KEYS.map((key) => [key, side[key] === null ? "" : String(side[key])])) as Record<keyof EyeSide, string>;
  return { od: of(row?.current.od ?? EMPTY_SIDE), os: of(row?.current.os ?? EMPTY_SIDE), pd: text(row?.current.pd), nearPd: text(row?.current.nearPd) };
};
const sideOf = (form: Record<keyof EyeSide, string>): EyeSide =>
  Object.fromEntries(KEYS.map((key) => [key, form[key].trim() === "" ? null : NUMBERS.has(key) ? Number(form[key]) : form[key]])) as unknown as EyeSide;
const stamp = (iso: string) => iso.slice(0, 16).replace("T", " ");

export function EyeRow({ row, date, expanded, readOnly, onToggle, onSave }: {
  row: Row | null; date: string; expanded: boolean; readOnly: boolean; onToggle: () => void; onSave: (input: Omit<EyeInput, "appointmentId">) => Promise<Refused | null>;
}) {
  const { t } = useLocale();
  const [form, setForm] = useState<Form>(() => formOf(row));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string[]>([]);
  const fieldError = (field: string) => (invalid.includes(field) ? rangeText(t)(field) : undefined);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const key = row?.visitId ?? "new";
  const correcting = row !== null;
  const changed = JSON.stringify(form) !== JSON.stringify(formOf(row));
  const set = (eye: Eye, field: keyof EyeSide, value: string) => setForm((current) => ({ ...current, [eye]: { ...current[eye], [field]: value } }));
  const c = row?.current;
  const summary = c === undefined ? "" : [
    `OD ${c.od.vaCorrected ?? c.od.vaUnaided ?? "—"}`, `OS ${c.os.vaCorrected ?? c.os.vaUnaided ?? "—"}`,
    c.od.iop !== null || c.os.iop !== null ? `IOP ${c.od.iop ?? "—"}/${c.os.iop ?? "—"}` : null,
    c.od.sphere !== null ? `SPH ${diopter(c.od.sphere)}/${diopter(c.os.sphere)}` : null,
  ].filter((part) => part !== null).join(" · ");

  useEffect(() => {
    if (!expanded) { setForm(formOf(row)); setReason(""); setError(null); setInvalid([]); setHistory(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  async function save() {
    setBusy(true);
    const refused = await onSave({ ...(correcting ? { visitId: row.visitId, reason: reason.trim() } : {}), od: sideOf(form.od), os: sideOf(form.os), pd: numberOf(form.pd), nearPd: numberOf(form.nearPd) });
    setBusy(false);
    setError(refused?.message ?? null);
    setInvalid(refused?.fields ?? []);
  }
  const acuity = (eye: Eye, field: "vaUnaided" | "vaCorrected" | "vaPinhole") => (
    <Select label={t(`eyes.${field}`)} value={form[eye][field]} placeholder="—" disabled={readOnly} data-testid={`eye-${eye}-${field}-${key}`}
      options={VISUAL_ACUITY.map((value) => ({ value, label: value }))} onChange={(e) => set(eye, field, e.target.value)} />
  );
  const number = (eye: Eye, field: "iop" | "sphere" | "cylinder" | "axis" | "add", step: string, label: string) => (
    <TextInput label={label} type="number" numeric step={step} value={form[eye][field]} disabled={readOnly} data-testid={`eye-${eye}-${field}-${key}`} error={fieldError(`${eye}.${field}`)}
      onChange={(e) => set(eye, field, e.target.value)} />
  );
  const column = (eye: Eye) => (
    <fieldset className="grid content-start gap-2" data-testid={`eye-${eye}-${key}`}>
      <legend className="text-xs font-semibold text-ink">{t(eye === "od" ? "eyes.right" : "eyes.left")}</legend>
      {acuity(eye, "vaUnaided")}{acuity(eye, "vaCorrected")}{acuity(eye, "vaPinhole")}
      {number(eye, "iop", "0.5", t("eyes.iop"))}
      <p className="mt-1 text-xs font-semibold text-ink-muted">{t("eyes.rx")}</p>
      <div className="grid grid-cols-2 gap-2" dir="ltr">
        {number(eye, "sphere", "0.25", t("eyes.sphere"))}{number(eye, "cylinder", "0.25", t("eyes.cylinder"))}
        {number(eye, "axis", "1", t("eyes.axis"))}{number(eye, "add", "0.25", t("eyes.add"))}
      </div>
    </fieldset>
  );

  return (
    <li className="max-w-[640px] rounded-lg border border-border bg-surface" data-testid={`eye-row-${key}`}>
      <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-start" aria-expanded={expanded} data-testid={`eye-toggle-${key}`} onClick={onToggle}>
        <span className="numeric text-sm font-semibold text-ink">{row === null ? t("eyes.addVisit") : date}</span>
        {summary !== "" && <span className="numeric ms-auto text-xs text-ink-muted" dir="ltr">{summary}</span>}
      </button>
      {expanded && (
        <div className="grid gap-3 border-t border-border px-3 py-3" data-testid={`eye-details-${key}`}>
          <div className="grid gap-4 sm:grid-cols-2">{column("od")}{column("os")}</div>
          <div className="grid gap-2 sm:grid-cols-2" data-testid={`eye-pd-${key}`}>
            <TextInput label={t("eyes.pd")} hint={t("eyes.pdHint")} type="number" numeric step="0.5" value={form.pd} disabled={readOnly} data-testid={`eye-pd-distance-${key}`} error={fieldError("pd")}
              onChange={(e) => setForm((current) => ({ ...current, pd: e.target.value }))} />
            <TextInput label={t("eyes.nearPd")} type="number" numeric step="0.5" value={form.nearPd} disabled={readOnly} data-testid={`eye-pd-near-${key}`} error={fieldError("nearPd")}
              onChange={(e) => setForm((current) => ({ ...current, nearPd: e.target.value }))} />
          </div>
          {row !== null && (
            <p className="text-xs text-ink-muted">
              {t("eyes.savedBy").replace("{name}", row.current.recordedBy).replace("{when}", stamp(row.current.recordedAt))}
              {row.trail.length > 1 && <button type="button" className="ms-2 underline" onClick={() => setHistory(!history)}>{t("eyes.history").replace("{n}", String(row.trail.length))}</button>}
            </p>
          )}
          {history && row !== null && (
            <ul className="grid gap-1 text-xs text-ink-muted" data-testid={`eye-trail-${key}`}>
              {[...row.trail].reverse().map((entry) => (
                <li key={entry.recordedAt}>{`${stamp(entry.recordedAt)} · ${entry.recordedBy}`}{entry.reason !== null && ` · ${t("eyes.reasonShort").replace("{reason}", entry.reason)}`}</li>
              ))}
            </ul>
          )}
          {error !== null && <p role="alert" className="text-sm text-danger">{error}</p>}
          {!readOnly && changed && correcting && (
            <TextInput label={t("eyes.reason")} value={reason} maxLength={500} data-testid={`eye-reason-${key}`} onChange={(e) => setReason(e.target.value)} />
          )}
          {!readOnly && changed && (
            <div><Button size="sm" variant="secondary" loading={busy} disabled={correcting && reason.trim() === ""} data-testid={`eye-save-${key}`} onClick={() => void save()}>{t("eyes.save")}</Button></div>
          )}
        </div>
      )}
    </li>
  );
}
