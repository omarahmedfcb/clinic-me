// The operator's limit as the clinic admin sees it (§9 A, steps 6.2–6.3): how many active branches against the limit, the
// request to raise it, and, when the operator lowered it, the 30-day grace in which the admin chooses which branches to suspend.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { BranchRequest, LimitStatus } from "./branches-api.ts";

export function BranchLimitPanel({
  limit,
  pending,
  busy,
  onRequest,
  onChoose,
}: {
  limit: LimitStatus;
  pending: BranchRequest | undefined;
  busy: boolean;
  onRequest: () => void;
  onChoose: (branchIds: string[]) => void;
}) {
  const { t } = useLocale();
  const [chosen, setChosen] = useState<string[]>(limit.grace?.chosen ?? []);
  const atLimit = limit.activeBranches >= limit.maxBranches;
  const fill = (key: Parameters<typeof t>[0], values: Record<string, string | number>) =>
    Object.entries(values).reduce((text, [k, v]) => text.replace(`{${k}}`, String(v)), t(key));

  return (
    <div className="flex flex-col gap-3" data-testid="branch-limit">
      <p className="text-sm text-ink">{fill("settings.branches.count", { active: limit.activeBranches, max: limit.maxBranches })}</p>

      {limit.grace !== null && (
        <div role="alert" className="rounded-lg border border-warning bg-warning-soft p-3 text-sm" data-testid="branch-grace">
          <p className="font-medium text-warning">
            {fill("settings.branches.grace", { max: limit.maxBranches, excess: limit.excess, until: limit.grace.endsAt.slice(0, 10) })}
          </p>
          <ul className="mt-2 grid gap-1">
            {limit.branches.map((branch) => (
              <li key={branch.id}>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={chosen.includes(branch.id)}
                    onChange={(event) => setChosen(event.target.checked ? [...chosen, branch.id] : chosen.filter((id) => id !== branch.id))}
                  />
                  <span>{branch.name}</span>
                  {branch.futureBookings > 0 && (
                    <span className="text-xs text-ink-muted">{fill("settings.branches.futureBookings", { count: branch.futureBookings })}</span>
                  )}
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-2">
            <Button size="sm" loading={busy} disabled={chosen.length !== limit.excess} onClick={() => onChoose(chosen)} data-testid="branch-grace-choose">
              {t("settings.branches.graceChoose")}
            </Button>
          </div>
        </div>
      )}

      {atLimit && limit.grace === null && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink-muted">{t("settings.branches.atLimit")}</span>
          {pending === undefined ? (
            <Button size="sm" variant="secondary" loading={busy} onClick={onRequest} data-testid="branch-request-limit">
              {t("settings.branches.requestLimit")}
            </Button>
          ) : (
            <span className="text-ink" data-testid="branch-request-pending">{fill("settings.branches.requestPending", { limit: pending.requestedLimit })}</span>
          )}
        </div>
      )}
    </div>
  );
}
