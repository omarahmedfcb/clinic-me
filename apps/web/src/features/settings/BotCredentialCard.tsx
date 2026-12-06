// Step 8 B, folding in #144: the bot credential's status and last use. Reissue re-keys it and the WhatsApp connection
// together; the bot's secret is never shown, the webhook signing secret once. Revoke only when no connection depends on it.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Bot } from "lucide-react";
import { Card } from "../../design-system/display.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { dateTimeFormatter } from "../../i18n/time.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { loadBotCredential, reissueBotCredential, revokeBotCredential, type BotCredential } from "./external-accounts-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

function ShownOnce({ value }: { value: string }) {
  const { t } = useLocale();
  const [copied, setCopied] = useState(false);
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // A blocked clipboard traps nobody: the value is on the screen to select.
    }
    setCopied(true);
  }
  return (
    <div className="grid gap-1 rounded-lg bg-warning-soft p-3" data-testid="signing-secret">
      <span className="text-xs font-medium text-warning">{t("bot.shownOnce")}</span>
      <span className="text-xs text-ink-subtle">{t("bot.webhookSecret")}</span>
      <div className="flex items-center gap-2">
        <code dir="ltr" data-testid="signing-secret-value" className="min-w-0 flex-1 overflow-x-auto rounded border border-border bg-surface-raised p-2 text-xs">
          {value}
        </code>
        <Button size="sm" variant="secondary" data-testid="signing-secret-copy" onClick={() => void copy()}>
          {copied ? t("bot.copied") : t("bot.copy")}
        </Button>
      </div>
    </div>
  );
}

export function BotCredentialCard({ authFetch, connected, signingSecret, onSigningSecret }: {
  authFetch: AuthFetch;
  connected: boolean;
  signingSecret: string | null;
  onSigningSecret: (secret: string | null) => void;
}) {
  const { t, locale } = useLocale();
  const [credential, setCredential] = useState<BotCredential | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const refresh = useCallback(async () => setCredential(await loadBotCredential(authFetch)), [authFetch]);
  useEffect(() => {
    void refresh();
  }, [refresh, connected]);

  const stamp = dateTimeFormatter(locale, { date: { year: "numeric", month: "short", day: "numeric" } });

  async function reissue(): Promise<void> {
    setBusy(true);
    setFailure(null);
    const result = await reissueBotCredential(authFetch);
    setBusy(false);
    if (!result.ok) return setFailure(result.code);
    onSigningSecret(result.webhookSecret);
    await refresh();
  }

  async function revoke(): Promise<void> {
    setBusy(true);
    setFailure(null);
    const result = await revokeBotCredential(authFetch);
    setBusy(false);
    if (!result.ok) return setFailure(result.code);
    onSigningSecret(null);
    await refresh();
  }

  if (credential === undefined) return null;

  return (
    <Card title={t("bot.title")} subtitle={t("bot.subtitle")} icon={Bot}>
      <div className="grid gap-3" data-testid="bot-card">
        {failure !== null && (
          <p role="alert" className="text-xs text-danger" data-testid="bot-failure">
            {t(`refusal.${failure}` as TranslationKey)}
          </p>
        )}
        {credential === null ? (
          <p className="text-sm text-ink-subtle" data-testid="bot-none">{t("bot.none")}</p>
        ) : (
          <dl className="grid gap-1 text-xs" data-testid="bot-status">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-subtle">{t("bot.issuedBy")}</dt>
              <dd className="text-ink">{credential.issuedByName}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-subtle">{t("bot.issuedAt")}</dt>
              <dd className="numeric text-ink">{stamp.format(new Date(credential.issuedAt))}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-subtle">{t("bot.lastUsed")}</dt>
              <dd className="numeric text-ink" data-testid="bot-last-used">
                {credential.lastUsedAt === null ? t("bot.neverUsed") : stamp.format(new Date(credential.lastUsedAt))}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-subtle">{t("bot.secret")}</dt>
              <dd className="text-ink">{t("settings.secretSet")}</dd>
            </div>
          </dl>
        )}
        {signingSecret !== null && <ShownOnce value={signingSecret} />}
        <div className="flex flex-wrap gap-2">
          {connected && (
            <Button size="sm" loading={busy} data-testid="bot-reissue" onClick={() => void reissue()}>
              {t("bot.reissue")}
            </Button>
          )}
          {!connected && credential !== null && (
            <Button size="sm" variant="secondary" loading={busy} data-testid="bot-revoke" onClick={() => void revoke()}>
              {t("bot.revoke")}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
