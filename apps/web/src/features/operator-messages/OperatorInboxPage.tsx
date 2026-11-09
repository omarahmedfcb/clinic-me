// Step 8 C and G2c: the operator's messages to this clinic, each one readable and answerable (the answer opens a thread with
// the NOMED team), and the clinic's conversations with the team below. Each admin's reads are their own.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { DISPLAY_TIME_ZONE } from "../../lib/clinic-time-zone.ts";
import { TeamComposer } from "./TeamComposer.tsx";
import { TeamThreadsSection } from "./TeamThreadsSection.tsx";
import { MessageFiles } from "./MessageFiles.tsx";
import { loadInbox, markRead, operatorFileBlob, type InboxMessage } from "./operator-messages-api.ts";
import { attachFile, loadThreadMessages, startThread } from "./team-threads-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function OperatorInboxPage({ authFetch, onChanged }: { authFetch: AuthFetch; onChanged?: () => void }) {
  const { t, locale } = useLocale();
  const [messages, setMessages] = useState<InboxMessage[] | "failed" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [openThread, setOpenThread] = useState<string | null>(null);
  const [failedFiles, setFailedFiles] = useState<string[]>([]);
  const started = useRef("");

  const refresh = useCallback(async () => setMessages((await loadInbox(authFetch))?.messages ?? "failed"), [authFetch]);
  useEffect(() => void refresh(), [refresh]);

  const when = new Intl.DateTimeFormat(intlLocale(locale), { timeZone: DISPLAY_TIME_ZONE, dateStyle: "medium", timeStyle: "short", hour12: false });

  const replyApi = useMemo(() => ({
    send: async (body: string) => {
      const result = await startThread(authFetch, body, replyingTo ?? undefined);
      if (!result.ok) return result;
      started.current = result.id;
      return { ok: true as const, id: (await loadThreadMessages(authFetch, result.id))?.[0]?.id ?? "" };
    },
    attach: (messageId: string, file: File) => attachFile(authFetch, started.current, messageId, file),
  }), [authFetch, replyingTo]);

  async function read(id: string): Promise<void> {
    setBusy(id);
    await markRead(authFetch, id);
    setBusy(null);
    await refresh();
    onChanged?.();
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-8" data-testid="operator-inbox">
      <section>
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
                    <MessageFiles files={message.files ?? []} download={(file) => operatorFileBlob(authFetch, message.id, file.id)} testIdPrefix={`operator-file-${message.id}`} />
                    <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                      {replyingTo !== message.id && (
                        <Button size="sm" variant="ghost" data-testid={`operator-message-reply-${message.id}`} onClick={() => setReplyingTo(message.id)}>
                          {t("teamThreads.replyToOperator")}
                        </Button>
                      )}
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
                    {replyingTo === message.id && (
                      <div className="mt-3">
                        <TeamComposer
                          api={replyApi}
                          testId={`operator-reply-${message.id}`}
                          onCancel={() => setReplyingTo(null)}
                          onSent={(failed) => {
                            setReplyingTo(null);
                            setFailedFiles(failed);
                            setOpenThread(started.current);
                          }}
                        />
                      </div>
                    )}
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
      {failedFiles.map((line) => <p key={line} role="alert" className="-mt-6 text-sm text-danger">{line}</p>)}
      <TeamThreadsSection authFetch={authFetch} onChanged={onChanged} openThreadId={openThread} />
    </main>
  );
}
