// LOCAL-ARCHIVE-DESIGN §10.5: the one metadata line on the patient page for the admin and the desk, under visits.readIndex: how many
// studies are kept on devices, their type, date and device. No file name, no hash, no open action: the file is never theirs to reach.
import { useEffect, useState } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
import { loadSummary, type ArchiveSummary } from "./archive-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function ArchiveSummaryLine({ authFetch, patientId }: { authFetch: AuthFetch; patientId: string }) {
  const { t, locale } = useLocale();
  const [summary, setSummary] = useState<ArchiveSummary | null>(null);
  useEffect(() => {
    let live = true;
    void loadSummary(authFetch, patientId).then((result) => { if (live && result.ok && Array.isArray(result.value.studies)) setSummary(result.value); });
    return () => { live = false; };
  }, [authFetch, patientId]);
  if (summary === null || summary.count === 0) return null;
  const studies = summary.studies.map((s) => `${t(`attachments.category.${s.category}` as TranslationKey)} · ${formatDate(s.createdAt, locale, NUMERIC_DATE)} · ${s.deviceLabel}`).join("، ");
  return (
    <p className="text-sm text-ink" data-testid="archive-summary-line">
      <span className="numeric font-semibold">{t("archive.summary").replace("{count}", String(summary.count))}</span>
      <span className="ms-2 text-ink-muted">{studies}</span>
    </p>
  );
}
