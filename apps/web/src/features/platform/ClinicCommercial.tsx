// G1c: the commercial model on one clinic's file (G1a) — the package, the allowed doctor count with its history, the add-on,
// the caps and the city. The package and the add-on are read, never set: they follow the doctor and branch limits.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { TextInput, Textarea } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadDoctorLimit, setDoctorLimit, type DoctorLimitView } from "./clinic-file-api.ts";
import { loadClientFile, saveClientFile, type ClientFile } from "./platform-api.ts";
import { refusalText } from "./refusal-text.ts";

const wholeOrNull = (typed: string): number | null => (typed.trim() === "" ? null : Number.parseInt(typed.replace(/[^\d]/g, ""), 10));

export function ClinicCommercial({ tenantId }: { tenantId: string }) {
  const { t, locale } = useLocale();
  const [view, setView] = useState<DoctorLimitView | null>(null);
  const [file, setFile] = useState<ClientFile | null>(null);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const day = new Intl.DateTimeFormat(intlLocale(locale), { year: "numeric", month: "short", day: "numeric" });

  const refresh = useCallback(async () => {
    try {
      const [next, loaded] = await Promise.all([loadDoctorLimit(tenantId), loadClientFile(tenantId)]);
      setView(next);
      setFile(loaded);
      setLimit(String(next.maxDoctors));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [tenantId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (failed) return <p role="alert" className="text-sm text-danger" data-testid="commercial-failed">{t("platform.loadFailed")}</p>;
  if (view === null || file === null) return <Spinner />;
  const wanted = Number.parseInt(limit, 10);

  async function run(write: () => Promise<{ ok: true } | { ok: false; code: string; params: Record<string, unknown> }>): Promise<void> {
    setBusy(true);
    setRefusal(null);
    const result = await write();
    setBusy(false);
    if (!result.ok) {
      setRefusal(refusalText(t, result.code, result.params));
      return;
    }
    setReason("");
    await refresh();
  }

  return (
    <Card title={t("console.file.commercial")} subtitle={t("console.file.package").replace("{n}", String(view.package))}>
      <div className="space-y-4" data-testid="clinic-commercial">
        <p className="text-sm text-ink-muted" data-testid="commercial-summary">
          {t("console.file.doctorsSummary").replace("{active}", String(view.activeDoctors)).replace("{limit}", String(view.maxDoctors))}
          {" · "}
          {t(file.multiBranchAddon ? "console.file.addonOn" : "console.file.addonOff")}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput label={t("console.file.newDoctorLimit")} numeric inputMode="numeric" value={limit} data-testid="doctor-limit-input" onChange={(e) => setLimit(e.target.value)} />
          <Textarea label={t("console.limits.reason")} rows={2} value={reason} data-testid="doctor-limit-reason" onChange={(e) => setReason(e.target.value)} />
        </div>
        {Number.isInteger(wanted) && wanted < view.activeDoctors && (
          <p className="text-sm text-warning" data-testid="doctor-limit-lowering">{t("console.file.loweringDoctors").replace("{active}", String(view.activeDoctors))}</p>
        )}
        {refusal !== null && <p role="alert" className="text-sm text-danger" data-testid="commercial-refusal">{refusal}</p>}
        <Button size="sm" loading={busy} disabled={!Number.isInteger(wanted) || wanted < 1 || reason.trim() === ""} data-testid="doctor-limit-save" onClick={() => void run(() => setDoctorLimit(tenantId, { maxDoctors: wanted, reason }))}>
          {t("console.limits.save")}
        </Button>

        <div className="grid gap-3 sm:grid-cols-3">
          <TextInput label={t("console.file.city")} defaultValue={file.city ?? ""} data-testid="file-city" onBlur={(e) => void run(() => saveClientFile(tenantId, { city: e.target.value.trim() === "" ? null : e.target.value }))} />
          <TextInput label={t("console.file.storageCap")} numeric inputMode="numeric" defaultValue={file.storageCapMb === null ? "" : String(file.storageCapMb)} data-testid="file-storage-cap" onBlur={(e) => void run(() => saveClientFile(tenantId, { storageCapMb: wholeOrNull(e.target.value) }))} />
          <TextInput label={t("console.file.scribeCap")} numeric inputMode="numeric" defaultValue={file.aiScribeHoursCap === null ? "" : String(file.aiScribeHoursCap)} data-testid="file-scribe-cap" onBlur={(e) => void run(() => saveClientFile(tenantId, { aiScribeHoursCap: wholeOrNull(e.target.value) }))} />
        </div>
        <p className="text-xs text-ink-subtle">{t("console.file.capsNotMetered")}</p>

        <div>
          <h4 className="mb-1 text-sm font-semibold text-ink">{t("console.limits.history")}</h4>
          {view.history.length === 0 ? (
            <p className="text-sm text-ink-subtle">{t("console.limits.noHistory")}</p>
          ) : (
            <ul className="space-y-1 text-sm" data-testid="doctor-limit-history">
              {view.history.map((change) => (
                <li key={change.id}>
                  <span className="numeric">{day.format(new Date(change.changedAt))}</span>{" · "}
                  <span className="numeric">{change.previousLimit} → {change.newLimit}</span>{" · "}
                  {change.changedByName}{" · "}
                  <span className="text-ink-muted">{change.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
