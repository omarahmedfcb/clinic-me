// Step 9 A: one clinic's limit — its branches, the clinic admin's choice, the 30-day clock, setting it, and its history.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { TextInput, Textarea } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadBranchLimit, setBranchLimit, type BranchLimitView } from "./branch-limits-api.ts";
import { refusalText } from "./refusal-text.ts";

const DAY_MS = 86_400_000;

export function ClinicBranchLimit({ tenantId, clinicName, now, onChanged }: { tenantId: string; clinicName: string; now: Date; onChanged: () => void }) {
  const { t, locale } = useLocale();
  const [view, setView] = useState<BranchLimitView | null>(null);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const day = new Intl.DateTimeFormat(intlLocale(locale), { year: "numeric", month: "short", day: "numeric" });

  const refresh = useCallback(async () => {
    try {
      const next = await loadBranchLimit(tenantId);
      setView(next);
      setLimit(String(next.maxBranches));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [tenantId]);

  useEffect(() => {
    setView(null);
    void refresh();
  }, [refresh]);

  if (failed) return <p role="alert" className="text-sm text-danger" data-testid="limit-failed">{t("console.limits.loadFailed")}</p>;
  if (view === null) return <Spinner />;

  const wanted = Number.parseInt(limit, 10);
  const lowersBelowActive = Number.isInteger(wanted) && wanted < view.activeBranches;
  const daysLeft = view.grace === null ? null : Math.max(0, Math.ceil((new Date(view.grace.endsAt).getTime() - now.getTime()) / DAY_MS));

  async function save(): Promise<void> {
    setBusy(true);
    setRefusal(null);
    const result = await setBranchLimit(tenantId, { maxBranches: wanted, reason });
    setBusy(false);
    if (!result.ok) {
      setRefusal(refusalText(t, result.code, result.params));
      return;
    }
    setReason("");
    await refresh();
    onChanged();
  }

  return (
    <Card title={clinicName} subtitle={t("console.limits.summary").replace("{active}", String(view.activeBranches)).replace("{limit}", String(view.maxBranches))}>
      <div className="space-y-4" data-testid="clinic-limit">
        {view.grace !== null && (
          <div className="rounded-lg border border-warning bg-warning-soft p-3 text-sm" data-testid="limit-grace">
            <p className="font-medium text-ink">
              {t(view.grace.status === "DEFERRED" ? "console.limits.graceDeferred" : "console.limits.graceOpen")}
            </p>
            <p className="text-ink-muted">
              {t("console.limits.graceEnds")} <span className="numeric">{day.format(new Date(view.grace.endsAt))}</span>
              {" · "}
              {t("console.limits.daysLeft")} <span className="numeric" data-testid="grace-days-left">{daysLeft}</span>
            </p>
            {view.grace.deferredReason !== null && <p className="text-ink-muted">{view.grace.deferredReason}</p>}
            <p className="mt-1 text-ink-muted" data-testid="grace-choice">
              {view.branches.some((b) => b.chosen)
                ? `${t("console.limits.chosen")}: ${view.branches.filter((b) => b.chosen).map((b) => b.name).join("، ")}`
                : t("console.limits.notChosen")}
            </p>
          </div>
        )}

        <ul className="space-y-1 text-sm" data-testid="limit-branches">
          {view.branches.map((branch) => (
            <li key={branch.id} className="flex flex-wrap gap-2">
              <span className="text-ink">{branch.name}</span>
              {branch.isDefault && <span className="text-xs text-ink-subtle">{t("console.limits.default")}</span>}
              {branch.status === "SUSPENDED" && <span className="text-xs text-danger">{t("console.limits.suspended")}</span>}
              {branch.chosen && <span className="text-xs text-warning">{t("console.limits.chosenMark")}</span>}
            </li>
          ))}
        </ul>

        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput label={t("console.limits.newLimit")} numeric inputMode="numeric" value={limit} data-testid="limit-input" onChange={(e) => setLimit(e.target.value)} />
          <Textarea label={t("console.limits.reason")} rows={2} value={reason} data-testid="limit-reason" onChange={(e) => setReason(e.target.value)} />
        </div>
        {lowersBelowActive && (
          <p className="text-sm text-warning" data-testid="limit-lowering-warning">
            {t("console.limits.loweringWarning").replace("{active}", String(view.activeBranches))}
          </p>
        )}
        {refusal !== null && <p role="alert" className="text-sm text-danger" data-testid="limit-refusal">{refusal}</p>}
        <Button size="sm" loading={busy} disabled={!Number.isInteger(wanted) || wanted < 1 || reason.trim() === ""} data-testid="limit-save" onClick={() => void save()}>
          {t("console.limits.save")}
        </Button>

        <div>
          <h4 className="mb-1 text-sm font-semibold text-ink">{t("console.limits.history")}</h4>
          {view.history.length === 0 ? (
            <p className="text-sm text-ink-subtle">{t("console.limits.noHistory")}</p>
          ) : (
            <ul className="space-y-1 text-sm" data-testid="limit-history">
              {view.history.map((change) => (
                <li key={change.id}>
                  <span className="numeric">{day.format(new Date(change.changedAt))}</span>{" · "}
                  <span className="numeric">{change.previousLimit} → {change.newLimit}</span>{" · "}
                  {change.changedByName}{" · "}
                  <span className="text-ink-muted">{change.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
