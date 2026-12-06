// Step 8 (BRANCHES-DESIGN §9 A): the clinic admin's branches. Create within the operator's limit, edit, suspend; never
// delete. The second branch is what makes the clinic multi-branch (Q9): the admin is told what changes, and the session reloads.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Building2 } from "lucide-react";
import { Card } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { BranchForm, EMPTY_DRAFT } from "./BranchForm.tsx";
import { BranchLimitPanel } from "./BranchLimitPanel.tsx";
import { ExceptionReviewPanel } from "./ExceptionReviewPanel.tsx";
import {
  chooseToSuspend, createBranch, loadBranches, loadLimit, loadRequests, requestHigherLimit, suspendBranch, updateBranch,
  type AdminBranch, type BranchRequest, type LimitStatus, type Refusal,
} from "./branches-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

const draftOf = (b: AdminBranch) => ({
  name: b.name, address: b.address, phone: b.phone, secondaryPhone: b.secondaryPhone ?? "", printedWorkingHours: b.printedWorkingHours ?? "", prefix: b.receiptPrefix ?? "",
});

export function BranchesCard({ authFetch, onBecameMultiBranch }: { authFetch: AuthFetch; onBecameMultiBranch?: () => void }) {
  const { t } = useLocale();
  const [branches, setBranches] = useState<AdminBranch[] | null>(null);
  const [limit, setLimit] = useState<LimitStatus | null>(null);
  const [requests, setRequests] = useState<BranchRequest[]>([]);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [suspending, setSuspending] = useState<{ id: string; reason: string } | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [nowMulti, setNowMulti] = useState(false);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const [list, status, asked] = await Promise.all([loadBranches(authFetch), loadLimit(authFetch), loadRequests(authFetch)]);
    setBranches(list);
    setLimit(status);
    setRequests(asked);
  }, [authFetch]);
  useEffect(() => void refresh(), [refresh]);

  async function act(run: () => Promise<{ ok: true } | { ok: false; refusal: Refusal }>, after?: () => void): Promise<void> {
    setBusy(true);
    setRefusal(null);
    const result = await run();
    setBusy(false);
    if (!result.ok) return setRefusal(result.refusal);
    after?.();
    await refresh();
  }

  const say = (r: Refusal) =>
    Object.entries(r.params).reduce(
      (text, [key, value]) => text.replace(`{${key}}`, key === "at" ? String(value).slice(0, 10) : String(value)),
      t(`refusal.${r.code}` as TranslationKey),
    );
  const pending = requests.find((r) => r.status === "PENDING");
  const active = (branches ?? []).filter((b) => b.status === "ACTIVE").length;

  return (
    <Card title={t("settings.branches.title")} icon={Building2}>
      <div className="flex flex-col gap-4" data-testid="branches-card">
        {limit !== null && (
          <BranchLimitPanel
            limit={limit}
            pending={pending}
            busy={busy}
            onRequest={() => void act(() => requestHigherLimit(authFetch, limit.maxBranches + 1))}
            onChoose={(ids) => void act(() => chooseToSuspend(authFetch, ids))}
          />
        )}

        {nowMulti && (
          <p role="status" className="rounded-lg border border-primary bg-primary-soft p-3 text-sm text-ink" data-testid="branches-now-multi">
            {t("settings.branches.nowMulti")}
          </p>
        )}
        {refusal !== null && <p role="alert" className="text-sm text-danger" data-testid="branches-refusal">{say(refusal)}</p>}

        <ul className="flex flex-col gap-2">
          {(branches ?? []).map((b) => (
            <li key={b.id} className="rounded-xl border border-border bg-surface px-3 py-2.5 text-sm" data-testid={`branch-${b.id}`}>
              {editing === b.id ? (
                <BranchForm initial={draftOf(b)} prefixFixed={b.prefixesFixed || b.isDefault} busy={busy} submitLabel={t("common.save")}
                  onSubmit={(draft) => void act(() => updateBranch(authFetch, b.id, draft, b.prefixesFixed || b.isDefault), () => setEditing(null))}
                  onCancel={() => setEditing(null)} />
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-ink">
                      {b.name} {b.receiptPrefix !== null && <span className="numeric text-ink-muted">({b.receiptPrefix})</span>}
                      {b.status === "SUSPENDED" && <span className="ms-2 rounded-full bg-surface-sunken px-2 py-0.5 text-xs text-ink-muted">{t("branch.suspended")}</span>}
                    </p>
                    <p className="text-ink-muted">{b.address} · <span className="numeric">{b.phone}</span>{b.printedWorkingHours !== null && ` · ${b.printedWorkingHours}`}</p>
                  </div>
                  {b.status === "ACTIVE" && (
                    <div className="flex gap-2">
                      {b.pendingReviews > 0 && (
                        <Button size="sm" variant="secondary" onClick={() => setReviewing(reviewing === b.id ? null : b.id)} data-testid={`branch-review-${b.id}`}>
                          {t("settings.branches.review.open")} (<span className="numeric">{b.pendingReviews}</span>)
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setEditing(b.id)}>{t("settings.branches.edit")}</Button>
                      {active > 1 && <Button size="sm" variant="ghost" onClick={() => setSuspending({ id: b.id, reason: "" })} data-testid={`branch-suspend-${b.id}`}>{t("settings.branches.suspend")}</Button>}
                    </div>
                  )}
                </div>
              )}
              {reviewing === b.id && <ExceptionReviewPanel authFetch={authFetch} branchId={b.id} branchName={b.name} onDecided={() => void refresh()} />}
              {suspending?.id === b.id && (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <TextInput label={t("settings.branches.suspendReason")} value={suspending.reason} onChange={(e) => setSuspending({ id: b.id, reason: e.target.value })} data-testid="branch-suspend-reason" />
                  <Button size="sm" variant="secondary" loading={busy} disabled={suspending.reason.trim() === ""} data-testid="branch-suspend-confirm"
                    onClick={() => void act(() => suspendBranch(authFetch, b.id, suspending.reason), () => setSuspending(null))}>
                    {t("settings.branches.suspendConfirm")}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>

        {limit !== null && limit.activeBranches < limit.maxBranches && (editing === "new" ? (
          <BranchForm initial={EMPTY_DRAFT} prefixFixed={false} busy={busy} submitLabel={t("settings.branches.create")} onCancel={() => setEditing(null)}
            onSubmit={(draft) => void act(async () => {
              const result = await createBranch(authFetch, draft);
              if (result.ok && result.value.reviewCount > 0) setReviewing(result.value.id);
              if (result.ok && limit.activeBranches === 1 && result.value.activeBranches === 2) {
                setNowMulti(true);
                onBecameMultiBranch?.();
              }
              return result;
            }, () => setEditing(null))} />
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setEditing("new")} data-testid="branch-add">{t("settings.branches.add")}</Button>
        ))}
      </div>
    </Card>
  );
}
