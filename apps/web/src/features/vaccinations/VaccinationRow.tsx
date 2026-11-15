// CHARTS-DESIGN §5 (V), the founder's review of #288: one compact row per dose, tinted by state, expanding in place. Ticking "given"
// fills today and this clinic but writes nothing until Save; a saved dose cannot be unticked, only corrected by a new entry.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { PLACES, type EntryInput, type Place, type RecordRow } from "./vaccinations-api.ts";

type Draft = { dueOn: string; given: boolean; givenOn: string; place: Place; nextDoseOn: string };
export type RowState = "given" | "overdue" | "upcoming";

export const rowState = (row: RecordRow): RowState => (row.current?.given === true ? "given" : row.overdue ? "overdue" : "upcoming");
const TINT: Record<RowState, string> = { given: "bg-success-soft", overdue: "bg-danger-soft", upcoming: "bg-surface" };

export function localToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const draftOf = (row: RecordRow): Draft => ({
  dueOn: row.current?.dueOn ?? row.dueOn ?? "", given: row.current?.given ?? false, givenOn: row.current?.givenOn ?? "",
  place: row.current?.givenAt ?? "THIS_CLINIC", nextDoseOn: row.current?.nextDoseOn ?? row.suggestedNextDoseOn ?? "",
});
const orNull = (value: string) => (value === "" ? null : value);
const stamp = (iso: string) => iso.slice(0, 16).replace("T", " ");

