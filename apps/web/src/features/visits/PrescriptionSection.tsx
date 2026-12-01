// The visit's prescription (Q24, Q45), saved explicitly so a half-typed line never autosaves. A drug the database lacks is added
// inline to the clinic's own list. Each line needs its dose, frequency and duration with units before it saves (QA 2026-11-28 B4).
import { useEffect, useRef, useState } from "react";
import { Pill } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { EmptyState } from "../../design-system/display.tsx";
import { Select, TextInput, Textarea } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { CollapsibleSection } from "./CollapsibleSection.tsx";
import { DrugNameField } from "./DrugNameField.tsx";
import { DOSE_UNITS, DURATION_UNITS, FREQUENCY_UNITS, incompleteDose } from "./dose-words.ts";
import { loadPrescription, savePrescription, type PrescriptionLine } from "./draft-api.ts";
import { usePendingSave } from "./pending-saves.ts";
import { PrintSheetButton } from "./PrintSheetButton.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

const EMPTY_MEDICATION: PrescriptionLine = {
  medicationName: "", strength: null, form: null, quantity: null, dose: "", frequency: "", duration: "",
  doseUnit: null, frequencyUnit: null, durationUnit: null, instructions: null,
};
const orNull = (text: string): string | null => (text === "" ? null : text);

