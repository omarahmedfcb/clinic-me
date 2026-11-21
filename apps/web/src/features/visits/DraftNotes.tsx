// The visit's free text (complaint, diagnosis, plan, notes) under one folding header, autosaved by the screen's saver.
// Split from VisitDraftScreen on 2026-11-21; the header carries «لم يُحفظ بعد» while text is waiting for the server.
import { Textarea } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { CollapsibleSection } from "./CollapsibleSection.tsx";
import { DRAFT_FIELDS, type DraftField } from "./draft-api.ts";
import type { DraftText } from "./draft-store.ts";

export function DraftNotes({ text, completed, unsaved, onEdit }: { text: DraftText; completed: boolean; unsaved: boolean; onEdit: (field: DraftField, value: string) => void }) {
  const { t } = useLocale();
  return (
    <CollapsibleSection id="notes" title={t("draft.notesTitle")} hasContent={DRAFT_FIELDS.some((field) => (text[field] ?? "") !== "")} unsaved={unsaved}>
      <form className="grid gap-4" onSubmit={(event) => event.preventDefault()}>
        {DRAFT_FIELDS.map((field) => (
          <Textarea
            key={field}
            label={t(`draft.field.${field}` as TranslationKey)}
            value={text[field] ?? ""}
            rows={field === "doctorNotes" || field === "treatmentPlan" ? 5 : 3}
            // A finished visit is corrected through an amendment with a reason (Q6), never by typing into it.
            disabled={completed}
            onChange={(event) => onEdit(field, event.target.value)}
          />
        ))}
      </form>
    </CollapsibleSection>
  );
}
