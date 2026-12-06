// INVENTORY-DESIGN §7, ruling §9 Q6: on a receptionist's drawer, for the owner or an admin, whether this receptionist enters purchase
// invoices. Saved at once; the server reads the grant on the receptionist's next request.
import { useEffect, useState } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../platform/refusal-text.ts";
import { loadPurchaseGrants, setPurchaseGrant } from "./inventory-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function PurchaseGrant({ authFetch, membershipId }: { authFetch: AuthFetch; membershipId: string }) {
  const { t } = useLocale();
  const [granted, setGranted] = useState<boolean | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    let live = true;
    loadPurchaseGrants(authFetch).then((rows) => { if (live) setGranted(rows.find((r) => r.membershipId === membershipId)?.granted ?? false); }, () => undefined);
    return () => { live = false; };
  }, [authFetch, membershipId]);
  if (granted === null) return null;

  async function change(next: boolean): Promise<void> {
    const outcome = await setPurchaseGrant(authFetch, membershipId, next);
    if (outcome.ok) setGranted(next);
    setSaid({ ok: outcome.ok, text: outcome.ok ? t("inventory.grant.saved") : refusalText(t, outcome.code, outcome.params) });
  }
  return (
    <label className="flex items-start gap-2 rounded-xl border border-border bg-surface p-3 text-sm" data-testid="purchase-grant">
      <input type="checkbox" className="mt-1" checked={granted} onChange={(e) => void change(e.target.checked)} data-testid="purchase-grant-toggle" />
      <span className="flex flex-col">
        <span className="font-semibold">{t("inventory.grant.label")}</span>
        <span className="text-xs text-ink-muted">{t("inventory.grant.hint")}</span>
        {said === null ? null : <span role="status" className={`text-xs ${said.ok ? "text-ink-muted" : "text-danger"}`} data-testid="purchase-grant-said">{said.text}</span>}
      </span>
    </label>
  );
}
