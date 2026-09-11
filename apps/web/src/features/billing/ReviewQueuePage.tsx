// The admin review queue — Phase 5 PR 8, ruling 2's other half.
// A line leaves only when a decision is recorded; the screen never edits one out of the list.

import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { loadReviewQueue, reviewLine, type ReviewQueueEntry } from "./billing-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function ReviewQueuePage({
  authFetch,
  currency,
  onOpenCharge,
}: {
  authFetch: AuthFetch;
  currency: string;
  /** The desk, for the charge this line belongs to — the queue is where a correction starts. */
  onOpenCharge: (chargeId: string) => void;
}) {
  const { t, locale } = useLocale();
  const [entries, setEntries] = useState<ReviewQueueEntry[] | null>(null);
  const [editing, setEditing] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const money = (minor: number): string => formatMinor(minor, currency, locale);

  const refresh = useCallback(async () => {
    setEntries(await loadReviewQueue(authFetch));
  }, [authFetch]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function decide(entry: ReviewQueueEntry, corrected: number | null): Promise<void> {
    setBusy(true);
    setFailure(null);
    const result = await reviewLine(authFetch, entry.lineId, corrected);
    setBusy(false);
    if (!result.ok) {
      setFailure(result.code);
      return;
    }
    await refresh();
  }

  // Null is "not asked yet"; [] is "asked, and the queue is empty". Collapsing them shows "nothing
  // to review" on every visit to the screen for as long as the request takes.
  if (entries === null) {
    return <p className="p-6 text-sm text-ink-muted">{t("review.loading")}</p>;
  }

  return (
    <main className="mx-auto max-w-4xl">
      <h1 className="mb-1 text-lg font-semibold text-ink">{t("review.title")}</h1>
      <p className="mb-4 text-sm text-ink-muted">{t("review.subtitle")}</p>

      {failure !== null && (
        <p role="alert" className="mb-3 text-xs text-danger" data-testid="review-failure">
          {t(`refusal.${failure}` as TranslationKey)}
        </p>
      )}

      {entries.length === 0 ? (
        <div
          data-testid="review-queue-empty"
          className="rounded-xl border border-border bg-surface p-8 text-center"
        >
          <p className="text-sm text-ink">{t("review.empty")}</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="review-queue">
          {entries.map((entry) => (
            <li
              key={entry.lineId}
              data-testid={`review-line-${entry.lineId}`}
              className="rounded-lg border border-border bg-surface p-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-ink">{entry.nameSnapshot}</span>
                <span className="numeric text-sm text-ink">{money(entry.unitPriceMinor)}</span>
              </div>
              <p className="mt-1 text-xs text-ink-subtle">
                {entry.patientName}
                {entry.doctorName !== null && <span className="ms-2">{entry.doctorName}</span>}
                <span className="numeric ms-2">
                  {new Date(entry.recordedAt).toLocaleDateString()}
                </span>
              </p>

              <div className="mt-3 flex flex-wrap items-end gap-2">
                <div className="w-40">
                  <TextInput
                    label={t("review.correctedPrice")}
                    type="number"
                    numeric
                    min={0}
                    value={editing[entry.lineId] ?? ""}
                    onChange={(event) =>
                      setEditing((previous) => ({ ...previous, [entry.lineId]: event.target.value }))
                    }
                  />
                </div>
                <Button
                  size="sm"
                  loading={busy}
                  data-testid={`approve-${entry.lineId}`}
                  onClick={() => void decide(entry, null)}
                >
                  {t("review.approve")}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy}
                  // A correction needs a figure; without one the only honest action is approve.
                  disabled={(editing[entry.lineId] ?? "").trim() === ""}
                  data-testid={`correct-${entry.lineId}`}
                  onClick={() => void decide(entry, Number(editing[entry.lineId]))}
                >
                  {t("review.correct")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  data-testid={`open-charge-${entry.lineId}`}
                  onClick={() => onOpenCharge(entry.chargeId)}
                >
                  {t("review.openCharge")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
