// ATTENDANCE-DESIGN §7: on an admin's drawer, shown to the owner only, whether this admin pays salaries. Saved at once; the server
// reads the revocation on the admin's next request, and only an owner may set it.
import { useEffect, useState } from "react";
import { useToast } from "../../design-system/Toast.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../platform/refusal-text.ts";
import { loadRevocations, setRevocation } from "./attendance-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function SalaryRevocation({ authFetch, membershipId }: { authFetch: AuthFetch; membershipId: string }) {
  const { t } = useLocale();
  const toast = useToast();
  const [revoked, setRevoked] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    loadRevocations(authFetch).then((rows) => { if (live) setRevoked(rows.find((r) => r.membershipId === membershipId)?.revoked ?? false); }, () => undefined);
    return () => { live = false; };
  }, [authFetch, membershipId]);
  if (revoked === null) return null;

  async function change(pays: boolean): Promise<void> {
    const outcome = await setRevocation(authFetch, membershipId, !pays);
    if (outcome.ok) setRevoked(!pays);
    toast.push(outcome.ok ? "success" : "error", outcome.ok ? t("salary.grantSaved") : refusalText(t, outcome.code, outcome.params));
  }
  return (
    <label className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm" data-testid="salary-grant">
      <input type="checkbox" className="mt-1" checked={!revoked} onChange={(e) => void change(e.target.checked)} data-testid="salary-grant-toggle" />
      <span className="flex flex-col">
        <span className="font-semibold">{t("salary.grantLabel")}</span>
        <span className="text-xs text-ink-muted">{t("salary.grantHint")}</span>
      </span>
    </label>
  );
}
