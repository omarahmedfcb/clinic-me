// Step 6.6's screen: after a branch is created, each future-dated exception is put to the clinic admin — keep it where it
// is, or copy it to the new branch. An every-branch one already applies there, so it is only acknowledged. One answer each.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatClock } from "../../i18n/time.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { decideExceptionReview, loadExceptionReview, type ReviewItem, type Refusal } from "./branches-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function ExceptionReviewPanel({ authFetch, branchId, branchName, onDecided }: { authFetch: AuthFetch; branchId: string; branchName: string; onDecided: () => void }) {
  const { t, locale } = useLocale();
  const [items, setItems] = useState<ReviewItem[] | "failed" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const refresh = useCallback(async () => setItems((await loadExceptionReview(authFetch, branchId)) ?? "failed"), [authFetch, branchId]);
  useEffect(() => void refresh(), [refresh]);

  async function decide(item: ReviewItem, decision: "KEEP" | "COPY_TO_NEW_BRANCH"): Promise<void> {
    setBusy(item.id);
    setRefusal(null);
    const result = await decideExceptionReview(authFetch, branchId, item.id, decision);
    setBusy(null);
    if (!result.ok) return setRefusal(result.refusal);
    await refresh();
    onDecided();
  }

  const say = (r: Refusal) =>
    Object.entries(r.params).reduce((text, [key, value]) => text.replace(`{${key}}`, String(value)), t(`refusal.${r.code}` as TranslationKey));

  if (items === null) return null;
  if (items === "failed") return <p role="alert" className="mt-2 text-sm text-danger" data-testid="exception-review-failed">{t("settings.branches.review.loadFailed")}</p>;
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-warning bg-warning-soft p-3" data-testid={`exception-review-${branchId}`}>
      <p className="text-sm font-medium text-ink">{t("settings.branches.review.title").replace("{branch}", branchName)}</p>
      <p className="text-xs text-ink-muted">{t("settings.branches.review.subtitle")}</p>
      {refusal !== null && <p role="alert" className="text-sm text-danger" data-testid="exception-review-refusal">{say(refusal)}</p>}
      {items.length === 0 ? (
        <p className="text-sm text-ink-subtle">{t("settings.branches.review.none")}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const e = item.exception;
            const everyBranch = e.scope === "EVERY_BRANCH";
            return (
              <li key={item.id} className="rounded border border-border bg-surface p-2 text-sm" data-testid={`review-item-${item.id}`}>
                <p className="text-ink">
                  <span className="numeric">{e.date}</span>{" · "}
                  {t(`schedules.exceptions.type.${e.type}` as TranslationKey)}{" · "}
                  {e.doctorName ?? t("schedules.exceptions.clinicWide")}
                  {e.startTime !== null && e.endTime !== null && <span className="numeric">{` · ${formatClock(e.startTime, locale)}–${formatClock(e.endTime, locale)}`}</span>}
                </p>
                <p className="text-xs text-ink-muted">
                  {everyBranch ? t("settings.branches.review.everyBranch") : t("settings.branches.review.inBranch").replace("{branch}", e.branchName ?? "")}
                  {e.reason !== null && ` · ${e.reason}`}
                </p>
                {item.decision !== null ? (
                  <p className="mt-1 text-xs text-success" data-testid={`review-decided-${item.id}`}>{t(`settings.branches.review.decided.${item.decision}` as TranslationKey)}</p>
                ) : (
                  <div className="mt-1 flex flex-wrap gap-2">
                    {!everyBranch && (
                      <Button size="sm" variant="secondary" loading={busy === item.id} data-testid={`review-copy-${item.id}`} onClick={() => void decide(item, "COPY_TO_NEW_BRANCH")}>
                        {t("settings.branches.review.copy").replace("{branch}", branchName)}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" loading={busy === item.id} data-testid={`review-keep-${item.id}`} onClick={() => void decide(item, "KEEP")}>
                      {t(everyBranch ? "settings.branches.review.acknowledge" : "settings.branches.review.keep")}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
