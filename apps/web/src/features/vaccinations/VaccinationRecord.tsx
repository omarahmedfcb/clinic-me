// CHARTS-DESIGN §5 (V): one child's vaccination record: the compulsory doses, then the optional group with "add a vaccine" at its end.
// One row is expanded at a time; doctors save a row at a time and each save is kept; reception reads. Dates keep Latin digits.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { PLACES, saveVaccination, type EntryInput, type Place, type RecordRow, type VaccinationRecord as Record_ } from "./vaccinations-api.ts";
import { VaccinationRow } from "./VaccinationRow.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const orNull = (value: string) => (value === "" ? null : value);

function AddOptional({ record, onSave }: { record: Record_; onSave: (input: EntryInput) => Promise<string | null> }) {
  const { t, locale } = useLocale();
  const [code, setCode] = useState("");
  const [other, setOther] = useState("");
  const [givenOn, setGivenOn] = useState("");
  const [givenAt, setGivenAt] = useState<Place>("THIS_CLINIC");
  const [nextDoseOn, setNextDoseOn] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function add() {
    const doseKey = code === "OTHER" ? `opt:other:${crypto.randomUUID()}` : `opt:${code}`;
    const refused = await onSave({ doseKey, vaccineName: other, dueOn: null, given: givenOn !== "", givenOn: orNull(givenOn), givenAt: givenOn === "" ? null : givenAt, nextDoseOn: orNull(nextDoseOn) });
    setError(refused);
    if (refused === null) { setCode(""); setOther(""); setGivenOn(""); setNextDoseOn(""); }
  }

  return (
    <div className="grid gap-2 rounded-lg border border-dashed border-border p-3" data-testid="vaccination-add-optional">
      <p className="text-sm font-semibold text-ink">{t("vaccinations.addOptional")}</p>
      <Select label={t("vaccinations.vaccine")} value={code} placeholder="—" data-testid="vaccination-optional-pick"
        options={[...record.optionalVaccines.map((dose) => ({ value: dose.code, label: locale === "ar" ? `${dose.nameAr} (${dose.abbr}) · ${dose.doseAr}` : `${dose.nameEn} · ${dose.doseEn}` })),
          { value: "OTHER", label: t("vaccinations.other") }]}
        onChange={(e) => setCode(e.target.value)} />
      {code === "OTHER" && <TextInput label={t("vaccinations.otherName")} value={other} data-testid="vaccination-other-name" onChange={(e) => setOther(e.target.value)} />}
      <div className="grid gap-2 sm:grid-cols-3">
        <TextInput label={t("vaccinations.givenOn")} type="date" numeric value={givenOn} onChange={(e) => setGivenOn(e.target.value)} />
        <Select label={t("vaccinations.givenAt")} value={givenAt} options={PLACES.map((place) => ({ value: place, label: t(`vaccinations.place.${place}` as TranslationKey) }))}
          onChange={(e) => setGivenAt(e.target.value as Place)} />
        <TextInput label={t("vaccinations.nextDoseOn")} type="date" numeric value={nextDoseOn} onChange={(e) => setNextDoseOn(e.target.value)} />
      </div>
      {error !== null && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div><Button size="sm" variant="secondary" disabled={code === "" || (code === "OTHER" && other.trim() === "")} data-testid="vaccination-add" onClick={() => void add()}>{t("vaccinations.add")}</Button></div>
    </div>
  );
}

export function VaccinationRecord({ authFetch, record, readOnly, onRecord }: { authFetch: AuthFetch; record: Record_; readOnly: boolean; onRecord: (next: Record_) => void }) {
  const { t } = useLocale();
  const [expanded, setExpanded] = useState<string | null>(null);
  async function save(input: EntryInput): Promise<string | null> {
    const result = await saveVaccination(authFetch, record.patientId, input);
    if (!result.ok) return refusalText(result, t);
    onRecord(result.record);
    return null;
  }
  if (record.dateOfBirth === null) return <p className="text-sm text-ink-muted" data-testid="vaccinations-no-birth-date">{t("vaccinations.noBirthDate")}</p>;
  const rowOf = (row: RecordRow) => (
    <VaccinationRow key={`${row.doseKey}-${row.trail.length}`} row={row} readOnly={readOnly} expanded={expanded === row.doseKey}
      onToggle={() => setExpanded((current) => (current === row.doseKey ? null : row.doseKey))} onSave={save} />
  );
  const optional = record.rows.filter((row) => row.kind === "OPTIONAL");
  return (
    <div className="grid gap-4" data-testid="vaccination-record">
      {record.overdueCount > 0 && <p className="text-sm font-semibold text-danger" data-testid="vaccinations-overdue-count">{t("vaccinations.overdueCount").replace("{n}", String(record.overdueCount))}</p>}
      <section className="grid gap-2" data-testid="vaccinations-compulsory">
        <h3 className="text-xs font-semibold text-ink-muted">{t("vaccinations.compulsory")}</h3>
        <ul className="grid gap-1.5">{record.rows.filter((row) => row.kind === "COMPULSORY").map(rowOf)}</ul>
      </section>
      <section className="grid gap-2" data-testid="vaccinations-optional">
        <h3 className="text-xs font-semibold text-ink-muted">{t("vaccinations.optionalGroup")}</h3>
        {optional.length === 0 ? <p className="text-xs text-ink-muted">{t("vaccinations.noOptional")}</p> : <ul className="grid gap-1.5">{optional.map(rowOf)}</ul>}
        {!readOnly && <AddOptional record={record} onSave={save} />}
      </section>
      <p className="text-[11px] text-ink-subtle" dir="ltr" lang="en">{record.schedule.citation}</p>
    </div>
  );
}
