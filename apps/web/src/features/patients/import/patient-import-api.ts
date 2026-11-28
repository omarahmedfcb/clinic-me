// PATIENT-IMPORT-DESIGN: the template downloaded, a file previewed then imported, and the rows not created saved as a CSV
// with a byte-order mark, so Excel opens the Arabic as written.
import type { TranslationKey } from "../../../i18n/strings.ts";
import { spreadsheetText } from "../../../lib/spreadsheet-text.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type RowError = "MISSING_NAME" | "NAME_LENGTH" | "MISSING_PHONE" | "INVALID_PHONE" | "INVALID_GENDER" | "INVALID_BIRTH" | "INVALID_FILE_NUMBER" | "NOTES_LENGTH" | "FORMULA_IN_NAME" | "FORMULA_IN_NOTES";
export type RowSkip = "EXISTING_PATIENT" | "REPEATED_ROW";
export type FileNumberNote = "FILE_NUMBER_TAKEN" | "FILE_NUMBER_REPEATED";
export type FileRefusal =
  | { refused: "EMPTY_FILE" | "FILE_TOO_LARGE" | "UNREADABLE_FILE" }
  | { refused: "MISSING_HEADERS"; missing: string[] }
  | { refused: "TOO_MANY_ROWS"; rows: number };
export interface ImportReport {
  counts: { create: number; skipped: number; errors: number };
  create: { row: number; fullName: string; fileNumber: number | null; oldFileNumber: number | null; fileNumberNote: FileNumberNote | null }[];
  skipped: { row: number; fullName: string; reason: RowSkip; sameAsRow?: number }[];
  errors: { row: number; fullName: string; reason: RowError }[];
}
export interface AlreadyImported { importId: string; importedAt: string; created: number; skipped: number; errors: number }
export type PreviewResult = FileRefusal | { preview: ImportReport; alreadyImported: AlreadyImported | null };
export type ImportResult = FileRefusal | { imported: ImportReport & { importId: string } } | { alreadyImported: AlreadyImported };

const form = (file: File) => {
  const body = new FormData();
  body.append("file", file, file.name);
  return body;
};
const read = async <T>(response: Response): Promise<T> => {
  if (!response.ok) throw new Error(`POST import -> ${response.status}`);
  return (await response.json()) as T;
};

export const previewImport = async (authFetch: AuthFetch, file: File) =>
  read<PreviewResult>(await authFetch("/api/patients/import/preview", { method: "POST", body: form(file) }));
export const runImport = async (authFetch: AuthFetch, file: File) =>
  read<ImportResult>(await authFetch("/api/patients/import", { method: "POST", body: form(file) }));

function save(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export async function downloadTemplate(authFetch: AuthFetch, name: string): Promise<void> {
  const response = await authFetch("/api/patients/import/template");
  if (!response.ok) throw new Error(`GET template -> ${response.status}`);
  save(await response.blob(), name);
}

const cell = (value: string | number) => {
  const text = typeof value === "string" ? spreadsheetText(value) : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const skipText = (t: (key: TranslationKey) => string, s: ImportReport["skipped"][number]) =>
  t(`patientImport.skip.${s.reason}` as TranslationKey).replace("{row}", String(s.sameAsRow ?? ""));
export const noteText = (t: (key: TranslationKey) => string, c: ImportReport["create"][number]) =>
  t(`patientImport.note.${c.fileNumberNote}` as TranslationKey).replace("{old}", String(c.oldFileNumber ?? ""));

export function errorReportCsv(report: ImportReport, t: (key: TranslationKey) => string): string {
  const body: (string | number)[][] = [
    ...report.errors.map((e) => [e.row, e.fullName, t("patientImport.outcome.error"), t(`patientImport.error.${e.reason}` as TranslationKey)]),
    ...report.skipped.map((s) => [s.row, s.fullName, t("patientImport.outcome.skipped"), skipText(t, s)]),
    ...report.create.filter((c) => c.fileNumberNote !== null).map((c) => [c.row, c.fullName, t("patientImport.outcome.createdNewNumber"), noteText(t, c)]),
  ].sort((a, b) => Number(a[0]) - Number(b[0]));
  const header = [t("patientImport.report.row"), t("patientImport.report.name"), t("patientImport.report.outcome"), t("patientImport.report.reason")];
  return `﻿${[header, ...body].map((line) => line.map(cell).join(",")).join("\r\n")}\r\n`;
}

export function downloadErrorReport(report: ImportReport, t: Parameters<typeof errorReportCsv>[1], name: string): void {
  save(new Blob([errorReportCsv(report, t)], { type: "text/csv;charset=utf-8" }), name);
}
