// G2c: a message's files, each with a download. The bytes sit behind a bearer token, so they are fetched and handed to the
// browser to save; never shown inline.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";

export interface ListedFile {
  id: string;
  fileName: string;
  sizeBytes: number;
}

export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function MessageFiles<F extends ListedFile>({ files, download, testIdPrefix = "message-file" }: { files: F[]; download: (file: F) => Promise<Blob | null>; testIdPrefix?: string }) {
  const { t } = useLocale();
  const [failed, setFailed] = useState<string | null>(null);
  if (files.length === 0) return null;

  async function fetchOne(file: F): Promise<void> {
    setFailed(null);
    const blob = await download(file);
    if (blob === null) setFailed(file.id);
    else saveBlob(blob, file.fileName);
  }

  return (
    <ul className="mt-2 flex flex-col gap-1">
      {files.map((file) => (
        <li key={file.id} className="flex flex-wrap items-center gap-2 text-sm">
          <span dir="auto">{file.fileName}</span>
          <span className="numeric text-xs text-ink-muted">{Math.max(1, Math.round(file.sizeBytes / 1024))} KB</span>
          <Button size="sm" variant="ghost" onClick={() => void fetchOne(file)} data-testid={`${testIdPrefix}-${file.id}`}>{t("teamThreads.download")}</Button>
          {failed === file.id && <span role="alert" className="text-xs text-danger">{t("teamThreads.downloadFailed")}</span>}
        </li>
      ))}
    </ul>
  );
}
