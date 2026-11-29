// LOCAL-ARCHIVE-DESIGN §12: the one attachments list, cloud and device together by date. A device attachment is tagged «على هذا الجهاز»
// or «على جهاز: <label>»; every row has «استعراض», and «إزالة» only while its uploader may still remove it from an open visit.
import type { ReactNode } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
import { formatBytes, type DeviceEntry } from "../archive/archive-api.ts";
import type { VisitAttachment } from "./visit-api.ts";

export type CloudItem = VisitAttachment & { removable?: boolean };
export type Item = { source: "cloud"; row: CloudItem } | { source: "device"; row: DeviceEntry };

export function mergeAttachments(cloud: CloudItem[], device: DeviceEntry[]): Item[] {
  const items: Item[] = [...cloud.map((row) => ({ source: "cloud" as const, row })), ...device.map((row) => ({ source: "device" as const, row }))];
  return items.sort((a, b) => (a.row.createdAt < b.row.createdAt ? 1 : a.row.createdAt > b.row.createdAt ? -1 : 0));
}

export function AttachmentList({ items, onView, onRemove, empty }: { items: Item[]; onView: (item: Item) => void; onRemove?: (item: Item) => void; empty: ReactNode }) {
  const { t, locale } = useLocale();
  if (items.length === 0) return typeof empty === "string" ? <p className="text-sm text-ink-subtle">{empty}</p> : <>{empty}</>;
  return (
    <ul className="flex flex-col gap-2" data-testid="attachment-list">
      {items.map((item) => {
        const { row } = item;
        const tag = item.source === "device" ? (item.row.onThisDevice ? t("archive.onThisDevice") : t("archive.onDevice").replace("{label}", item.row.deviceLabel)) : null;
        return (
          <li key={`${item.source}-${row.id}`} data-testid={`attachment-${row.id}`} className="flex items-center justify-between gap-3 rounded border border-border p-2">
            <div className="flex min-w-0 flex-col">
              <span className="break-all text-sm text-ink">{row.fileName}</span>
              <span className="text-xs text-ink-subtle">
                {t(`attachments.category.${row.category}` as TranslationKey)}
                <span className="numeric ms-2">{formatDate(row.createdAt, locale, NUMERIC_DATE)}</span>
                <span className="numeric ms-2">{formatBytes(row.sizeBytes)}</span>
                {item.source === "cloud" && item.row.archivedAt !== null ? <span className="ms-2 text-warning">{t("visit.attachments.archived")}</span> : null}
                {tag === null ? null : <span className="ms-2 rounded border border-border px-1 text-ink-muted" data-testid="attachment-device-tag">{tag}</span>}
              </span>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button size="sm" variant="secondary" onClick={() => onView(item)} data-testid={`view-${row.id}`}>{t("attachments.view")}</Button>
              {onRemove !== undefined && row.removable === true ? (
                <Button size="sm" variant="secondary" onClick={() => onRemove(item)} data-testid={`remove-${row.id}`}>{t("attachments.remove")}</Button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
