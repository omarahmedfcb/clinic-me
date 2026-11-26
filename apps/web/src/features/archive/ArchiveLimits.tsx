// LOCAL-ARCHIVE-DESIGN §6, §10.3: the five limits, stated plainly in Arabic wherever a doctor or an admin meets the archive.
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";

export function ArchiveLimits() {
  const { t } = useLocale();
  return (
    <div className="text-xs text-ink-muted" data-testid="archive-limits">
      <p className="font-semibold">{t("archive.limits.title")}</p>
      <ol className="ms-4 list-decimal">
        {[1, 2, 3, 4, 5].map((n) => <li key={n} data-testid={`archive-limit-${n}`}>{t(`archive.limit.${n}` as TranslationKey)}</li>)}
      </ol>
    </div>
  );
}
