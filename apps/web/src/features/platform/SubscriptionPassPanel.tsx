// Ruled 2026-11-03: after a deploy the expiry pass acts on nothing until an operator confirms its report. This shows each report still
// waiting (who it would suspend, pause or resume) and the confirmation; fix what it names first. Hidden when nothing waits.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { confirmPassReport, loadPassReports, type PassReport } from "./platform-api.ts";
import { refusalText } from "./refusal-text.ts";

const LISTS = ["wouldSuspend", "wouldPause", "wouldResume"] as const;

export function SubscriptionPassPanel({ onConfirmed }: { onConfirmed?: () => void }) {
  const { t } = useLocale();
  const [waiting, setWaiting] = useState<PassReport[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  const refresh = useCallback(async () => setWaiting(((await loadPassReports()) ?? []).filter((row) => row.confirmedAt === null)), []);
  useEffect(() => void refresh(), [refresh]);

  async function confirm(commit: string): Promise<void> {
    setBusy(commit);
    setRefusal(null);
    const result = await confirmPassReport(commit);
    setBusy(null);
    if (!result.ok) return setRefusal(refusalText(t, result.code, result.params));
    await refresh();
    onConfirmed?.();
  }

  if (waiting.length === 0) return null;
  return (
    <div className="mb-4" data-testid="subscription-pass-panel">
      <Card title={t("platform.pass.title")} subtitle={t("platform.pass.subtitle")}>
        {refusal !== null && <p role="alert" className="mb-2 text-sm text-danger">{refusal}</p>}
        <ul className="flex flex-col gap-3">
          {waiting.map((row) => (
            <li key={row.deployedCommit} className="rounded-lg border border-warning bg-warning-soft p-3 text-sm" data-testid={`pass-${row.deployedCommit}`}>
              <p className="mb-2 text-xs text-ink-muted"><span className="numeric" dir="ltr">{row.deployedCommit.slice(0, 12)}</span></p>
              {LISTS.map((list) => (
                <p key={list} className="text-ink" data-testid={`pass-${list}`}>
                  {t(`platform.pass.${list}` as TranslationKey)}{" "}
                  {(row.report[list] ?? []).length === 0 ? t("platform.pass.none") : (row.report[list] ?? []).join("، ")}
                </p>
              ))}
              <div className="mt-3">
                <Button size="sm" loading={busy === row.deployedCommit} data-testid={`pass-confirm-${row.deployedCommit}`} onClick={() => void confirm(row.deployedCommit)}>
                  {t("platform.pass.confirm")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
