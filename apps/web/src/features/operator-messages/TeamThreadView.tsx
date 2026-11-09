// G2c: one NOMED team thread, on either side: its messages in order with each message's files, a download per file, and the
// reply box. The side reading it is `viewer`; the other side's messages sit at the opposite edge.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { DISPLAY_TIME_ZONE } from "../../lib/clinic-time-zone.ts";
import { saveBlob } from "./MessageFiles.tsx";
import { TeamComposer, type ComposerSend } from "./TeamComposer.tsx";
import type { ThreadFile } from "./team-threads-api.ts";

export interface ViewMessage {
  id: string;
  side: "TEAM" | "CLINIC";
  authorName: string | null;
  body: string;
  createdAt: string;
}

export interface ThreadApi extends ComposerSend {
  messages: () => Promise<ViewMessage[] | null>;
  files: () => Promise<ThreadFile[] | null>;
  download: (file: ThreadFile) => Promise<Blob | null>;
}

export function TeamThreadView({ api, viewer, header, onChanged }: { api: ThreadApi; viewer: "TEAM" | "CLINIC"; header?: ReactNode; onChanged?: () => void }) {
  const { t, locale } = useLocale();
  const [messages, setMessages] = useState<ViewMessage[] | "failed" | null>(null);
  const [files, setFiles] = useState<ThreadFile[]>([]);
  const [downloadFailed, setDownloadFailed] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [rows, attached] = await Promise.all([api.messages(), api.files()]);
    setMessages(rows ?? "failed");
    setFiles(attached ?? []);
  }, [api]);
  useEffect(() => void refresh(), [refresh]);

  const when = new Intl.DateTimeFormat(intlLocale(locale), { timeZone: DISPLAY_TIME_ZONE, dateStyle: "medium", timeStyle: "short", hour12: false });
  const author = (message: ViewMessage): string =>
    message.side === "TEAM" && viewer === "CLINIC" ? t("teamThreads.team") : (message.authorName ?? t("teamThreads.unknownAuthor"));

  async function download(file: ThreadFile): Promise<void> {
    setDownloadFailed(null);
    const blob = await api.download(file);
    if (blob === null) setDownloadFailed(file.id);
    else saveBlob(blob, file.fileName);
  }

  return (
    <div className="flex flex-col gap-3" data-testid="team-thread">
      {header}
      {messages === null ? null : messages === "failed" ? (
        <p role="alert" className="text-sm text-danger" data-testid="team-thread-failed">{t("teamThreads.loadFailed")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {messages.map((message) => (
            <li key={message.id} data-testid={`team-message-${message.id}`} className={message.side === viewer ? "ms-8" : "me-8"}>
              <Card>
                <p className="mb-1 text-xs text-ink-muted">
                  <span data-testid={`team-message-author-${message.id}`}>{author(message)}</span> · <span className="numeric">{when.format(new Date(message.createdAt))}</span>
                </p>
                <p className="whitespace-pre-wrap text-sm text-ink" dir="auto">{message.body}</p>
                {files.filter((file) => file.messageId === message.id).map((file) => (
                  <div key={file.id} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    <span dir="auto">{file.fileName}</span>
                    <span className="numeric text-xs text-ink-muted">{Math.max(1, Math.round(file.sizeBytes / 1024))} KB</span>
                    <Button size="sm" variant="ghost" onClick={() => void download(file)} data-testid={`team-file-${file.id}`}>{t("teamThreads.download")}</Button>
                    {downloadFailed === file.id && <span role="alert" className="text-xs text-danger">{t("teamThreads.downloadFailed")}</span>}
                  </div>
                ))}
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Card>
        <TeamComposer api={api} testId="team-reply" onSent={() => { void refresh(); onChanged?.(); }} />
      </Card>
    </div>
  );
}
