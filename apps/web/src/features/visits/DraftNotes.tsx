// The visit's free text, autosaved by the screen's saver: the v2 details tab, complaint through notes with the examination in its place
// (DESIGN-SYSTEM.md v2 §5.1), marked «لم يُحفظ بعد» while text waits for the server.
import { Textarea } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { CollapsibleSection } from "./CollapsibleSection.tsx";
import { DRAFT_FIELDS, type DraftField } from "./draft-api.ts";
import type { DraftText } from "./draft-store.ts";

export const DETAIL_FIELDS: DraftField[] = ["complaint", "medicalHistory", "examination", "diagnosis", "treatmentPlan", "doctorNotes"];

export function DraftNotes({ text, completed, unsaved, onEdit, id = "notes", fields = DRAFT_FIELDS }: {
  text: DraftText; completed: boolean; unsaved: boolean; onEdit: (field: DraftField, value: string) => void; id?: string; fields?: readonly DraftField[];
}) {
  const { t } = useLocale();
  return (
    <CollapsibleSection id={id} title={t("draft.notesTitle")} defaultOpen unsaved={unsaved}>
      <form className="grid gap-4" onSubmit={(event) => event.preventDefault()}>
        {fields.map((field) => (
          <Textarea
            key={field}
            label={t(`draft.field.${field}` as TranslationKey)}
            value={text[field] ?? ""}
            rows={field === "doctorNotes" || field === "treatmentPlan" || field === "examination" ? 5 : 3}
            // A finished visit is corrected through an amendment with a reason (Q6), never by typing into it.
            disabled={completed}
            onChange={(event) => onEdit(field, event.target.value)}
          />
        ))}
      </form>
    </CollapsibleSection>
  );
}
