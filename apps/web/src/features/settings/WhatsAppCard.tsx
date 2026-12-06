// Step 8 B: the clinic connects and disconnects its own WhatsApp number here, once the operator has enabled it.
// Meta's token is exchanged and stored by the server; this card only ever learns that one is set.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { MessageCircle } from "lucide-react";
import { Card } from "../../design-system/display.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { cx } from "../../lib/cx.ts";
import { fetchSignupConfig } from "../signup/signup-api.ts";
import { launchEmbeddedSignup, loadFacebookSdk } from "../signup/meta-signup.ts";
import { connectWhatsApp, disconnectWhatsApp, loadWhatsAppSettings, type WhatsAppSettings } from "./external-accounts-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type NumberType = "new" | "existing";

const SIGNUP_REASONS = ["NUMBER_ALREADY_CONNECTED", "META_CODE_REJECTED", "META_NUMBER_MISMATCH", "META_SETUP_FAILED"];
const CARD_REASONS = ["WHATSAPP_NOT_ENABLED", "ALREADY_CONNECTED"];

function errorKey(reason: string): TranslationKey {
  if (SIGNUP_REASONS.includes(reason)) return `signup.error.${reason}` as TranslationKey;
  if (CARD_REASONS.includes(reason)) return `settings.whatsapp.error.${reason}` as TranslationKey;
  return "signup.error.UNKNOWN";
}

export function WhatsAppCard({ authFetch, onLoaded, onConnected, onDisconnected }: {
  authFetch: AuthFetch;
  onLoaded: (connected: boolean) => void;
  onConnected: (signingSecret: string | null) => void;
  onDisconnected: () => void;
}) {
  const { t } = useLocale();
  const [settings, setSettings] = useState<WhatsAppSettings | null>(null);
  const [numberType, setNumberType] = useState<NumberType | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);

  const refresh = useCallback(async () => {
    const value = await loadWhatsAppSettings(authFetch);
    setSettings(value);
    onLoaded(value?.connection != null);
  }, [authFetch, onLoaded]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function connect(): Promise<void> {
    if (numberType === null) return;
    setBusy(true);
    setError(null);
    try {
      const config = await fetchSignupConfig();
      if (config === null) return setError("signup.error.notConfigured");
      const fb = await loadFacebookSdk(config.appId, config.graphVersion);
      const outcome = await launchEmbeddedSignup(fb, config.configId, { existingNumber: numberType === "existing" });
      if (outcome.kind === "cancelled") return setError("signup.error.cancelled");
      if (outcome.kind === "error") return setError("signup.error.UNKNOWN");
      const result = await connectWhatsApp(authFetch, outcome.result);
      if (!result.ok) return setError(errorKey(result.reason));
      onConnected(result.webhookSecret);
      await refresh();
    } catch {
      setError("signup.error.UNKNOWN");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(): Promise<void> {
    if (!window.confirm(t("settings.whatsapp.disconnectConfirm"))) return;
    setBusy(true);
    setError(null);
    const result = await disconnectWhatsApp(authFetch);
    setBusy(false);
    if (!result.ok) return setError(`refusal.${result.code}` as TranslationKey);
    onDisconnected();
    await refresh();
  }

  if (settings === null) return null;
  const { enabled, connection } = settings;

  return (
    <Card title={t("settings.whatsapp.title")} subtitle={t("settings.whatsapp.subtitle")} icon={MessageCircle}>
      <div className="grid gap-3" data-testid="whatsapp-card">
        {error !== null && (
          <p role="alert" className="text-xs text-danger" data-testid="whatsapp-error">
            {t(error)}
          </p>
        )}

        {connection !== null ? (
          <>
            <dl className="grid gap-1 text-xs" data-testid="whatsapp-connected">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-subtle">{t("settings.whatsapp.number")}</dt>
                <dd className="numeric text-ink" dir="ltr">{connection.displayPhoneNumber ?? "—"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-subtle">{t("settings.whatsapp.status")}</dt>
                <dd className={connection.status === "ACTIVE" ? "text-success" : "text-danger"}>
                  {t(`settings.whatsapp.status.${connection.status}` as TranslationKey)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-subtle">{t("settings.whatsapp.accessToken")}</dt>
                <dd className="text-ink" data-testid="whatsapp-token-set">{t("settings.secretSet")}</dd>
              </div>
            </dl>
            <div>
              <Button size="sm" variant="secondary" loading={busy} data-testid="whatsapp-disconnect" onClick={() => void disconnect()}>
                {t("settings.whatsapp.disconnect")}
              </Button>
            </div>
          </>
        ) : !enabled ? (
          <p className="text-sm text-ink-subtle" data-testid="whatsapp-not-enabled">{t("settings.whatsapp.notEnabled")}</p>
        ) : (
          <fieldset className="flex flex-col gap-2" disabled={busy} data-testid="whatsapp-connect-form">
            <legend className="mb-2 text-sm font-semibold text-ink">{t("signup.numberType.title")}</legend>
            {(["new", "existing"] as const).map((value) => (
              <label
                key={value}
                className={cx(
                  "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5",
                  numberType === value ? "border-primary bg-primary-soft/40" : "border-border",
                )}
              >
                <input
                  type="radio"
                  name="number-type"
                  value={value}
                  checked={numberType === value}
                  data-testid={`number-type-${value}`}
                  onChange={() => setNumberType(value)}
                  className="mt-1"
                />
                <span>
                  <span className="block text-sm font-medium text-ink">{t(`signup.numberType.${value}.title` as TranslationKey)}</span>
                  <span className="block text-xs text-ink-muted">{t(`signup.numberType.${value}.body` as TranslationKey)}</span>
                </span>
              </label>
            ))}
            {numberType === "existing" && (
              <p role="note" className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">
                {t("signup.numberType.existing.note")}
              </p>
            )}
            <p className="rounded-lg bg-surface-sunken px-3 py-2 text-xs text-ink-muted">{t("signup.whatsapp.note")}</p>
            <div>
              <Button loading={busy} disabled={numberType === null} data-testid="whatsapp-connect" onClick={() => void connect()}>
                {t("settings.whatsapp.connect")}
              </Button>
            </div>
          </fieldset>
        )}
      </div>
    </Card>
  );
}
