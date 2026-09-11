// The desk — Phase 5 PR 9. The charge, its lines, the discount, the payer split, part-payments,
// the printed receipt and the balance. Reached from the payments screen and the appointment panel.

import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import {
  applyDiscount,
  loadCharge,
  loadSplit,
  PAYMENT_METHODS,
  recordPayment,
  setPayerShare,
  type DeskCharge,
  type PayerSplit,
  type PaymentMethod,
  type Receipt,
} from "./billing-api.ts";
import { ReceiptSheet } from "./ReceiptSheet.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function DeskPage({
  authFetch,
  chargeId,
  currency,
}: {
  authFetch: AuthFetch;
  chargeId: string;
  currency: string;
}) {
  const { t, locale } = useLocale();
  const [charge, setCharge] = useState<DeskCharge | null>(null);
  const [split, setSplit] = useState<PayerSplit | null>(null);
  const [discount, setDiscount] = useState("");
  const [reason, setReason] = useState("");
  const [payerShare, setPayerShareInput] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [printing, setPrinting] = useState<Receipt | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ code: string; params: Record<string, unknown> } | null>(null);

  const money = (minor: number): string => formatMinor(minor, currency, locale);

  const refresh = useCallback(async () => {
    const [next, nextSplit] = await Promise.all([
      loadCharge(authFetch, chargeId),
      loadSplit(authFetch, chargeId),
    ]);
    setCharge(next);
    setSplit(nextSplit);
  }, [authFetch, chargeId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** A refusal carries `{ code, params }`; the params are what make the sentence specific. */
  function say(code: string, params: Record<string, unknown>): string {
    const sentence = t(`refusal.${code}` as TranslationKey);
    return Object.entries(params).reduce(
      (text, [key, value]) =>
        text.replace(
          `{${key}}`,
          typeof value === "number" && key !== "actual" ? money(value) : String(value),
        ),
      sentence,
    );
  }

  async function onDiscount(): Promise<void> {
    setBusy(true);
    setFailure(null);
    const result = await applyDiscount(authFetch, chargeId, Number(discount), reason);
    setBusy(false);
    if (!result.ok) {
      setFailure({ code: result.code, params: result.params });
      return;
    }
    setCharge(result.charge);
  }

  async function onSplit(): Promise<void> {
    setBusy(true);
    setFailure(null);
    const result = await setPayerShare(authFetch, chargeId, Number(payerShare));
    setBusy(false);
    if (!result.ok) {
      setFailure({ code: result.code, params: result.params });
      return;
    }
    setSplit(result.split);
    await refresh();
  }

  async function onPay(): Promise<void> {
    if (charge === null) return;
    setBusy(true);
    setFailure(null);
    const result = await recordPayment(authFetch, {
      chargeId,
      patientId: charge.patientId,
      appointmentId: null,
      amountMinor: Number(amount),
      method,
    });
    setBusy(false);
    if (!result.ok) {
      setFailure({ code: result.code, params: result.params });
      return;
    }
    setAmount("");
    await refresh();
    // Printed straight away: the patient is standing there, and a receipt they have to ask for is
    // a receipt half of them leave without.
    setPrinting(result.receipt);
  }

  if (charge === null) {
    return <p className="p-6 text-sm text-ink-muted">{t("desk.loading")}</p>;
  }

  return (
    <main className="mx-auto max-w-3xl">
      <h1 className="mb-1 text-lg font-semibold text-ink">{t("desk.title")}</h1>
      <p className="mb-4 text-sm text-ink-muted">{charge.patientName}</p>

      {failure !== null && (
        <p role="alert" className="mb-3 text-xs text-danger" data-testid="desk-failure">
          {say(failure.code, failure.params)}
        </p>
      )}

      <Card title={t("desk.lines")}>
        <ul className="flex flex-col gap-1" data-testid="charge-lines">
          {charge.lines.map((line) => (
            <li key={line.id} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-ink">
                {line.nameSnapshot}
                {line.quantity > 1 && <span className="numeric ms-2 text-ink-subtle">×{line.quantity}</span>}
                {line.adjustedBy !== null && (
                  <span className="ms-2 text-xs text-ink-subtle">
                    {`${t("desk.adjustedBy")} ${line.adjustedBy}`}
                    {line.adjustmentReason !== null && ` — ${line.adjustmentReason}`}
                  </span>
                )}
              </span>
              <span className="numeric text-ink">{money(line.unitPriceMinor * line.quantity)}</span>
            </li>
          ))}
        </ul>

        <dl className="mt-4 grid gap-1 border-t border-border pt-3 text-sm">
          <Row label={t("desk.subtotal")} value={money(charge.subtotalMinor)} />
          {charge.discountMinor > 0 && (
            <Row label={t("desk.discount")} value={`−${money(charge.discountMinor)}`} />
          )}
          {charge.payerShareMinor > 0 && (
            <Row label={t("desk.payerShare")} value={`−${money(charge.payerShareMinor)}`} />
          )}
          <Row label={t("desk.patientShare")} value={money(charge.patientShareMinor)} />
          <Row label={t("desk.paid")} value={money(charge.paidMinor)} />
          <Row label={t("desk.balance")} value={money(charge.balanceMinor)} strong testId="balance" />
        </dl>
      </Card>

      <div className="mt-4">
        <Card title={t("desk.discountTitle")}>
          {charge.discountCeilingMinor !== null && (
            <p className="mb-2 text-xs text-ink-subtle" data-testid="ceiling-hint">
              {t("desk.ceilingHint").replace("{amount}", money(charge.discountCeilingMinor))}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label={t("desk.discountAmount")}
              type="number"
              numeric
              min={0}
              value={discount}
              onChange={(event) => setDiscount(event.target.value)}
            />
            <TextInput
              label={t("desk.discountReason")}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          <div className="mt-3">
            <Button
              size="sm"
              loading={busy}
              // A discount with no reason is refused by the database; saying so before the round
              // trip is kinder than a refusal that arrives after the patient has been told a total.
              disabled={discount.trim() === "" || reason.trim() === ""}
              data-testid="apply-discount"
              onClick={() => void onDiscount()}
            >
              {t("desk.applyDiscount")}
            </Button>
          </div>
        </Card>
      </div>

      <div className="mt-4">
        <Card title={t("desk.splitTitle")} subtitle={split?.payerName ?? t("desk.noPayer")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label={t("desk.payerShareAmount")}
              type="number"
              numeric
              min={0}
              value={payerShare}
              onChange={(event) => setPayerShareInput(event.target.value)}
            />
          </div>
          <div className="mt-3">
            <Button
              size="sm"
              loading={busy}
              disabled={payerShare.trim() === ""}
              data-testid="set-split"
              onClick={() => void onSplit()}
            >
              {t("desk.setSplit")}
            </Button>
          </div>
        </Card>
      </div>

      <div className="mt-4">
        <Card title={t("desk.paymentTitle")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label={t("desk.amount")}
              type="number"
              numeric
              min={1}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
            <Select
              label={t("desk.method")}
              value={method}
              options={PAYMENT_METHODS.map((value) => ({
                value,
                label: t(`payment.method.${value}` as TranslationKey),
              }))}
              onChange={(event) => setMethod(event.target.value as PaymentMethod)}
            />
          </div>
          <div className="mt-3">
            <Button
              size="sm"
              loading={busy}
              disabled={amount.trim() === ""}
              data-testid="record-payment"
              onClick={() => void onPay()}
            >
              {t("desk.recordPayment")}
            </Button>
          </div>

          {charge.receipts.length > 0 && (
            <ul className="mt-4 flex flex-col gap-1 border-t border-border pt-3" data-testid="receipts">
              {charge.receipts.map((receipt) => (
                <li key={receipt.paymentId} className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-ink">
                    <span className="numeric">#{receipt.receiptNumber}</span>
                    <span className="ms-2 text-ink-subtle">
                      {t(`payment.method.${receipt.method}` as TranslationKey)}
                    </span>
                    <span className="numeric ms-2 text-ink-subtle">{receipt.receiptDate}</span>
                  </span>
                  <span className="flex items-baseline gap-3">
                    <span className="numeric text-ink">{money(receipt.amountMinor)}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid={`print-${receipt.paymentId}`}
                      onClick={() => setPrinting(receipt)}
                    >
                      {t("print.button")}
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {printing !== null && (
        <ReceiptSheet authFetch={authFetch} charge={charge} receipt={printing} currency={currency} />
      )}
    </main>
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
      <dd
        className={`numeric ${strong === true ? "font-semibold text-ink" : "text-ink"}`}
        data-testid={testId}
      >
        {value}
      </dd>
    </div>
  );
}
