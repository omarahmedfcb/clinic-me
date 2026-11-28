// PATIENT-IMPORT-DESIGN §1-3: the template first, then the file previewed with what would be added, skipped and refused before
// anything is saved; «استيراد» sends the same file again, and the summary offers the report of every row not added.
import { useRef, useState } from "react";
import { Button } from "../../../design-system/Button.tsx";
import { Modal } from "../../../design-system/overlays.tsx";
import { useLocale } from "../../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../../i18n/strings.ts";
import { formatDate } from "../../../i18n/time.ts";
import {
  downloadErrorReport, downloadTemplate, noteText, previewImport, runImport, skipText,
  type AlreadyImported, type FileRefusal, type ImportReport,
} from "./patient-import-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type Step =
  | { kind: "choose" } | { kind: "reading" } | { kind: "failed" } | { kind: "refused"; refusal: FileRefusal }
  | { kind: "preview"; file: File; report: ImportReport; already: AlreadyImported | null } | { kind: "importing"; file: File; report: ImportReport }
  | { kind: "done"; report: ImportReport; importId: string } | { kind: "already"; already: AlreadyImported };

export function ImportPatientsDialog({ authFetch, onClose, onImported }: { authFetch: AuthFetch; onClose: () => void; onImported?: () => void }) {
  const { t, locale } = useLocale();
  const [step, setStep] = useState<Step>({ kind: "choose" });
  const input = useRef<HTMLInputElement>(null);
  const date = (iso: string) => formatDate(iso, locale);

  const choose = async (file: File | undefined) => {
    if (file === undefined) return;
    setStep({ kind: "reading" });
    try {
      const result = await previewImport(authFetch, file);
      setStep("refused" in result ? { kind: "refused", refusal: result } : { kind: "preview", file, report: result.preview, already: result.alreadyImported });
    } catch {
      setStep({ kind: "failed" });
    }
  };

  const confirm = async (file: File, report: ImportReport) => {
    setStep({ kind: "importing", file, report });
    try {
      const result = await runImport(authFetch, file);
      if ("refused" in result) setStep({ kind: "refused", refusal: result });
      else if ("alreadyImported" in result) setStep({ kind: "already", already: result.alreadyImported });
      else { setStep({ kind: "done", report: result.imported, importId: result.imported.importId }); onImported?.(); }
    } catch {
      setStep({ kind: "failed" });
    }
  };

  const refusalText = (refusal: FileRefusal) => {
    const text = t(`patientImport.refused.${refusal.refused}` as TranslationKey);
    if (refusal.refused === "MISSING_HEADERS") return text.replace("{columns}", refusal.missing.join("، "));
    if (refusal.refused === "TOO_MANY_ROWS") return text.replace("{rows}", String(refusal.rows));
    return text;
  };

  const footer = (() => {
    if (step.kind === "preview") {
      return (
        <>
          <Button variant="secondary" onClick={onClose}>{t("patientImport.close")}</Button>
          <Button data-testid="import-confirm" disabled={step.report.counts.create === 0} onClick={() => void confirm(step.file, step.report)}>{t("patientImport.import")}</Button>
        </>
      );
    }
    return <Button variant="secondary" data-testid="import-close" onClick={onClose}>{t("patientImport.close")}</Button>;
  })();

  return (
    <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title={t("patientImport.title")} description={t("patientImport.intro")} footer={footer}>
      <div className="grid gap-4" data-testid="import-dialog">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" data-testid="import-template" onClick={() => void downloadTemplate(authFetch, t("patientImport.templateName"))}>{t("patientImport.template")}</Button>
          {(step.kind === "choose" || step.kind === "refused" || step.kind === "failed" || step.kind === "preview") && (
            <Button variant={step.kind === "preview" ? "ghost" : "primary"} data-testid="import-choose" onClick={() => input.current?.click()}>
              {step.kind === "preview" ? t("patientImport.another") : t("patientImport.choose")}
            </Button>
          )}
          <input ref={input} type="file" className="hidden" data-testid="import-file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = ""; }} />
        </div>

        {step.kind === "reading" && <p className="text-sm text-ink-muted" role="status">{t("patientImport.reading")}</p>}
        {step.kind === "importing" && <p className="text-sm text-ink-muted" role="status">{t("patientImport.importing")}</p>}
        {step.kind === "failed" && <p className="text-sm text-danger" role="alert" data-testid="import-failed">{t("patientImport.failed")}</p>}
        {step.kind === "refused" && <p className="text-sm text-danger" role="alert" data-testid="import-refused">{refusalText(step.refusal)}</p>}

        {step.kind === "preview" && (
          <Preview report={step.report} t={t} />
        )}
        {step.kind === "preview" && step.already !== null && (
          <p className="text-sm text-warning" data-testid="import-already-hint">{t("patientImport.alreadyHint").replace("{date}", date(step.already.importedAt))}</p>
        )}
        {step.kind === "preview" && step.report.counts.create === 0 && <p className="text-sm text-ink-muted">{t("patientImport.nothingToCreate")}</p>}

        {step.kind === "done" && (
          <div className="grid gap-3" data-testid="import-done">
            <p className="text-sm text-success" role="status">{t("patientImport.done").replace("{id}", step.importId)}</p>
            <Counts values={[[t("patientImport.counts.created"), step.report.counts.create], [t("patientImport.counts.skippedDone"), step.report.counts.skipped], [t("patientImport.counts.errors"), step.report.counts.errors]]} />
            {(step.report.counts.skipped + step.report.counts.errors > 0 || step.report.create.some((c) => c.fileNumberNote !== null)) && (
              <Button variant="secondary" data-testid="import-report" onClick={() => downloadErrorReport(step.report, t, t("patientImport.reportName"))}>{t("patientImport.downloadReport")}</Button>
            )}
          </div>
        )}
        {step.kind === "already" && (
          <p className="text-sm text-warning" role="status" data-testid="import-already">
            {t("patientImport.already").replace("{date}", date(step.already.importedAt)).replace("{count}", String(step.already.created))}
          </p>
        )}
      </div>
    </Modal>
  );
}

