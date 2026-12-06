// PATIENT-IMPORT-DESIGN §1-3: the template first, then the file previewed with what would be added, skipped and refused before
// anything is saved; «استيراد» sends the same file again, and the summary offers the report of every row not added.
import { useRef, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { Avatar } from "../../../design-system/Avatar.tsx";
import { Button } from "../../../design-system/Button.tsx";
import { DataTable, type Column } from "../../../design-system/display.tsx";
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
          <Button variant="secondary" data-testid="import-template" icon={<Download size={16} aria-hidden="true" />} onClick={() => void downloadTemplate(authFetch, t("patientImport.templateName"))}>{t("patientImport.template")}</Button>
          {(step.kind === "choose" || step.kind === "refused" || step.kind === "failed" || step.kind === "preview") && (
            <Button variant={step.kind === "preview" ? "ghost" : "primary"} data-testid="import-choose" icon={<FileSpreadsheet size={16} aria-hidden="true" />} onClick={() => input.current?.click()}>
              {step.kind === "preview" ? t("patientImport.another") : t("patientImport.choose")}
            </Button>
          )}
          <input ref={input} type="file" className="hidden" data-testid="import-file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = ""; }} />
        </div>

        {step.kind === "reading" && <p className="text-sm text-ink-muted" role="status">{t("patientImport.reading")}</p>}
        {step.kind === "importing" && <p className="text-sm text-ink-muted" role="status">{t("patientImport.importing")}</p>}
        {step.kind === "failed" && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger" role="alert" data-testid="import-failed">{t("patientImport.failed")}</p>}
        {step.kind === "refused" && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger" role="alert" data-testid="import-refused">{refusalText(step.refusal)}</p>}

        {step.kind === "preview" && (
          <Preview report={step.report} t={t} />
        )}
        {step.kind === "preview" && step.already !== null && (
          <p className="text-sm text-warning" data-testid="import-already-hint">{t("patientImport.alreadyHint").replace("{date}", date(step.already.importedAt))}</p>
        )}
        {step.kind === "preview" && step.report.counts.create === 0 && <p className="text-sm text-ink-muted">{t("patientImport.nothingToCreate")}</p>}

        {step.kind === "done" && (
          <div className="grid gap-3" data-testid="import-done">
            <p className="rounded-xl border border-success/20 bg-success-soft px-3 py-2 text-sm font-semibold text-success" role="status">{t("patientImport.done").replace("{id}", step.importId)}</p>
            <Counts values={[[t("patientImport.counts.created"), step.report.counts.create], [t("patientImport.counts.skippedDone"), step.report.counts.skipped], [t("patientImport.counts.errors"), step.report.counts.errors]]} />
            {(step.report.counts.skipped + step.report.counts.errors > 0 || step.report.create.some((c) => c.fileNumberNote !== null)) && (
              <Button variant="secondary" data-testid="import-report" onClick={() => downloadErrorReport(step.report, t, t("patientImport.reportName"))}>{t("patientImport.downloadReport")}</Button>
            )}
          </div>
        )}
        {step.kind === "already" && (
          <p className="rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber-ink" role="status" data-testid="import-already">
            {t("patientImport.already").replace("{date}", date(step.already.importedAt)).replace("{count}", String(step.already.created))}
          </p>
        )}
      </div>
    </Modal>
  );
}

const COUNT_TONES = ["border-success/20 bg-success-soft text-success", "border-amber/30 bg-amber-soft text-amber-ink", "border-danger/20 bg-danger-soft text-danger"];

function Counts({ values }: { values: [string, number][] }) {
  return (
    <dl className="grid grid-cols-3 gap-2 text-center" data-testid="import-counts">
      {values.map(([label, value], index) => (
        <div key={label} data-tone={value > 0 ? index : "plain"}
          className={`rounded-card border px-2 py-3 ${value > 0 ? COUNT_TONES[index] : "border-border bg-surface text-ink"}`}>
          <dt className="text-xs text-ink-muted">{label}</dt>
          <dd className="numeric font-heading text-2xl font-bold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface PreviewRow { row: number; name: string; note: string }

function Preview({ report, t }: { report: ImportReport; t: (key: TranslationKey) => string }) {
  return (
    <div className="grid gap-3" data-testid="import-preview">
      <Counts values={[[t("patientImport.counts.create"), report.counts.create], [t("patientImport.counts.skipped"), report.counts.skipped], [t("patientImport.counts.errors"), report.counts.errors]]} />
      {report.errors.length > 0 && (
        <Section title={t("patientImport.section.errors")} testId="import-errors" t={t}
          rows={report.errors.map((e) => ({ row: e.row, name: e.fullName, note: t(`patientImport.error.${e.reason}` as TranslationKey) }))} />
      )}
      {report.skipped.length > 0 && (
        <Section title={t("patientImport.section.skipped")} testId="import-skipped" t={t}
          rows={report.skipped.map((s) => ({ row: s.row, name: s.fullName, note: skipText(t, s) }))} />
      )}
      {report.create.length > 0 && (
        <Section title={t("patientImport.section.create")} testId="import-create" t={t}
          rows={report.create.slice(0, 20).map((c) => ({ row: c.row, name: c.fullName,
            note: c.fileNumber !== null ? t("patientImport.keptNumber").replace("{number}", String(c.fileNumber)) : c.fileNumberNote !== null ? noteText(t, c) : t("patientImport.newNumber") }))} />
      )}
    </div>
  );
}

function Section({ title, testId, rows, t }: { title: string; testId: string; rows: PreviewRow[]; t: (key: TranslationKey) => string }) {
  const columns: Column<PreviewRow>[] = [
    { key: "row", header: t("patientImport.column.row"), width: "6rem", render: (r) => <span className="numeric">{t("patientImport.row").replace("{row}", String(r.row))}</span> },
    { key: "name", header: t("patientImport.column.name"), render: (r) => (
      <span className="flex items-center gap-2"><Avatar name={r.name} src={null} size="sm" /><bdi className="font-semibold">{r.name}</bdi></span>
    ) },
    { key: "note", header: t("patientImport.column.note"), render: (r) => <span className="text-ink-muted">{r.note}</span> },
  ];
  return (
    <section data-testid={testId}>
      <h3 className="mb-1 font-heading text-sm font-bold text-ink">{title}</h3>
      <div className="max-h-60 overflow-y-auto rounded-xl border border-border">
        <DataTable banded columns={columns} rows={rows} rowKey={(r) => String(r.row)} caption={title} />
      </div>
    </section>
  );
}
