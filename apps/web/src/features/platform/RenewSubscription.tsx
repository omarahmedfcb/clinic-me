// From #204 (Omar): the operator records a renewal paid outside the platform. The server merges a range that touches or overlaps the
// current one, refuses a gap after a running one and any day before today, and the sentence it sends is shown as written.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { renewSubscription } from "./platform-api.ts";
import { refusalText } from "./refusal-text.ts";

export function RenewSubscription({ tenantId, startsOn, endsOn, onRenewed }: { tenantId: string; startsOn: string | null; endsOn: string | null; onRenewed: () => void }) {
  const { t } = useLocale();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  async function renew(): Promise<void> {
    setBusy(true);
    setRefusal(null);
    const result = await renewSubscription(tenantId, { subscriptionStartsOn: from, renewalOn: to });
    setBusy(false);
    if (!result.ok) return setRefusal(refusalText(t, result.code, result.params));
    setFrom("");
    setTo("");
    onRenewed();
  }

  return (
    <section className="mt-4 rounded-lg border border-border p-3" data-testid="renew-subscription">
      <p className="text-sm font-medium text-ink">{t("platform.renew.title")}</p>
      <p className="mb-2 text-xs text-ink-muted" data-testid="renew-current">
        {endsOn === null ? t("platform.renew.noCurrent") : t("platform.renew.current").replace("{from}", startsOn ?? "—").replace("{to}", endsOn)}
      </p>
      {refusal !== null && <p role="alert" className="mb-2 text-sm text-danger" data-testid="renew-refusal">{refusal}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <TextInput label={t("platform.renew.from")} type="date" value={from} data-testid="renew-from" onChange={(e) => setFrom(e.target.value)} />
        <TextInput label={t("platform.renew.to")} type="date" value={to} data-testid="renew-to" onChange={(e) => setTo(e.target.value)} />
        <Button size="sm" loading={busy} disabled={from === "" || to === ""} data-testid="renew-save" onClick={() => void renew()}>
          {t("platform.renew.save")}
        </Button>
      </div>
    </section>
  );
}
