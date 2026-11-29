// Attachments on the live visit screen: one «إرفاق ملف», a file above the clinic's size kept on this computer after one question
// (LOCAL-ARCHIVE-DESIGN §12), one list of cloud and device attachments with «استعراض», and removal by the uploader before completion.
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { EmptyState } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { ConfirmDialog } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { refusalText } from "../platform/refusal-text.ts";
import { keptRoot } from "../archive/archive-disk.ts";
import { removeCloudAttachment, removeEntry } from "../archive/archive-api.ts";
import { reconnectFromViewer, reconnectHere } from "../archive/reconnect.ts";
import { AttachmentViewer, type Viewing } from "../archive/AttachmentViewer.tsx";
import type { FileSystemAccess } from "../archive/file-system.ts";
import { LargeFileFlow } from "../archive/LargeFileFlow.tsx";
import { useArchive, type Clinic } from "../archive/useArchive.ts";
import { AttachmentList, mergeAttachments, type CloudItem, type Item } from "./AttachmentList.tsx";
import { ATTACHMENT_CATEGORIES, listAttachments, uploadAttachment, type AttachmentCategory } from "./attachments-api.ts";
import { CollapsibleSection } from "./CollapsibleSection.tsx";
import { loadPatientHeader } from "./draft-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export function AttachmentsSection({ authFetch, appointmentId, visitId, fs, clinic }: {
  authFetch: AuthFetch; appointmentId: string; visitId: string | null; fs?: FileSystemAccess; clinic?: Clinic;
}) {
  const { t } = useLocale();
  const [patientId, setPatientId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<CloudItem[]>([]);
  const [category, setCategory] = useState<AttachmentCategory>("LAB");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [large, setLarge] = useState<File | null>(null);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [removing, setRemoving] = useState<Item | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const archive = useArchive(authFetch, patientId, fs, clinic);

  useEffect(() => {
    let cancelled = false;
    void loadPatientHeader(authFetch, appointmentId).then((header) => { if (!cancelled) setPatientId(header?.patientId ?? null); });
    return () => { cancelled = true; };
  }, [authFetch, appointmentId]);

  const refresh = useCallback(async () => {
    if (patientId === null) return;
    setAttachments(await listAttachments(authFetch, patientId));
    await archive.reload();
  }, [authFetch, patientId, archive.reload]);
  useEffect(() => { if (patientId !== null) void listAttachments(authFetch, patientId).then(setAttachments); }, [authFetch, patientId]);

  async function onFileChosen(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = "";
    if (file === undefined || patientId === null) return;
    setMessage(null);
    if (file.size > (archive.view?.thresholdBytes ?? MAX_ATTACHMENT_BYTES)) return setLarge(file);
    setBusy(true);
    const result = await uploadAttachment(authFetch, patientId, { file, category, description: description.trim() === "" ? null : description.trim(), visitId });
    setBusy(false);
    if (!result.ok) return setMessage(t(`refusal.${result.code}` as TranslationKey));
    setDescription("");
    await refresh();
  }

  async function view(item: Item): Promise<void> {
    if (item.source === "cloud") return setViewing({ source: "cloud", id: item.row.id, fileName: item.row.fileName, mimeType: item.row.mimeType });
    const root = item.row.onThisDevice ? await keptRoot(archive.fs, true) : null;
    setViewing({ source: "device", entry: item.row, root, clinic: archive.clinic });
  }

  async function remove(item: Item): Promise<void> {
    const result = item.source === "cloud" ? await removeCloudAttachment(authFetch, item.row.id) : await removeEntry(authFetch, item.row.id);
    setMessage(result.ok ? t("attachments.removed") : refusalText(t, result.code, result.params));
    await refresh();
  }

  async function reconnect(): Promise<void> {
    setMessage((await reconnectHere(archive.fs, archive.clinic, authFetch, t)).message);
    await archive.reload();
  }

  const items = mergeAttachments(attachments, archive.view?.entries ?? []);
  return (
    <CollapsibleSection id="attachments" title={t("attachments.title")} testId="attachments">
      {message === null ? null : <p role="status" className="mb-3 text-xs text-ink-muted" data-testid="attachment-failure">{message}</p>}
      {archive.unreachable ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-warning p-2 text-sm" data-testid="archive-reconnect-banner">
          <span>{t("archive.reconnectBanner")}</span>
          <Button size="sm" onClick={() => void reconnect()} data-testid="archive-reconnect">{t("archive.reconnect")}</Button>
        </div>
      ) : null}
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Select label={t("attachments.category")} value={category} onChange={(event) => setCategory(event.target.value as AttachmentCategory)}
          options={ATTACHMENT_CATEGORIES.map((value) => ({ value, label: t(`attachments.category.${value}` as TranslationKey) }))} />
        <TextInput label={t("attachments.description")} value={description} onChange={(event) => setDescription(event.target.value)} />
      </div>
      <input ref={fileInput} type="file" className="hidden" data-testid="attachment-file-input" accept="image/jpeg,image/png,image/webp,application/pdf,.zip,.dcm,application/zip,application/dicom"
        onChange={(event) => void onFileChosen(event.currentTarget)} />
      <input ref={cameraInput} type="file" className="hidden" data-testid="attachment-camera-input" accept="image/*" capture="environment" onChange={(event) => void onFileChosen(event.currentTarget)} />
      <div className="mb-4 flex gap-2">
        <Button size="sm" loading={busy} data-testid="attachment-upload" onClick={() => fileInput.current?.click()}>{t("attachments.upload")}</Button>
        <Button size="sm" variant="secondary" loading={busy} data-testid="attachment-camera" onClick={() => cameraInput.current?.click()}>{t("attachments.camera")}</Button>
      </div>
      <AttachmentList items={items} onView={(item) => void view(item)} onRemove={setRemoving}
        empty={<EmptyState title={t("attachments.none")} message={t("attachments.noneHint")}
          action={<Button size="sm" loading={busy} data-testid="attachment-upload-empty" onClick={() => fileInput.current?.click()}>{t("attachments.upload")}</Button>} />} />
      {patientId === null ? null : (
        <LargeFileFlow file={large} category={category} visitId={visitId} patientId={patientId} authFetch={authFetch} archive={archive}
          onFinished={(text) => { setLarge(null); if (text !== null) setMessage(text); void refresh(); }} />
      )}
      <AttachmentViewer viewing={viewing} authFetch={authFetch} onClose={() => setViewing(null)}
        onReconnect={archive.fs.supported ? (entry) => reconnectFromViewer(archive, authFetch, t, entry, setViewing) : undefined} />
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null); }} title={t("attachments.removeTitle")} message={t("attachments.removeMessage")}
        confirmLabel={t("attachments.remove")} cancelLabel={t("archive.cancel")} onConfirm={() => { if (removing !== null) void remove(removing); }} />
    </CollapsibleSection>
  );
}
