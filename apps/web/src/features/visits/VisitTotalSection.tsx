// The visit total before «إنهاء الزيارة», and the adjustment a doctor may make to it — R1.
// The control renders only when the clinic has allowed this doctor to move a price.

import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadVisitPricing, saveVisitAdjustment, NO_PRICING, type VisitPricing } from "./pricing-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function VisitTotalSection({
  authFetch,
  appointmentId,
  visitId,
  currency,
}: {
  authFetch: AuthFetch;
  appointmentId: string;
  visitId: string;
  currency: string;
}) {
  const { t, locale } = useLocale();
  const [pricing, setPricing] = useState<VisitPricing>(NO_PRICING);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadVisitPricing(authFetch, appointmentId, visitId).then((value) => {
      if (cancelled) return;
      setPricing(value);
      setAmount(value.adjustmentMinor === null ? "" : String(value.adjustmentMinor));
      setReason(value.adjustmentReason ?? "");
    });
    return () => {
      cancelled = true;
    };
  }, [authFetch, appointmentId, visitId]);

  const money = (minor: number): string => formatMinor(minor, currency, locale);

  async function persist(adjustmentMinor: number | null): Promise<void> {
    setBusy(true);
    setFailed(false);
    const saved = await saveVisitAdjustment(authFetch, appointmentId, visitId, {
      adjustmentMinor,
      reason: reason.trim() === "" ? null : reason.trim(),
    });
    setBusy(false);
    if (saved === null) {
      setFailed(true);
      return;
    }
    setPricing(saved);
    setAmount(saved.adjustmentMinor === null ? "" : String(saved.adjustmentMinor));
  }

  const parsed = Number(amount);
  // `Number("")` is 0 and zero is not an adjustment — the database refuses one, so the button does.
  const valid = amount.trim() !== "" && Number.isInteger(parsed) && parsed !== 0;

  return (
    <section className="grid gap-3 rounded-lg border border-border p-3" data-testid="visit-total">
      <h2 className="text-sm font-semibold text-ink">{t("visitTotal.title")}</h2>

      <dl className="grid gap-1 text-sm">
        <Row label={t("visitTotal.subtotal")} value={money(pricing.subtotalMinor)} />
        {pricing.adjustmentMinor !== null && (
          <Row
            label={t("visitTotal.adjustment")}
            value={`${pricing.adjustmentMinor > 0 ? "+" : "−"}${money(Math.abs(pricing.adjustmentMinor))}`}
            testId="visit-adjustment"
          />
        )}
        <Row label={t("visitTotal.total")} value={money(pricing.totalMinor)} strong testId="visit-total-amount" />
      </dl>

      {pricing.mayAdjust && (
        <div className="grid gap-2 border-t border-border pt-3">
          <p className="text-xs text-ink-muted">{t("visitTotal.hint")}</p>
          <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
            <TextInput
              label={t("visitTotal.amount")}
              numeric
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
            <TextInput
              label={t("visitTotal.reason")}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <Button
              size="sm"
              variant="secondary"
              loading={busy}
              disabled={!valid}
              data-testid="save-adjustment"
              onClick={() => void persist(parsed)}
            >
              {t("visitTotal.save")}
            </Button>
          </div>
          {pricing.adjustmentMinor !== null && (
            <div>
              <Button
                size="sm"
                variant="ghost"
                data-testid="clear-adjustment"
                onClick={() => void persist(null)}
              >
                {t("visitTotal.clear")}
              </Button>
            </div>
          )}
        </div>
      )}

      {failed && (
        <p role="alert" className="text-xs text-danger" data-testid="visit-total-failed">
          {t("visitTotal.failed")}
        </p>
      )}
    </section>
  );
}

function Row({
  label,
  value,
  strong,
  testId,
}: {
  label: string;
  value: string;
  strong?: boolean;
  testId?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={strong === true ? "font-semibold text-ink" : "text-ink-muted"}>{label}</dt>
      <dd className={`numeric ${strong === true ? "font-semibold text-ink" : "text-ink"}`} data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}
