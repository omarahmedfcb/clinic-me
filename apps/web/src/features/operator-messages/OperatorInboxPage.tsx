// Step 8 C: the clinic's recent messages from the system's operator, for any current admin (ruled 2026-11-01). Each admin marks
// their own read; the operator's console shows who read what. Text only, as ruled; never sent over WhatsApp.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { DISPLAY_TIME_ZONE } from "../../lib/clinic-time-zone.ts";
import { loadInbox, markRead, type InboxMessage } from "./operator-messages-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function OperatorInboxPage({ authFetch, onChanged }: { authFetch: AuthFetch; onChanged?: () => void }) {
  const { t, locale } = useLocale();
  const [messages, setMessages] = useState<InboxMessage[] | "failed" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => setMessages((await loadInbox(authFetch))?.messages ?? "failed"), [authFetch]);
  useEffect(() => void refresh(), [refresh]);

  const when = new Intl.DateTimeFormat(intlLocale(locale), { timeZone: DISPLAY_TIME_ZONE, dateStyle: "medium", timeStyle: "short", hour12: false });

  async function read(id: string): Promise<void> {
    setBusy(id);
    await markRead(authFetch, id);
    setBusy(null);
    await refresh();
    onChanged?.();
  }

  return (
    <main className="mx-auto max-w-3xl" data-testid="operator-inbox">
      <h1 className="mb-1 text-lg font-semibold text-ink">{t("operatorMessages.title")}</h1>
      <p className="mb-4 text-sm text-ink-muted">{t("operatorMessages.subtitle")}</p>
      {messages === null ? null : messages === "failed" ? (
        <p role="alert" className="text-sm text-danger" data-testid="operator-inbox-failed">{t("operatorMessages.loadFailed")}</p>
      ) : messages.length === 0 ? (
        <EmptyState title={t("operatorMessages.none")} message={t("operatorMessages.subtitle")} />
      ) : (
        <ul className="flex flex-col gap-3">
          {messages.map((message) => (
            <li key={message.id} data-testid={`operator-message-${message.id}`}>
              <Card>
                <div className={message.readAt === null ? "border-s-4 border-primary ps-3" : "ps-4"}>
                  <p className="mb-2 text-xs text-ink-muted"><span className="numeric">{when.format(new Date(message.sentAt))}</span></p>
                  <p className="whitespace-pre-wrap text-sm text-ink" dir="auto">{message.body}</p>
                  <div className="mt-3 flex items-center justify-end">
                    {message.readAt === null ? (
                      <Button size="sm" variant="secondary" loading={busy === message.id} data-testid={`operator-message-read-${message.id}`} onClick={() => void read(message.id)}>
                        {t("operatorMessages.markRead")}
                      </Button>
                    ) : (
                      <span className="text-xs text-success" data-testid={`operator-message-was-read-${message.id}`}>
                        {t("operatorMessages.readAt")} <span className="numeric">{when.format(new Date(message.readAt))}</span>
                      </span>
                    )}
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
