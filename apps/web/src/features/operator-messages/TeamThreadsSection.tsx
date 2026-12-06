// G2c: the clinic admin's conversations with the NOMED team: the list with each one's state and this admin's unread mark,
// a new conversation, and one thread opened, which clears it from this admin's bell only.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MessagesSquare, Plus } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { dateTimeFormatter } from "../../i18n/time.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { DISPLAY_TIME_ZONE } from "../../lib/clinic-time-zone.ts";
import { TeamComposer } from "./TeamComposer.tsx";
import { TeamThreadView, type ThreadApi } from "./TeamThreadView.tsx";
import { attachFile, fileBlob, loadThreadFiles, loadThreadMessages, loadThreads, markThreadRead, replyToThread, startThread, type ThreadSummary } from "./team-threads-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

/** The new thread's first message is the one its files attach to. */
async function firstMessageId(authFetch: AuthFetch, threadId: string): Promise<string> {
  return (await loadThreadMessages(authFetch, threadId))?.[0]?.id ?? "";
}

export function TeamThreadsSection({ authFetch, onChanged, openThreadId }: { authFetch: AuthFetch; onChanged?: () => void; openThreadId?: string | null }) {
  const { t, locale } = useLocale();
  const [threads, setThreads] = useState<ThreadSummary[] | "failed" | null>(null);
  const [open, setOpen] = useState<string | null>(openThreadId ?? null);
  const [composing, setComposing] = useState(false);
  const [notice, setNotice] = useState<string[]>([]);

  const refresh = useCallback(async () => setThreads((await loadThreads(authFetch))?.threads ?? "failed"), [authFetch]);
  useEffect(() => void refresh(), [refresh]);
  useEffect(() => setOpen(openThreadId ?? null), [openThreadId]);

  const changed = useRef(onChanged);
  changed.current = onChanged;
  useEffect(() => {
    if (open === null) return;
    void (async () => {
      await markThreadRead(authFetch, open);
      await refresh();
      changed.current?.();
    })();
  }, [open, authFetch, refresh]);

  const threadApi = useMemo<ThreadApi | null>(() => {
    if (open === null) return null;
    return {
      messages: () => loadThreadMessages(authFetch, open),
      files: () => loadThreadFiles(authFetch, open),
      download: (file) => fileBlob(authFetch, open, file.id),
      send: (body) => replyToThread(authFetch, open, body),
      attach: (messageId, file) => attachFile(authFetch, open, messageId, file),
    };
  }, [open, authFetch]);

  // The thread is created by the first send; its files then attach to that first message.
  const created = useRef("");
  const newThreadApi = useMemo(() => ({
    send: async (body: string) => {
      const started = await startThread(authFetch, body);
      if (!started.ok) return started;
      created.current = started.id;
      return { ok: true as const, id: await firstMessageId(authFetch, started.id) };
    },
    attach: (messageId: string, file: File) => attachFile(authFetch, created.current, messageId, file),
  }), [authFetch]);

  const when = dateTimeFormatter(locale, { timeZone: DISPLAY_TIME_ZONE });

  if (threadApi !== null) {
    return (
      <TeamThreadView
        api={threadApi}
        viewer="CLINIC"
        onChanged={() => void refresh()}
        header={<div><Button size="sm" variant="ghost" onClick={() => setOpen(null)} data-testid="team-thread-back">{t("teamThreads.back")}</Button></div>}
      />
    );
  }

  return (
    <section className="flex flex-col gap-3" data-testid="team-threads">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-heading text-lg font-bold text-ink">
            <MessagesSquare size={22} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-primary" />
            {t("teamThreads.title")}
          </h2>
          <p className="text-sm text-ink-muted">{t("teamThreads.subtitle")}</p>
        </div>
        {!composing && <Button size="sm" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setComposing(true)} data-testid="team-thread-new">{t("teamThreads.new")}</Button>}
      </div>
      {notice.map((line) => <p key={line} role="alert" className="text-sm text-danger" data-testid="team-thread-notice">{line}</p>)}
      {composing && (
        <Card>
          <TeamComposer
            api={newThreadApi}
            testId="team-new"
            onCancel={() => setComposing(false)}
            onSent={(failed) => {
              setComposing(false);
              setNotice(failed);
              void refresh();
            }}
          />
        </Card>
      )}
      {threads === null ? null : threads === "failed" ? (
        <Card><p role="alert" className="text-sm text-danger" data-testid="team-threads-failed">{t("teamThreads.loadFailed")}</p></Card>
      ) : threads.length === 0 ? (
        <Card><EmptyState icon={MessagesSquare} title={t("teamThreads.none")} message={t("teamThreads.subtitle")} /></Card>
      ) : (
        <ul className="flex flex-col gap-2">
          {threads.map((thread) => (
            <li key={thread.id}>
              <button type="button" className="w-full text-start" onClick={() => { setNotice([]); setOpen(thread.id); }} data-testid={`team-thread-${thread.id}`}>
                <Card>
                  <div className={thread.unread ? "border-s-4 border-primary ps-3" : "ps-4"}>
                    <p className="mb-1 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      <span data-testid={`team-thread-state-${thread.id}`}>{t(`teamThreads.clinicState.${thread.state}` as TranslationKey)}</span>
                      {thread.lastMessageAt !== null && <span className="numeric">{when.format(new Date(thread.lastMessageAt))}</span>}
                      {thread.unread && <span className="rounded-full bg-primary-soft px-2 text-primary" data-testid={`team-thread-unread-${thread.id}`}>{t("teamThreads.unread")}</span>}
                    </p>
                    <p className="line-clamp-2 text-sm text-ink" dir="auto">{thread.lastBody ?? ""}</p>
                  </div>
                </Card>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