export function PrescriptionSection({ authFetch, appointmentId, visitId }: { authFetch: AuthFetch; appointmentId: string; visitId: string }) {
  const { t } = useLocale();
  const [notes, setNotesRaw] = useState("");
  const [items, setItemsRaw] = useState<PrescriptionLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  // True once the doctor has changed something that is not saved yet; every write is followed by a state update, so render reads it true.
  const changed = useRef(false);

  const setNotes = (next: string): void => { changed.current = true; setSaved(false); setNotesRaw(next); };
  const setItems = (next: PrescriptionLine[]): void => { changed.current = true; setSaved(false); setItemsRaw(next); };

  useEffect(() => {
    let cancelled = false;
    void loadPrescription(authFetch, appointmentId, visitId).then((value) => {
      if (cancelled || value === null) return;
      setNotesRaw(value.notes ?? "");
      setItemsRaw(value.items);
    });
    return () => { cancelled = true; };
  }, [authFetch, appointmentId, visitId]);

  async function save(): Promise<boolean> {
    setRefusal(null);
    setChecked(true);
    const kept = items.filter((item) => item.medicationName.trim() !== "");
    const firstIncomplete = kept.findIndex((item) => incompleteDose(item).length > 0);
    if (firstIncomplete >= 0) {
      setRefusal(refusalText({ code: "PRESCRIPTION_DOSE_REQUIRED", params: { line: firstIncomplete + 1 } }, t));
      return false;
    }
    setSaving(true);
    const value = await savePrescription(authFetch, appointmentId, visitId, { notes: notes === "" ? null : notes, items: kept });
    setSaving(false);
    if (value === null) {
      setRefusal(t("prescription.saveFailed"));
      return false;
    }
    if ("refused" in value) {
      setRefusal(refusalText(value.refused, t));
      return false;
    }
    changed.current = false;
    setChecked(false);
    setItemsRaw(value.items);
    setSaved(true);
    return true;
  }

  // Ending the visit saves what is still unsaved: a finished visit refuses these writes.
  usePendingSave(visitId, async () => (changed.current ? save() : true));

  // What is on the screen is what prints: unsaved rows are saved first. A refused save still prints what was saved.
  async function saveFirst(): Promise<boolean> {
    if (changed.current) await save();
    return true;
  }

  const setLine = (index: number, patch: Partial<PrescriptionLine>): void =>
    setItems(items.map((row, at) => (at === index ? { ...row, ...patch } : row)));

  const unitOptions = (units: readonly string[]) => [
    { value: "", label: t("prescription.unit.choose") },
    ...units.map((unit) => ({ value: unit, label: t(`prescription.unit.${unit}` as TranslationKey) })),
  ];

  return (
    <CollapsibleSection id="prescription" title={t("prescription.title")} defaultOpen unsaved={changed.current} testId="prescription" className="@container">
      {items.length === 0 && (
        <EmptyState icon={Pill} title={t("prescription.empty")} message={t("prescription.emptyHint")}
          action={<Button size="sm" variant="secondary" onClick={() => setItems([{ ...EMPTY_MEDICATION }])}>{t("prescription.add")}</Button>} />
      )}

      {items.map((item, index) => {
        const missing = checked && item.medicationName.trim() !== "" ? incompleteDose(item) : [];
        const flag = (part: "dose" | "frequency" | "duration") => (missing.includes(part) ? t("prescription.required") : undefined);
        return (
          <div key={index} className="grid gap-2 border-b border-border pb-3">
            <div className="grid gap-2 @lg:grid-cols-[2fr_1fr_1fr_1fr_auto] @lg:items-end">
              <DrugNameField
                label={t("prescription.medication")}
                value={item.medicationName}
                authFetch={authFetch}
                appointmentId={appointmentId}
                onChange={(name, strength) => setLine(index, strength === undefined ? { medicationName: name } : { medicationName: name, strength })}
              />
              {/* Q45: strength and form identify the product, quantity is what the pharmacist dispenses. Null when blank. */}
              <TextInput label={t("prescription.strength")} value={item.strength ?? ""} onChange={(event) => setLine(index, { strength: orNull(event.target.value) })} />
              <TextInput label={t("prescription.form")} value={item.form ?? ""} onChange={(event) => setLine(index, { form: orNull(event.target.value) })} />
              <TextInput label={t("prescription.quantity")} value={item.quantity ?? ""} onChange={(event) => setLine(index, { quantity: orNull(event.target.value) })} />
              <Button size="sm" variant="ghost" onClick={() => setItems(items.filter((_, at) => at !== index))}>{t("prescription.remove")}</Button>
            </div>
            <div className="grid grid-cols-2 gap-2 @2xl:grid-cols-6 items-end">
              <TextInput label={t("prescription.dose")} numeric inputMode="decimal" required value={item.dose} error={flag("dose")} onChange={(event) => setLine(index, { dose: event.target.value.trim() })} />
              <Select label={t("prescription.doseUnit")} required value={item.doseUnit ?? ""} options={unitOptions(DOSE_UNITS)} onChange={(event) => setLine(index, { doseUnit: orNull(event.target.value) })} />
              <TextInput label={t("prescription.frequency")} numeric inputMode="numeric" required={item.frequencyUnit !== "AS_NEEDED"} disabled={item.frequencyUnit === "AS_NEEDED"} value={item.frequency} error={flag("frequency")} onChange={(event) => setLine(index, { frequency: event.target.value.trim() })} />
              <Select label={t("prescription.frequencyUnit")} required value={item.frequencyUnit ?? ""} options={unitOptions(FREQUENCY_UNITS)} onChange={(event) => setLine(index, event.target.value === "AS_NEEDED" ? { frequencyUnit: "AS_NEEDED", frequency: "" } : { frequencyUnit: orNull(event.target.value) })} />
              <TextInput label={t("prescription.duration")} numeric inputMode="numeric" required={item.durationUnit !== "ONGOING"} disabled={item.durationUnit === "ONGOING"} value={item.duration} error={flag("duration")} onChange={(event) => setLine(index, { duration: event.target.value.trim() })} />
              <Select label={t("prescription.durationUnit")} required value={item.durationUnit ?? ""} options={unitOptions(DURATION_UNITS)} onChange={(event) => setLine(index, event.target.value === "ONGOING" ? { durationUnit: "ONGOING", duration: "" } : { durationUnit: orNull(event.target.value) })} />
            </div>
          </div>
        );
      })}

      <Textarea label={t("prescription.notes")} rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} />

      {refusal !== null && <p role="alert" className="text-sm text-danger" data-testid="prescription-refused">{refusal}</p>}

      <div className="flex flex-wrap gap-2">
        {items.length > 0 && <Button size="sm" variant="secondary" onClick={() => setItems([...items, { ...EMPTY_MEDICATION }])}>{t("prescription.add")}</Button>}
        <Button size="sm" loading={saving} onClick={() => void save()}>{t("prescription.save")}</Button>
        {saved && <span role="status" className="self-center text-xs text-ink-muted">{t("prescription.saved")}</span>}
        <PrintSheetButton kind="prescription" onBeforePrint={saveFirst} />
      </div>
    </CollapsibleSection>
  );
}
