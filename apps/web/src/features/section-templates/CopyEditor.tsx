// Release F3b: one specialty's own copy. Default fields can be hidden and moved, never renamed or removed; own fields (Latin
// labels, at most 20) can be added, moved, hidden and removed. Saved as a whole; a refusal is its sentence.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import { fieldLabel } from "../visits/section-labels.ts";
import { MAX_OWN_FIELDS, OWN_FIELD_TYPES, OWN_LABEL, asEdit, saveOwnCopy, type CopyField, type FieldEdit, type FieldType, type OwnFieldType } from "./section-templates-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type Row = (CopyField | (FieldEdit & { source: "own"; label: string; type: FieldType })) & { hidden: boolean };

export function CopyEditor({ authFetch, copy, onSaved }: { authFetch: AuthFetch; copy: { id: string; fields: CopyField[] }; onSaved: () => void }) {
  const { t, locale } = useLocale();
  const [rows, setRows] = useState<Row[]>(copy.fields);
  const [label, setLabel] = useState("");
  const [type, setType] = useState<OwnFieldType>("text");
  const [unit, setUnit] = useState("");
  const [choices, setChoices] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "saved" | "error"; text: string } | null>(null);

  const ownCount = rows.filter((row) => row.source === "own").length;
  const choiceList = choices.split(",").map((choice) => choice.trim()).filter((choice) => choice !== "");
  const canAdd = ownCount < MAX_OWN_FIELDS && OWN_LABEL.test(label.trim()) && (type !== "choice" || choiceList.length >= 2);

  const move = (index: number, by: -1 | 1) => setRows((current) => {
    const next = [...current];
    const target = index + by;
    if (target < 0 || target >= next.length) return current;
    [next[index], next[target]] = [next[target] as Row, next[index] as Row];
    return next;
  });

  function add(): void {
    const row: Row = { source: "own", hidden: false, label: label.trim(), type };
    if (type === "number" && unit.trim() !== "") row.unit = unit.trim();
    if (type === "choice") row.choices = choiceList;
    setRows((current) => [...current, row]);
    setLabel("");
    setUnit("");
    setChoices("");
  }

  async function save(): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await saveOwnCopy(authFetch, copy.id, rows.map((row) => ("key" in row && row.key !== undefined ? asEdit(row as CopyField) : { hidden: row.hidden, label: row.label, type: row.type, ...(row.unit === undefined ? {} : { unit: row.unit }), ...(row.choices === undefined ? {} : { choices: row.choices }) })));
    setBusy(false);
    if (!result.ok) return setMessage({ kind: "error", text: refusalText(result, t) });
    setRows(result.copy.fields);
    setMessage({ kind: "saved", text: t("sectionTemplates.saved") });
    onSaved();
  }

  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col gap-1.5" data-testid="copy-fields">
        {rows.map((row, index) => (
          <li key={row.key ?? `new-${index}`} className={`flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-3 py-1.5 text-sm ${row.hidden ? "opacity-50" : ""}`} data-testid={`copy-field-${index}`}>
            <span className="min-w-40 flex-1">{fieldLabel(row, { t, locale })}<span className="ms-2 text-xs text-ink-subtle">{t(`sectionTemplates.type.${row.type}`)}{row.unit === undefined ? "" : ` · ${row.unit}`}</span></span>
            <span className="text-xs text-ink-muted" dir="auto">{t(row.source === "own" ? "sectionTemplates.own" : "sectionTemplates.default")}</span>
            <label className="flex items-center gap-1 text-xs" dir="auto">
              <input type="checkbox" checked={row.hidden} data-testid={`copy-hide-${index}`} onChange={(e) => setRows((current) => current.map((r, i) => (i === index ? { ...r, hidden: e.target.checked } : r)))} />
              {t("sectionTemplates.hide")}
            </label>
            <Button size="sm" variant="ghost" aria-label={t("sectionTemplates.up")} data-testid={`copy-up-${index}`} onClick={() => move(index, -1)}>↑</Button>
            <Button size="sm" variant="ghost" aria-label={t("sectionTemplates.down")} data-testid={`copy-down-${index}`} onClick={() => move(index, 1)}>↓</Button>
            {row.source === "own" && (
              <Button size="sm" variant="ghost" data-testid={`copy-remove-${index}`} onClick={() => setRows((current) => current.filter((_, i) => i !== index))}>{t("sectionTemplates.remove")}</Button>
            )}
          </li>
        ))}
      </ol>

      <div className="grid gap-2 rounded-xl bg-surface-sunken p-3 sm:grid-cols-2" data-testid="own-field-form">
        <TextInput label={t("sectionTemplates.ownLabel")} hint={t("sectionTemplates.ownLabelHint")} value={label} dir="ltr" data-testid="own-label"
          error={label.trim() !== "" && !OWN_LABEL.test(label.trim()) ? t("refusal.LABEL_NOT_LATIN") : undefined} onChange={(e) => setLabel(e.target.value)} />
        <Select label={t("sectionTemplates.ownType")} value={type} data-testid="own-type" options={OWN_FIELD_TYPES.map((value) => ({ value, label: t(`sectionTemplates.type.${value}`) }))} onChange={(e) => setType(e.target.value as OwnFieldType)} />
        {type === "number" && <TextInput label={t("sectionTemplates.ownUnit")} value={unit} dir="ltr" data-testid="own-unit" onChange={(e) => setUnit(e.target.value)} />}
        {type === "choice" && <TextInput label={t("sectionTemplates.ownChoices")} hint={t("sectionTemplates.ownChoicesHint")} value={choices} dir="ltr" data-testid="own-choices" onChange={(e) => setChoices(e.target.value)} />}
        <div className="flex items-end gap-2 sm:col-span-2">
          <Button variant="secondary" disabled={!canAdd} data-testid="own-add" onClick={add}>{t("sectionTemplates.add")}</Button>
          <span className="numeric text-xs text-ink-muted" data-testid="own-count">{t("sectionTemplates.ownCount").replace("{count}", String(ownCount)).replace("{max}", String(MAX_OWN_FIELDS))}</span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <Button loading={busy} data-testid="copy-save" onClick={() => void save()}>{t("sectionTemplates.save")}</Button>
        {message !== null && <span role={message.kind === "error" ? "alert" : "status"} className={`rounded-full px-3 py-1 text-xs font-semibold ${message.kind === "error" ? "bg-danger-soft text-danger" : "bg-success-soft text-success"}`} data-testid="copy-message">{message.text}</span>}
      </div>
    </div>
  );
}
