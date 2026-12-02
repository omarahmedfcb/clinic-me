// The save on each schedule section's header, «حفظ القسم»; the unsaved mark lives in the page's action bar only (#335 review).
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";

export function SaveBar({ saving, disabled = false, onSave, testId }: { saving: boolean; disabled?: boolean; onSave: () => void; testId: string }) {
  const { t } = useLocale();
  return (
    <div className="flex items-center gap-2 print:hidden">
      <Button size="sm" variant="secondary" loading={saving} disabled={disabled} data-testid={testId} onClick={onSave}>{t("schedules.section.save")}</Button>
    </div>
  );
}