export function VaccinationRow({ row, readOnly, expanded, onToggle, onSave }: {
  row: RecordRow; readOnly: boolean; expanded: boolean; onToggle: () => void; onSave: (input: EntryInput) => Promise<string | null>;
}) {
  const { t, locale } = useLocale();
  const [draft, setDraft] = useState<Draft>(() => draftOf(row));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const [reason, setReason] = useState("");
  const state = rowState(row);
  const savedGiven = row.current?.given === true;
  const correction = row.current !== null;
  const name = row.dose === null ? row.vaccineName : locale === "ar" ? `${row.dose.nameAr} (${row.dose.abbr})` : row.dose.nameEn;
  const dose = row.dose === null ? "" : locale === "ar" ? row.dose.doseAr : row.dose.doseEn;
  const changed = JSON.stringify(draft) !== JSON.stringify(draftOf(row));
  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  const summary = savedGiven && row.current?.givenOn != null
    ? t("vaccinations.givenShort").replace("{date}", row.current.givenOn)
    : row.dueOn !== null ? t("vaccinations.dueShort").replace("{date}", row.dueOn) : "";

  useEffect(() => {
    if (!expanded) { setDraft(draftOf(row)); setReason(""); setError(null); setHistory(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  function tick(checked: boolean) {
    if (checked) set({ given: true, givenOn: draft.givenOn === "" ? localToday() : draft.givenOn, place: draft.place });
    else set({ given: false, givenOn: "" });
    if (checked && !expanded) onToggle();
  }

  async function save() {
    setBusy(true);
    const refused = await onSave({
      doseKey: row.doseKey, vaccineName: row.vaccineName, dueOn: orNull(draft.dueOn), given: draft.given,
      givenOn: draft.given ? orNull(draft.givenOn) : null, givenAt: draft.given ? draft.place : null, nextDoseOn: orNull(draft.nextDoseOn),
      ...(correction ? { reason: reason.trim() } : {}),
    });
    setBusy(false);
    setError(refused);
  }

  return (
    <li className={`rounded-lg border border-border ${TINT[state]}`} data-testid={`vaccination-row-${row.doseKey}`} data-state={state}>
      <div className="flex items-center gap-3 px-3 py-2">
        <button type="button" className="min-w-0 flex-1 text-start" aria-expanded={expanded} data-testid={`vaccination-toggle-${row.doseKey}`} onClick={onToggle}>
          <span className="block text-sm font-semibold text-ink">{name}{dose === "" ? "" : ` · ${dose}`}</span>
          {summary !== "" && <span className="numeric block text-xs text-ink-muted">{summary}</span>}
        </button>
        {row.overdue && <span className="rounded-full bg-danger px-2 py-0.5 text-xs text-surface" data-testid={`vaccination-overdue-${row.doseKey}`}>{t("vaccinations.overdue")}</span>}
        <input type="checkbox" className="h-5 w-5 shrink-0" aria-label={t("vaccinations.markGiven")} checked={draft.given} disabled={readOnly || savedGiven}
          data-testid={`vaccination-given-${row.doseKey}`} onChange={(e) => tick(e.target.checked)} />
      </div>
      {expanded && (
        <div className="grid gap-2 border-t border-border px-3 py-3" data-testid={`vaccination-details-${row.doseKey}`}>
          <div className="grid gap-2 sm:grid-cols-2">
            {row.kind === "COMPULSORY" && (
              <TextInput label={t("vaccinations.dueOn")} type="date" numeric value={draft.dueOn} disabled={readOnly} onChange={(e) => set({ dueOn: e.target.value })} />
            )}
            {draft.given && (
              <>
                <TextInput label={t("vaccinations.givenOn")} type="date" numeric value={draft.givenOn} disabled={readOnly} data-testid={`vaccination-given-on-${row.doseKey}`}
                  onChange={(e) => set({ givenOn: e.target.value })} />
                <Select label={t("vaccinations.givenAt")} value={draft.place} disabled={readOnly} data-testid={`vaccination-place-${row.doseKey}`}
                  options={PLACES.map((place) => ({ value: place, label: t(`vaccinations.place.${place}` as TranslationKey) }))} onChange={(e) => set({ place: e.target.value as Place })} />
              </>
            )}
            <TextInput label={t("vaccinations.nextDoseOn")} type="date" numeric value={draft.nextDoseOn} disabled={readOnly} data-testid={`vaccination-next-${row.doseKey}`}
              onChange={(e) => set({ nextDoseOn: e.target.value })} />
          </div>
          {row.current !== null && (
            <p className="text-xs text-ink-muted" data-testid={`vaccination-saved-by-${row.doseKey}`}>
              {t("vaccinations.savedBy").replace("{name}", row.current.recordedBy).replace("{when}", stamp(row.current.recordedAt))}
              {row.trail.length > 1 && (
                <button type="button" className="ms-2 underline" onClick={() => setHistory(!history)}>{t("vaccinations.history").replace("{n}", String(row.trail.length))}</button>
              )}
            </p>
          )}
          {history && (
            <ul className="grid gap-1 text-xs text-ink-muted" data-testid={`vaccination-trail-${row.doseKey}`}>
              {[...row.trail].reverse().map((entry) => (
                <li key={entry.recordedAt}>
                  {`${stamp(entry.recordedAt)} · ${entry.recordedBy} · `}
                  {entry.given ? `${t("vaccinations.given")} ${entry.givenOn ?? ""}` : t("vaccinations.notGiven")}
                  {entry.reason !== null && <span data-testid="vaccination-trail-reason">{` · ${t("vaccinations.reasonShort").replace("{reason}", entry.reason)}`}</span>}
                </li>
              ))}
            </ul>
          )}
          {error !== null && <p role="alert" className="text-sm text-danger">{error}</p>}
          {!readOnly && changed && correction && (
            <TextInput label={t("vaccinations.reason")} value={reason} maxLength={500} data-testid={`vaccination-reason-${row.doseKey}`} onChange={(e) => setReason(e.target.value)} />
          )}
          {!readOnly && changed && (
            <div><Button size="sm" variant="secondary" loading={busy} disabled={correction && reason.trim() === ""} data-testid={`vaccination-save-${row.doseKey}`}
              onClick={() => void save()}>{t("vaccinations.save")}</Button></div>
          )}
        </div>
      )}
    </li>
  );
}
