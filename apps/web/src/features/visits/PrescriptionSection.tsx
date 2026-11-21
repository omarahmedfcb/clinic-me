// The visit's prescription (Q24, Q45), saved explicitly so a half-typed line never autosaves. Split from OrdersSection on 2026-11-21;
// a drug the database lacks is added inline from the name field to the clinic's own list, and prints like any other.
import { useEffect, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput, Textarea } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { CollapsibleSection } from "./CollapsibleSection.tsx";
import { DrugNameField } from "./DrugNameField.tsx";
import { loadPrescription, savePrescription, type PrescriptionLine } from "./draft-api.ts";
import { usePendingSave } from "./pending-saves.ts";
import { PrintSheetButton } from "./PrintSheetButton.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

const EMPTY_MEDICATION: PrescriptionLine = {
  medicationName: "", strength: null, form: null, quantity: null, dose: "", frequency: "", duration: "", instructions: null,
};
const orNull = (text: string): string | null => (text === "" ? null : text);

export function PrescriptionSection({ authFetch, appointmentId, visitId }: { authFetch: AuthFetch; appointmentId: string; visitId: string }) {
  const { t } = useLocale();
  const [notes, setNotesRaw] = useState("");
  const [items, setItemsRaw] = useState<PrescriptionLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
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
    setSaving(true);
    const kept = items.filter((item) => item.medicationName.trim() !== "");
    const value = await savePrescription(authFetch, appointmentId, visitId, { notes: notes === "" ? null : notes, items: kept });
    setSaving(false);
    if (value === null) return false;
    changed.current = false;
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

  return (
    <CollapsibleSection id="prescription" title={t("prescription.title")} hasContent={items.length > 0 || notes !== ""} unsaved={changed.current} testId="prescription">
      {items.length === 0 && <p className="text-xs text-ink-subtle">{t("prescription.empty")}</p>}

      {items.map((item, index) => (
        <div key={index} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr_auto] sm:items-end">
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
          <TextInput label={t("prescription.dose")} value={item.dose} onChange={(event) => setLine(index, { dose: event.target.value })} />
          <TextInput label={t("prescription.frequency")} value={item.frequency} onChange={(event) => setLine(index, { frequency: event.target.value })} />
          <TextInput label={t("prescription.duration")} value={item.duration} onChange={(event) => setLine(index, { duration: event.target.value })} />
          <TextInput label={t("prescription.quantity")} value={item.quantity ?? ""} onChange={(event) => setLine(index, { quantity: orNull(event.target.value) })} />
          <Button size="sm" variant="ghost" onClick={() => setItems(items.filter((_, at) => at !== index))}>{t("prescription.remove")}</Button>
        </div>
      ))}

      <Textarea label={t("prescription.notes")} rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} />

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setItems([...items, { ...EMPTY_MEDICATION }])}>{t("prescription.add")}</Button>
        <Button size="sm" loading={saving} onClick={() => void save()}>{t("prescription.save")}</Button>
        {saved && <span role="status" className="self-center text-xs text-ink-muted">{t("prescription.saved")}</span>}
        <PrintSheetButton kind="prescription" onBeforePrint={saveFirst} />
      </div>
    </CollapsibleSection>
  );
}
