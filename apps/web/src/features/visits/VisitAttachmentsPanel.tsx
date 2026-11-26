// A past visit's attachments in the patient's history (LOCAL-ARCHIVE-DESIGN §12): cloud and device together, each opened with
// «استعراض» in the viewer rather than downloaded; nothing is removed here, since a completed visit's attachments stay.
import { useState } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";
import { keptRoot } from "../archive/archive-disk.ts";
import { AttachmentViewer, type Viewing } from "../archive/AttachmentViewer.tsx";
import type { FileSystemAccess } from "../archive/file-system.ts";
import { reconnectFromViewer } from "../archive/reconnect.ts";
import { useArchive, type Clinic } from "../archive/useArchive.ts";
import { AttachmentList, mergeAttachments, type Item } from "./AttachmentList.tsx";
import type { VisitDetail } from "./visit-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function VisitAttachmentsPanel({ authFetch, visit, fs, clinic }: { authFetch: AuthFetch; visit: VisitDetail; fs?: FileSystemAccess; clinic?: Clinic }) {
  const { t } = useLocale();
  const archive = useArchive(authFetch, visit.patientId, fs, clinic);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const items = mergeAttachments(visit.attachments, (archive.view?.entries ?? []).filter((entry) => entry.visitId === visit.id));

  async function view(item: Item): Promise<void> {
    if (item.source === "cloud") return setViewing({ source: "cloud", id: item.row.id, fileName: item.row.fileName, mimeType: item.row.mimeType });
    const root = item.row.onThisDevice ? await keptRoot(archive.fs, true) : null;
    setViewing({ source: "device", entry: item.row, root, clinic: archive.clinic });
  }

  return (
    <div className="border-t border-border pt-3">
      <h5 className="mb-2 text-xs font-semibold text-ink-muted">{t("visit.attachments")}</h5>
      <AttachmentList items={items} empty={t("visit.attachments.none")} onView={(item) => void view(item)} />
      <AttachmentViewer viewing={viewing} authFetch={authFetch} onClose={() => setViewing(null)}
        onReconnect={archive.fs.supported ? (entry) => reconnectFromViewer(archive, authFetch, t, entry, setViewing) : undefined} />
    </div>
  );
}
