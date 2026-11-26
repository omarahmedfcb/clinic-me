// LOCAL-ARCHIVE-DESIGN §12: one dialog, from the yes-or-cancel question above the clinic's size through the first-time steps to the save;
// it closes the moment the record is saved and keeps any failure inside itself. A re-chosen folder reconnects by id and hash.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { refusalText } from "../platform/refusal-text.ts";
import { chooseRoot, clinicFolder, keptRoot, readSidecars, writeFile } from "./archive-disk.ts";
import { reconnectFolder, recordEntry, registerDevice } from "./archive-api.ts";
import { ArchiveLimits } from "./ArchiveLimits.tsx";
import type { DirHandleLike } from "./file-system.ts";
import type { useArchive } from "./useArchive.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type Step = "confirm" | "setup" | "name" | "saving" | "error" | null;

export function LargeFileFlow({ file, category, visitId, patientId, authFetch, archive, onFinished, now = new Date() }: {
  file: File | null; category: string; visitId: string | null; patientId: string; authFetch: AuthFetch; archive: ReturnType<typeof useArchive>;
  onFinished: (message: string | null) => void; now?: Date;
}) {
  const { t } = useLocale();
  const { fs, clinic, view } = archive;
  const [step, setStep] = useState<Step>(null);
  const [root, setRoot] = useState<DirHandleLike | null>(null);
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setError(null); setBusy(false); setStep(file === null ? null : "confirm"); }, [file]);
  if (file === null || view === null) return null;
  const megabytes = Math.round(view.thresholdBytes / (1024 * 1024));

  const close = (message: string | null) => { setStep(null); onFinished(message); };
  const fail = (text: string) => { setError(text); setStep("error"); };
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await work(); } catch { fail(t("archive.failed")); } finally { setBusy(false); }
  };

  async function write(into: DirHandleLike): Promise<void> {
    setStep("saving");
    const id = crypto.randomUUID();
    const written = await writeFile(await clinicFolder(into, clinic.tenantId, clinic.name), file!, { id, tenantId: clinic.tenantId, day: clinicToday(now) });
    const saved = await recordEntry(authFetch, patientId, { id, ...(visitId === null ? {} : { visitId }), category, ...written });
    if (saved.ok) close(t("archive.saved"));
    else fail(refusalText(t, saved.code, saved.params));
  }

  const yes = () => attempt(async () => {
    if (!fs.supported) return fail(t("archive.unsupported"));
    const kept = await keptRoot(fs, true);
    if (kept !== null && view.device !== null) return write(kept);
    setRoot(kept);
    setStep(kept === null ? "setup" : "name");
  });

  const choose = () => attempt(async () => {
    const picked = await chooseRoot(fs);
    if (picked === null) return setError(t("archive.permissionDenied"));
    setRoot(picked);
    const sidecars = await readSidecars(await clinicFolder(picked, clinic.tenantId, clinic.name), clinic.tenantId);
    const back = sidecars.length === 0 ? null : await reconnectFolder(authFetch, sidecars);
    if (view.device !== null || (back?.ok === true && back.value.reconnected > 0)) return write(picked);
    setStep("name");
  });

  const name = () => attempt(async () => {
    const made = await registerDevice(authFetch, label.trim());
    if (!made.ok) return setError(refusalText(t, made.code, made.params));
    await write(root!);
  });

  const cancel = <Button variant="secondary" disabled={busy} onClick={() => close(null)} data-testid="archive-cancel">{t("archive.cancel")}</Button>;
  const footer = step === "confirm" ? <>{cancel}<Button loading={busy} onClick={() => void yes()} data-testid="archive-yes">{t("archive.yes")}</Button></>
    : step === "setup" ? <>{cancel}<Button loading={busy} onClick={() => void choose()} data-testid="archive-choose-folder">{t("archive.chooseFolder")}</Button></>
    : step === "name" ? <>{cancel}<Button loading={busy} disabled={label.trim() === ""} onClick={() => void name()} data-testid="archive-save-device">{t("archive.saveDevice")}</Button></>
    : step === "saving" ? <Button loading disabled data-testid="archive-saving">{t("archive.saving")}</Button>
    : <Button variant="secondary" onClick={() => close(null)} data-testid="archive-close">{t("common.close")}</Button>;

  return (
    <Modal open={step !== null} onOpenChange={(open) => { if (!open && step !== "saving") close(null); }} title={t("archive.confirmTitle")} footer={footer}>
      <div className="flex flex-col gap-3" data-testid="archive-dialog">
        {step === "confirm" ? <p className="leading-relaxed text-ink-muted">{`${t("archive.confirmMessage").replace("{size}", String(megabytes))} ${t("archive.confirmZip")}`}</p> : null}
        {step === "setup" || step === "name" ? (
          <div className="flex flex-col gap-3" data-testid="archive-first-time">
            <p className="text-sm">{t("archive.firstTime")}</p>
            <ArchiveLimits />
            {step === "setup" ? <p className="text-xs text-ink-muted">{t("archive.chooseFolderHint")} {t("archive.allowEveryVisit")}</p>
              : <TextInput label={t("archive.deviceName")} hint={t("archive.deviceNameHint")} required maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} data-testid="archive-device-name" />}
          </div>
        ) : null}
        {step === "saving" ? <p className="text-sm text-ink-muted">{t("archive.saving")}</p> : null}
        {error === null ? null : <p role="alert" className="text-sm text-danger" data-testid="archive-save-error">{error}</p>}
      </div>
    </Modal>
  );
}
