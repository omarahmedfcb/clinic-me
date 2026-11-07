// Step 9 B: the console's messages tab — compose to one clinic's admins or to all, the history, and per message who read it.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { Select, Textarea } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadRecipients, loadSentMessages, MESSAGE_MAX, sendMessage, type Recipient, type SentMessage } from "./operator-messages-api.ts";
import type { Clinic } from "./platform-api.ts";
import { refusalText } from "./refusal-text.ts";

const ALL = "ALL";

/** `only`: on one clinic's file (G1c) — the target is that clinic, and the history is what reached it. */
export function OperatorMessagesPanel({ clinics, only }: { clinics: Clinic[]; only?: Clinic }) {
  const { t, locale } = useLocale();
  const [loaded, setMessages] = useState<SentMessage[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [target, setTarget] = useState(only?.tenantId ?? "");
  const messages = only === undefined || loaded === null ? loaded : loaded.filter((m) => m.audience === "ALL_CLINICS" || m.targetTenantId === only.tenantId);
  const [body, setBody] = useState("");
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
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

  async function submit(): Promise<void> {
    setBusy(true);
    setRefusal(null);
    const result = await sendMessage(target === ALL ? { body } : { body, tenantId: target });
    setBusy(false);
    setConfirmAll(false);
    if (!result.ok) {
      setRefusal(refusalText(t, result.code, result.params));
      return;
    }
    setSentTo({ clinics: result.clinics, recipients: result.recipients });
    setBody("");
    await refresh();
  }

  const ready = target !== "" && body.trim() !== "" && body.length <= MESSAGE_MAX;

  return (
    <div className="space-y-4" data-testid="operator-messages-panel">
      <Card title={t("console.messages.compose")} subtitle={t("console.messages.inSystemOnly")}>
        <div className="space-y-3">
          {only === undefined ? (
            <Select
              label={t("console.messages.to")}
              value={target}
              placeholder={t("console.messages.pickTarget")}
              options={[{ value: ALL, label: t("console.messages.allClinics") }, ...clinics.map((clinic) => ({ value: clinic.tenantId, label: clinic.name }))]}
              data-testid="message-target"
              onChange={(e) => { setTarget(e.target.value); setConfirmAll(false); }}
            />
          ) : (
            <p className="text-sm text-ink-muted" data-testid="message-fixed-target">{t("console.messages.to")}: {only.name}</p>
          )}
          <Textarea label={t("console.messages.body")} rows={5} value={body} data-testid="message-body" onChange={(e) => setBody(e.target.value)} />
          <p className={body.length > MESSAGE_MAX ? "numeric text-xs text-danger" : "numeric text-xs text-ink-subtle"} data-testid="message-length">
            {body.length} / {MESSAGE_MAX}
          </p>
          {refusal !== null && <p role="alert" className="text-sm text-danger" data-testid="message-refusal">{refusal}</p>}
          {sentTo !== null && (
            <p className="text-sm text-success" data-testid="message-sent">
              {t("console.messages.sent").replace("{recipients}", String(sentTo.recipients)).replace("{clinics}", String(sentTo.clinics))}
            </p>
          )}
          {confirmAll ? (
            <div className="space-y-2 rounded-lg border border-warning bg-warning-soft p-3">
              <p className="text-sm text-ink" data-testid="message-confirm-all">{t("console.messages.confirmAll")}</p>
              <div className="flex gap-2">
                <Button size="sm" loading={busy} data-testid="message-send-all" onClick={() => void submit()}>{t("console.messages.sendAll")}</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmAll(false)}>{t("platform.dismiss")}</Button>
              </div>
            </div>
          ) : (
            <Button size="sm" loading={busy} disabled={!ready} data-testid="message-send" onClick={() => (target === ALL ? setConfirmAll(true) : void submit())}>
              {t("console.messages.send")}
            </Button>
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
                <p className="whitespace-pre-wrap text-ink">{message.body}</p>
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