function Counts({ values }: { values: [string, number][] }) {
  return (
    <dl className="grid grid-cols-3 gap-2 text-center" data-testid="import-counts">
      {values.map(([label, value]) => (
        <div key={label} className="rounded-lg border border-border p-2">
          <dt className="text-xs text-ink-muted">{label}</dt>
          <dd className="numeric text-lg font-semibold text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Preview({ report, t }: { report: ImportReport; t: (key: TranslationKey) => string }) {
  const row = (n: number) => t("patientImport.row").replace("{row}", String(n));
  return (
    <div className="grid gap-3" data-testid="import-preview">
      <Counts values={[[t("patientImport.counts.create"), report.counts.create], [t("patientImport.counts.skipped"), report.counts.skipped], [t("patientImport.counts.errors"), report.counts.errors]]} />
      {report.errors.length > 0 && (
        <Section title={t("patientImport.section.errors")} testId="import-errors">
          {report.errors.map((e) => <li key={e.row}><span className="numeric">{row(e.row)}</span> · <bdi>{e.fullName}</bdi> · {t(`patientImport.error.${e.reason}` as TranslationKey)}</li>)}
        </Section>
      )}
      {report.skipped.length > 0 && (
        <Section title={t("patientImport.section.skipped")} testId="import-skipped">
          {report.skipped.map((s) => <li key={s.row}><span className="numeric">{row(s.row)}</span> · <bdi>{s.fullName}</bdi> · {skipText(t, s)}</li>)}
        </Section>
      )}
      {report.create.length > 0 && (
        <Section title={t("patientImport.section.create")} testId="import-create">
          {report.create.slice(0, 20).map((c) => (
            <li key={c.row}>
              <span className="numeric">{row(c.row)}</span> · <bdi>{c.fullName}</bdi> ·{" "}
              {c.fileNumber !== null ? t("patientImport.keptNumber").replace("{number}", String(c.fileNumber)) : c.fileNumberNote !== null ? noteText(t, c) : t("patientImport.newNumber")}
            </li>
          ))}
        </Section>
      )}
    </div>
  );
}

function Section({ title, testId, children }: { title: string; testId: string; children: React.ReactNode }) {
  return (
    <section data-testid={testId}>
      <h3 className="mb-1 text-sm font-semibold text-ink">{title}</h3>
      <ul className="max-h-48 overflow-y-auto text-sm text-ink">{children}</ul>
    </section>
  );
}
