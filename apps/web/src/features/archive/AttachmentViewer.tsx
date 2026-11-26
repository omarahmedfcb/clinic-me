// LOCAL-ARCHIVE-DESIGN §12: «استعراض» for any attachment. A cloud image or PDF shows inline with download and print, a cloud zip offers
// download; a device file shows inline or gives its path; one held elsewhere names its device and offers to reconnect; a missing one says so.
import { useEffect, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { clinicFolder, openFile } from "./archive-disk.ts";
import type { DeviceEntry } from "./archive-api.ts";
import type { DirHandleLike } from "./file-system.ts";
import type { Clinic } from "./useArchive.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
export type Viewing =
  | { source: "cloud"; id: string; fileName: string; mimeType: string }
  | { source: "device"; entry: DeviceEntry; root: DirHandleLike | null; clinic: Clinic };
type Shown =
  | { kind: "loading" }
  | { kind: "inline"; url: string; mimeType: string; download: boolean }
  | { kind: "download"; url: string }
  | { kind: "path"; path: string }
  | { kind: "text"; text: string; elsewhere?: boolean };
const INLINE = /^(application\/pdf|image\/(jpeg|png|webp|gif))$/;

export function AttachmentViewer({ viewing, authFetch, onClose, onReconnect }: {
  viewing: Viewing | null; authFetch: AuthFetch; onClose: () => void; onReconnect?: (entry: DeviceEntry) => Promise<string | null>;
}) {
  const { t } = useLocale();
  const [shown, setShown] = useState<Shown>({ kind: "loading" });
  const [copied, setCopied] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (viewing === null) return;
    let live = true;
    let url: string | null = null;
    setShown({ kind: "loading" });
    setCopied(false);
    setNote(null);
    void (async () => {
      const result = await show(viewing, authFetch, t);
      if (result.kind === "inline" || result.kind === "download") url = result.url;
      if (live) setShown(result);
    })();
    return () => { live = false; if (url !== null) URL.revokeObjectURL(url); };
  }, [viewing, authFetch, t]);

  if (viewing === null) return null;
  const name = viewing.source === "cloud" ? viewing.fileName : viewing.entry.fileName;
  const fileUrl = shown.kind === "inline" || shown.kind === "download" ? shown.url : null;
  const download = () => { if (fileUrl === null) return; const a = document.createElement("a"); a.href = fileUrl; a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
  const copy = async (path: string) => { try { await navigator.clipboard.writeText(path); setCopied(true); } catch { setCopied(false); } };
  const reconnect = async () => {
    if (viewing.source !== "device" || onReconnect === undefined) return;
    setReconnecting(true);
    try { setNote(await onReconnect(viewing.entry)); } catch { setNote(t("archive.failed")); } finally { setReconnecting(false); }
  };
  const printable = shown.kind === "inline" && shown.download;

  return (
    <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title={name}
      footer={printable || shown.kind === "download" ? (
        <>
          <Button variant="secondary" onClick={download} data-testid="viewer-download">{t("visit.attachments.download")}</Button>
          {printable ? <Button onClick={() => frame.current?.contentWindow?.print()} data-testid="viewer-print">{t("attachments.print")}</Button> : null}
        </>
      ) : undefined}>
      <div data-testid="attachment-viewer" className="flex flex-col gap-3">
        {shown.kind === "inline" ? (
          shown.mimeType.startsWith("image/")
            ? <img src={shown.url} alt={name} className="max-h-[70vh] w-full object-contain" data-testid="viewer-image" />
            : <iframe ref={frame} src={shown.url} title={name} className="h-[70vh] w-full" data-testid="viewer-pdf" />
        ) : shown.kind === "download" ? (
          <p className="text-sm text-ink-muted">{t("archive.viewerSentence")}</p>
        ) : shown.kind === "path" ? (
          <>
            <p className="break-all text-sm" dir="ltr" data-testid="viewer-path">{shown.path}</p>
            <p className="text-sm text-ink-muted">{t("archive.viewerSentence")}</p>
            <Button variant="secondary" onClick={() => void copy(shown.path)} data-testid="viewer-copy-path">{copied ? t("archive.pathCopied") : t("archive.copyPath")}</Button>
          </>
        ) : shown.kind === "text" ? (
          <>
            <p className="text-sm" data-testid="viewer-message">{shown.text}</p>
            {shown.elsewhere === true && onReconnect !== undefined ? (
              <Button variant="ghost" size="sm" loading={reconnecting} onClick={() => void reconnect()} data-testid="viewer-reconnect">{t("archive.reconnectHere")}</Button>
            ) : null}
            {note === null ? null : <p role="status" className="text-xs text-ink-muted" data-testid="viewer-reconnect-note">{note}</p>}
          </>
        ) : null}
        {shown.kind === "inline" && shown.mimeType.startsWith("image/") && shown.download ? <iframe ref={frame} src={shown.url} title={name} className="hidden" /> : null}
      </div>
    </Modal>
  );
}

async function show(viewing: Viewing, authFetch: AuthFetch, t: (key: TranslationKey) => string): Promise<Shown> {
  const say = (key: TranslationKey): Shown => ({ kind: "text", text: t(key) });
  if (viewing.source === "cloud") {
    const response = await authFetch(`/api/attachments/${viewing.id}/content`);
    if (!response.ok) return say(response.status === 404 ? "archive.unavailable" : "attachments.viewFailed");
    const url = URL.createObjectURL(await response.blob());
    return INLINE.test(viewing.mimeType) ? { kind: "inline", url, mimeType: viewing.mimeType, download: true } : { kind: "download", url };
  }
  const { entry, root, clinic } = viewing;
  if (!entry.onThisDevice) return { kind: "text", text: t("archive.heldElsewhere").replace("{label}", entry.deviceLabel), elsewhere: true };
  if (root === null) return say("archive.unavailable");
  const opened = await openFile(await clinicFolder(root, clinic.tenantId, clinic.name), entry);
  if (opened.kind === "missing") return say("archive.unavailable");
  if (opened.kind === "changed") return say("archive.changed");
  if (opened.kind === "file" && INLINE.test(opened.file.type)) return { kind: "inline", url: URL.createObjectURL(opened.file), mimeType: opened.file.type, download: false };
  return { kind: "path", path: entry.path };
}
