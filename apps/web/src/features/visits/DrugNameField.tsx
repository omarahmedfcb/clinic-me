// The prescription's medication name: an English or Arabic commercial name, or the scientific name, picked from the clinic's earlier
// prescriptions, its own added drugs (ruled 2026-11-21, marked) and the public list. A drug none has is added inline: a name and a strength.
import { useEffect, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { addClinicDrug, suggestDrugs, suggestMedications } from "./draft-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
interface Option { name: string; detail: string; clinicAdded: boolean; strength?: string | null }

const DEBOUNCE_MS = 200;

export function DrugNameField({ label, value, authFetch, appointmentId, onChange }: {
  label: string; value: string; authFetch: AuthFetch; appointmentId: string;
  /** `strength` is given only by a clinic-added drug, which carries one; otherwise the line's strength is left alone. */
  onChange: (name: string, strength?: string | null) => void;
}) {
  const { t } = useLocale();
  const [options, setOptions] = useState<Option[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [searched, setSearched] = useState("");
  const [adding, setAdding] = useState<{ name: string; strength: string } | null>(null);
  const [addFailed, setAddFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);

  function search(text: string): void {
    clearTimeout(timer.current);
    const query = text.trim();
    if (query === "") {
      latest.current += 1;
      setOptions([]);
      setSearched("");
      return;
    }
    timer.current = setTimeout(() => {
      const ticket = (latest.current += 1);
      void Promise.all([suggestMedications(authFetch, appointmentId, query), suggestDrugs(authFetch, appointmentId, query)]).then(([history, drugs]) => {
        // A slower answer to an older keystroke must not replace the newer list.
        if (ticket !== latest.current) return;
        const seen = new Set<string>();
        const merged: Option[] = [];
        for (const name of history.slice(0, 4)) {
          if (!seen.has(name.toLowerCase())) merged.push({ name, detail: "", clinicAdded: false });
          seen.add(name.toLowerCase());
        }
        for (const drug of drugs) {
          if (seen.has(drug.name.toLowerCase())) continue;
          seen.add(drug.name.toLowerCase());
          merged.push(drug.clinicAdded === true
            ? { name: drug.name, detail: drug.strength ?? "", clinicAdded: true, strength: drug.strength ?? null }
            : { name: drug.name, detail: [drug.arabic, drug.scientific].filter(Boolean).join(" · "), clinicAdded: false });
        }
        setOptions(merged);
        setSearched(query);
        setActive(-1);
        setOpen(true);
      });
    }, DEBOUNCE_MS);
  }

  function choose(option: Option): void {
    if (option.clinicAdded) onChange(option.name, option.strength ?? null);
    else onChange(option.name);
    setOpen(false);
    setOptions([]);
    latest.current += 1;
  }

  async function addToClinic(): Promise<void> {
    if (adding === null || adding.name.trim() === "") return;
    setBusy(true);
    setAddFailed(false);
    const added = await addClinicDrug(authFetch, appointmentId, { name: adding.name, strength: adding.strength.trim() === "" ? null : adding.strength });
    setBusy(false);
    if (added === null) return setAddFailed(true);
    onChange(added.name, added.strength ?? null);
    setAdding(null);
  }

  const noMatch = open && options.length === 0 && searched !== "";

  return (
    <div className="relative">
      <TextInput
        label={label}
        value={value}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        onChange={(event) => { onChange(event.target.value); search(event.target.value); }}
        onBlur={() => setOpen(false)}
        onFocus={() => setOpen(options.length > 0)}
        onKeyDown={(event) => {
          if (!open) return;
          if (event.key === "ArrowDown") { event.preventDefault(); setActive((at) => Math.min(at + 1, options.length - 1)); }
          else if (event.key === "ArrowUp") { event.preventDefault(); setActive((at) => Math.max(at - 1, 0)); }
          else if (event.key === "Enter" && active >= 0) { event.preventDefault(); const picked = options[active]; if (picked !== undefined) choose(picked); }
          else if (event.key === "Escape") setOpen(false);
        }}
      />
      {open && (options.length > 0 || noMatch) && (
        <ul
          role="listbox"
          data-testid="drug-options"
          className="app-scroll absolute inset-s-0 top-full z-30 mt-1.5 max-h-[min(26rem,60vh)] w-full overflow-y-auto overflow-x-hidden overscroll-contain rounded-xl border border-border-strong bg-surface py-1.5 shadow-xl ring-1 ring-black/5 sm:w-[max(100%,28rem)] sm:max-w-[min(36rem,calc(100vw-3rem))]"
        >
          {options.map((option, index) => (
            <li
              key={option.name}
              role="option"
              aria-selected={index === active}
              data-testid={option.clinicAdded ? "drug-option-clinic" : undefined}
              // mousedown, not click: the input's blur would close the list before a click lands.
              onMouseDown={(event) => { event.preventDefault(); choose(option); }}
              className={`mx-1.5 cursor-pointer rounded-lg px-3 py-2.5 text-sm transition-colors ${index === active ? "bg-primary-soft/60" : "hover:bg-surface-sunken"}`}
            >
              <span className="block wrap-break-words text-ink" dir="ltr">{option.name}</span>
              {(option.detail !== "" || option.clinicAdded) && (
                <span className="mt-0.5 block wrap-break-words text-xs text-ink-muted">
                  {option.clinicAdded && <span className="me-1 rounded bg-primary-soft px-1 text-primary" data-testid="drug-clinic-added">{t("prescription.clinicAdded")}</span>}
                  {option.detail}
                </span>
              )}
            </li>
          ))}
          {noMatch && (
            <li role="option" aria-selected={false} data-testid="drug-add-offer"
              onMouseDown={(event) => { event.preventDefault(); setAdding({ name: searched, strength: "" }); setOpen(false); }}
              className="mx-1.5 cursor-pointer rounded-lg px-3 py-2.5 text-sm text-primary hover:bg-surface-sunken">
              {t("prescription.addDrug").replace("{name}", searched)}
            </li>
          )}
        </ul>
      )}
      {adding !== null && (
        <div className="mt-2 grid gap-2 rounded-lg border border-border bg-surface-sunken p-2" data-testid="drug-add">
          <TextInput label={t("prescription.newDrugName")} value={adding.name} data-testid="drug-add-name" onChange={(event) => setAdding({ ...adding, name: event.target.value })} />
          <TextInput label={t("prescription.strength")} value={adding.strength} data-testid="drug-add-strength" onChange={(event) => setAdding({ ...adding, strength: event.target.value })} />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" loading={busy} disabled={adding.name.trim() === ""} data-testid="drug-add-save" onClick={() => void addToClinic()}>{t("prescription.newDrugSave")}</Button>
            <Button size="sm" variant="ghost" onClick={() => setAdding(null)}>{t("prescription.newDrugCancel")}</Button>
            {addFailed && <span role="alert" className="text-xs text-danger">{t("prescription.newDrugFailed")}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
