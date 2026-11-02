// One branch's fields, for creating and for editing: name, prefix, address, phones, printed hours. The prefix is shown fixed
// once numbers have been issued with it (§3), so the form never offers an edit the database would refuse.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { BranchDraft } from "./branches-api.ts";

export const EMPTY_DRAFT: BranchDraft = { name: "", address: "", phone: "", secondaryPhone: "", printedWorkingHours: "", prefix: "" };

export function BranchForm({
  initial,
  prefixFixed,
  busy,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: BranchDraft;
  prefixFixed: boolean;
  busy: boolean;
  submitLabel: string;
  onSubmit: (draft: BranchDraft) => void;
  onCancel?: () => void;
}) {
  const { t } = useLocale();
  const [draft, setDraft] = useState(initial);
  const set = (key: keyof BranchDraft) => (event: { target: { value: string } }) => setDraft({ ...draft, [key]: event.target.value });
  const ready = draft.name.trim() !== "" && draft.address.trim() !== "" && draft.phone.trim() !== "" && (prefixFixed || draft.prefix.trim() !== "");

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      data-testid="branch-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onSubmit(draft);
      }}
    >
      <TextInput label={t("settings.branches.name")} required value={draft.name} onChange={set("name")} data-testid="branch-name" />
      <TextInput
        label={t("settings.branches.prefix")}
        hint={prefixFixed ? t("settings.branches.prefixFixed") : t("settings.branches.prefixHint")}
        required={!prefixFixed}
        disabled={prefixFixed}
        value={draft.prefix}
        onChange={set("prefix")}
        data-testid="branch-prefix"
      />
      <TextInput label={t("settings.branches.address")} required value={draft.address} onChange={set("address")} data-testid="branch-address" />
      <TextInput label={t("settings.branches.phone")} required numeric value={draft.phone} onChange={set("phone")} data-testid="branch-phone" />
      <TextInput label={t("settings.branches.secondaryPhone")} numeric value={draft.secondaryPhone} onChange={set("secondaryPhone")} />
      <TextInput label={t("settings.branches.hours")} value={draft.printedWorkingHours} onChange={set("printedWorkingHours")} />
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" loading={busy} disabled={!ready} data-testid="branch-save">
          {submitLabel}
        </Button>
        {onCancel !== undefined && (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}
