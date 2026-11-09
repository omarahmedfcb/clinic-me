// Step 9 B and G2: the console's messages tab — compose (the team threads' box, with files) to chosen clinics, each its own
// message, or on a clinic's file to that clinic; the history with each message's files, and per message who read it.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { MessageFiles } from "../operator-messages/MessageFiles.tsx";
import { TeamComposer } from "../operator-messages/TeamComposer.tsx";
import { ClinicPicker } from "./ClinicPicker.tsx";
import { attachToSend, loadRecipients, loadSentMessages, operatorFileBlob, sendMessage, sendToClinics, type Recipient, type SentMessage } from "./operator-messages-api.ts";
import type { Clinic, Operator } from "./platform-api.ts";

/** `only`: on one clinic's file (G1c) — the target is that clinic, and the history is what reached it. */
export function OperatorMessagesPanel({ operators = [], only }: { operators?: Operator[]; only?: Clinic }) {
  const { t, locale } = useLocale();
  const [loaded, setMessages] = useState<SentMessage[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<Map<string, string>>(new Map());
  const messages = only === undefined || loaded === null ? loaded : loaded.filter((m) => m.audience === "ALL_CLINICS" || m.targetTenantId === only.tenantId);
  const [sentTo, setSentTo] = useState<{ clinics: number; recipients: number } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [recipients, setRecipients] = useState<Recipient[] | "failed" | null>(null);
  const when = new Intl.DateTimeFormat(intlLocale(locale), { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

  const refresh = useCallback(async () => {
    try {
      setMessages(await loadSentMessages());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function toggle(messageId: string): Promise<void> {
    if (open === messageId) {
      setOpen(null);
      return;
    }
    setOpen(messageId);
    setRecipients(null);
    try {
      setRecipients(await loadRecipients(messageId));
    } catch {
      setRecipients("failed");
    }
  }

  const composerApi = {
    send: async (body: string) => {
      setSentTo(null);
      const result = only !== undefined ? await sendMessage({ body, tenantId: only.tenantId }) : await sendToClinics({ body, tenantIds: [...chosen.keys()] });
      if (!result.ok) return result;
      setSentTo({ clinics: result.clinics, recipients: result.recipients });
      return { ok: true as const, id: result.batchId };
    },
    attach: (batchId: string, file: File) => attachToSend(batchId, file),
  };

  return (
    <div className="space-y-4" data-testid="operator-messages-panel">
      <Card title={t("console.messages.compose")} subtitle={t("console.messages.inSystemOnly")}>
        <div className="space-y-3">
          {only === undefined ? (
            <ClinicPicker operators={operators} chosen={chosen} onChange={setChosen} />
          ) : (
            <p className="text-sm text-ink-muted" data-testid="message-fixed-target">{t("console.messages.to")}: {only.name}</p>
          )}
          <TeamComposer
            api={composerApi}
            testId="message"
            disabled={only === undefined && chosen.size === 0}
            confirm={only === undefined ? t("console.messages.confirmChosen").replace("{n}", String(chosen.size)) : undefined}
            onSent={() => {
              if (only === undefined) setChosen(new Map());
              void refresh();
            }}
          />
          {sentTo !== null && (
            <p className="text-sm text-success" data-testid="message-sent">
              {t("console.messages.sent").replace("{recipients}", String(sentTo.recipients)).replace("{clinics}", String(sentTo.clinics))}
            </p>
          )}
        </div>
      </Card>

      <Card title={t("console.messages.history")} padded={false}>
        {failed ? (
          <p role="alert" className="p-3 text-sm text-danger" data-testid="messages-failed">{t("console.messages.loadFailed")}</p>
        ) : messages === null ? (
          <Spinner />
        ) : messages.length === 0 ? (
          <EmptyState title={t("console.messages.none")} message="" />
        ) : (
          <ul className="divide-y divide-border text-sm" data-testid="message-history">
            {messages.map((message) => (
              <li key={message.id} className="space-y-2 p-3">
                <p className="text-xs text-ink-muted">
                  <span className="numeric">{when.format(new Date(message.createdAt))}</span>{" · "}
                  {message.audience === "ALL_CLINICS" ? t("console.messages.allClinics") : message.targetClinicName}{" · "}
                  {message.senderName}
                </p>
                <p className="whitespace-pre-wrap text-ink" dir="auto">{message.body}</p>
                <MessageFiles files={message.files ?? []} download={(file) => operatorFileBlob(file.id)} testIdPrefix={`history-file-${message.id}`} />
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs text-ink-muted" data-testid={`message-counts-${message.id}`}>
                    {t("console.messages.counts").replace("{reads}", String(message.reads)).replace("{recipients}", String(message.recipients))}
                  </span>
                  <Button size="sm" variant="ghost" data-testid={`message-recipients-${message.id}`} onClick={() => void toggle(message.id)}>
                    {t(open === message.id ? "console.messages.hideRecipients" : "console.messages.showRecipients")}
                  </Button>
                </div>
                {open === message.id && (
                  recipients === null ? <Spinner /> : recipients === "failed" ? (
                    <p role="alert" className="text-sm text-danger" data-testid="recipients-failed">{t("console.messages.recipientsFailed")}</p>
                  ) : recipients.length === 0 ? (
                    <p className="text-sm text-ink-subtle">{t("console.messages.noRecipients")}</p>
                  ) : (
                    <ul className="space-y-1 rounded-lg bg-surface-sunken p-2 text-xs" data-testid="recipient-list">
                      {recipients.map((recipient) => (
                        <li key={recipient.id} data-testid={`recipient-${recipient.id}`}>
                          <span className="text-ink">{recipient.clinicName} · {recipient.adminName}</span>{" · "}
                          {recipient.readAt === null ? (
                            <span className="text-warning">{t("console.messages.unread")}</span>
                          ) : (
                            <span className="text-success">
                              {t("console.messages.readAt")} <span className="numeric">{when.format(new Date(recipient.readAt))}</span>
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
