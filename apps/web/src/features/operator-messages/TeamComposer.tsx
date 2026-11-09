// G2c: the compose box for a NOMED team message, on both sides: the text, up to three images or PDFs, and the standing line
// that the channel never carries patient data. A file refused after the message went says exactly that, by name.
import { useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Textarea } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../platform/refusal-text.ts";
import type { Refused } from "./team-threads-api.ts";

export const MESSAGE_MAX = 4000;
export const FILES_PER_MESSAGE = 3;
export const FILE_MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,application/pdf";

export interface ComposerSend {
  /** Sends the text; the message's id, or the refusal. */
  send: (body: string) => Promise<{ ok: true; id: string } | Refused>;
  attach: (messageId: string, file: File) => Promise<{ ok: true } | Refused>;
}

interface ComposerProps {
  api: ComposerSend;
  onSent: (failedFiles: string[]) => void;
  onCancel?: () => void;
  testId?: string;
  confirm?: string;
  disabled?: boolean;
}

export function TeamComposer({ api, onSent, onCancel, testId = "team-composer", confirm, disabled = false }: ComposerProps) {
  const { t } = useLocale();
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const blocked = disabled || body.trim() === "" || body.length > MESSAGE_MAX;
  const picker = useRef<HTMLInputElement>(null);

  const reason = (refused: Refused): string =>
    refused.code === "TOO_LARGE" ? t("teamThreads.fileTooLarge") : refusalText(t, refused.code, refused.params);

  function pick(list: FileList | null): void {
    const chosen = [...files, ...Array.from(list ?? [])];
    const tooBig = chosen.filter((file) => file.size > FILE_MAX_BYTES);
    const kept = chosen.filter((file) => file.size <= FILE_MAX_BYTES).slice(0, FILES_PER_MESSAGE);
    setProblems([
      ...tooBig.map((file) => t("teamThreads.fileSkipped").replace("{name}", file.name).replace("{reason}", t("teamThreads.fileTooLarge"))),
      ...(chosen.length - tooBig.length > FILES_PER_MESSAGE ? [t("teamThreads.tooManyFiles")] : []),
    ]);
    setFiles(kept);
    if (picker.current !== null) picker.current.value = "";
  }

  async function submit(): Promise<void> {
    if (blocked || busy) return;
    setConfirming(false);
    setBusy(true);
    setProblems([]);
    const sent = await api.send(body);
    if (!sent.ok) {
      setBusy(false);
      setProblems([t("teamThreads.sendFailed").replace("{reason}", reason(sent))]);
      return;
    }
    const failed: string[] = [];
    for (const file of files) {
      const attached = await api.attach(sent.id, file);
      if (!attached.ok) failed.push(t("teamThreads.fileFailed").replace("{name}", file.name).replace("{reason}", reason(attached)));
    }
    setBusy(false);
    setBody("");
    setFiles([]);
    setProblems(failed);
    onSent(failed);
  }

  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      <Textarea label={t("teamThreads.message")} value={body} maxLength={MESSAGE_MAX} rows={3} dir="auto" onChange={(event) => setBody(event.target.value)} data-testid={`${testId}-body`} />
      <p className="text-xs text-warning" data-testid={`${testId}-no-patient-data`}>{t("teamThreads.noPatientData")}</p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input ref={picker} type="file" multiple accept={ACCEPT} className="hidden" onChange={(event) => pick(event.target.files)} data-testid={`${testId}-files`} />
        <Button size="sm" variant="ghost" disabled={files.length >= FILES_PER_MESSAGE} onClick={() => picker.current?.click()}>{t("teamThreads.addFiles")}</Button>
        {files.map((file) => (
          <span key={`${file.name}-${file.size}`} className="rounded-full bg-surface-sunken px-2 py-0.5 text-xs text-ink" dir="auto">
            {file.name}
            <button type="button" className="ms-1 text-ink-muted" aria-label={t("teamThreads.removeFile")} onClick={() => setFiles(files.filter((other) => other !== file))}>×</button>
          </span>
        ))}
      </div>
      <p className="text-xs text-ink-muted">{t("teamThreads.filesHint")}</p>
      {problems.map((problem) => (
        <p key={problem} role="alert" className="text-sm text-danger" data-testid={`${testId}-problem`}>{problem}</p>
      ))}
      {confirming && confirm !== undefined ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning bg-warning-soft p-3">
          <p className="numeric text-sm text-ink" data-testid={`${testId}-confirm`}>{confirm}</p>
          <Button size="sm" loading={busy} onClick={() => void submit()} data-testid={`${testId}-confirm-send`}>{t("teamThreads.send")}</Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>{t("teamThreads.cancel")}</Button>
        </div>
      ) : (
        <div className="flex justify-end gap-2">
          {onCancel !== undefined && <Button size="sm" variant="ghost" onClick={onCancel}>{t("teamThreads.cancel")}</Button>}
          <Button size="sm" loading={busy} disabled={blocked} onClick={() => (confirm !== undefined ? setConfirming(true) : void submit())} data-testid={`${testId}-send`}>{t("teamThreads.send")}</Button>
        </div>
      )}
    </div>
  );
}
