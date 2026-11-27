// The save on each schedule section's header: every section saves the same working week, so each shows the same unsaved mark.
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";

export function SaveBar({ dirty, saving, disabled = false, onSave, testId }: { dirty: boolean; saving: boolean; disabled?: boolean; onSave: () => void; testId: string }) {
  const { t } = useLocale();
  return (
    <div className="flex items-center gap-2 print:hidden">
      {dirty && <span className="rounded bg-warning-soft px-2 py-0.5 text-xs text-warning">{t("schedules.unsaved")}</span>}
      <Button size="sm" loading={saving} disabled={disabled} data-testid={testId} onClick={onSave}>{t("schedules.pattern.save")}</Button>
    </div>
  );
}
