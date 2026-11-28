// PATIENT-IMPORT-DESIGN §3-5: a patient file's rows read, checked and sorted into create, skip and error, with no I/O; the
// clinic's country, today's date, its existing phones and its taken file numbers are parameters.
import { normalisePhone, toLatinDigits } from "../../auth/phone.ts";
import { normaliseArabicName } from "../domain/normalise-arabic.ts";
import { looksLikeFormula } from "../../../common/spreadsheet-text.ts";

export const MAX_IMPORT_ROWS = 5000;
export const HEADERS = {
  name: "الاسم الكامل*",
  phone: "رقم الموبايل*",
  gender: "الجنس",
  birth: "تاريخ الميلاد أو العمر",
  fileNumber: "رقم الملف القديم",
  notes: "ملاحظات",
} as const;
export const EXAMPLE_ROW = ["محمد أحمد علي", "01012345678", "ذكر", "15/03/1985", "1024", "مثال، احذف هذا الصف"] as const;

type Column = keyof typeof HEADERS;
type Cell = string | number | boolean | Date | null | undefined;
export type RowError = "MISSING_NAME" | "NAME_LENGTH" | "MISSING_PHONE" | "INVALID_PHONE" | "INVALID_GENDER" | "INVALID_BIRTH" | "INVALID_FILE_NUMBER" | "NOTES_LENGTH" | "FORMULA_IN_NAME" | "FORMULA_IN_NOTES";
export type RowSkip = "EXISTING_PATIENT" | "REPEATED_ROW";
export type FileNumberNote = "FILE_NUMBER_TAKEN" | "FILE_NUMBER_REPEATED";

export interface ParsedRow {
  row: number;
  fullName: string;
  phoneE164: string;
  gender: "MALE" | "FEMALE" | null;
  dateOfBirth: string | null;
  dateOfBirthEstimated: boolean;
  oldFileNumber: number | null;
  notes: string | null;
}
export interface ToCreate extends ParsedRow { fileNumber: number | null; fileNumberNote: FileNumberNote | null; relationship: "SELF" | "OTHER" }
export interface Classified {
  create: ToCreate[];
  skipped: { row: number; fullName: string; reason: RowSkip; sameAsRow?: number }[];
  errors: { row: number; fullName: string; reason: RowError }[];
}
export type SheetRefusal = { refused: "EMPTY_FILE" | "MISSING_HEADERS"; missing?: string[] } | { refused: "TOO_MANY_ROWS"; rows: number };

const text = (cell: Cell): string => (cell === null || cell === undefined ? "" : cell instanceof Date ? cell.toISOString() : String(cell)).trim();
const blank = (cells: Cell[]) => cells.every((cell) => text(cell) === "");

export function readSheet(rows: Cell[][]): { refused: SheetRefusal } | { rows: { row: number; cells: Record<Column, Cell> }[] } {
  const headerIndex = rows.findIndex((cells) => !blank(cells));
  if (headerIndex === -1) return { refused: { refused: "EMPTY_FILE" } };
  const header = (rows[headerIndex] ?? []).map((cell) => text(cell));
  const position = {} as Record<Column, number>;
  const missing: string[] = [];
  for (const [column, title] of Object.entries(HEADERS) as [Column, string][]) {
    const at = header.findIndex((cell) => cell === title || cell === title.replace("*", "").trim());
    if (at === -1 && title.endsWith("*")) missing.push(title);
    position[column] = at;
  }
  if (missing.length > 0) return { refused: { refused: "MISSING_HEADERS", missing } };
  const body = rows.slice(headerIndex + 1).map((cells, i) => ({ row: headerIndex + i + 2, cells }))
    .filter(({ cells }) => !blank(cells) && !isExample(cells, position));
  if (body.length > MAX_IMPORT_ROWS) return { refused: { refused: "TOO_MANY_ROWS", rows: body.length } };
  return {
    rows: body.map(({ row, cells }) => ({
      row,
      cells: Object.fromEntries((Object.keys(HEADERS) as Column[]).map((column) => [column, position[column] === -1 ? null : cells[position[column]]])) as Record<Column, Cell>,
    })),
  };
}

function isExample(cells: Cell[], position: Record<Column, number>): boolean {
  return (Object.keys(HEADERS) as Column[]).every((column, i) => position[column] === -1 || text(cells[position[column]]) === EXAMPLE_ROW[i]);
}

export function parseRow(row: number, cells: Record<Column, Cell>, country: "EG" | "SA" | "AE", today: string): { ok: ParsedRow } | { error: RowError; fullName: string } {
  const fullName = text(cells.name);
  if (fullName === "") return { error: "MISSING_NAME", fullName };
  if ([...fullName].length < 2 || [...fullName].length > 200) return { error: "NAME_LENGTH", fullName };
  if (looksLikeFormula(fullName)) return { error: "FORMULA_IN_NAME", fullName };
  const typedPhone = text(cells.phone);
  if (typedPhone === "") return { error: "MISSING_PHONE", fullName };
  const phoneE164 = normalisePhone(typeof cells.phone === "number" ? `0${typedPhone}` : typedPhone, country) ?? normalisePhone(typedPhone, country);
  if (phoneE164 === null) return { error: "INVALID_PHONE", fullName };
  const gender = readGender(text(cells.gender));
  if (gender === undefined) return { error: "INVALID_GENDER", fullName };
  const dateOfBirth = readBirth(cells.birth, today);
  if (dateOfBirth === undefined) return { error: "INVALID_BIRTH", fullName };
  const oldFileNumber = readWhole(cells.fileNumber);
  if (oldFileNumber === undefined) return { error: "INVALID_FILE_NUMBER", fullName };
  const notes = text(cells.notes);
  if ([...notes].length > 2000) return { error: "NOTES_LENGTH", fullName };
  if (looksLikeFormula(notes)) return { error: "FORMULA_IN_NOTES", fullName };
  const dateOfBirthEstimated = dateOfBirth !== null && !(cells.birth instanceof Date) && /^\d{1,3}$/.test(toLatinDigits(text(cells.birth)));
  return { ok: { row, fullName, phoneE164, gender, dateOfBirth, dateOfBirthEstimated, oldFileNumber, notes: notes === "" ? null : String(cells.notes) } };
}

function readGender(value: string): "MALE" | "FEMALE" | null | undefined {
  const folded = value.toLowerCase().replace(/[أإآ]/g, "ا");
  if (folded === "") return null;
  if (["ذكر", "m", "male"].includes(folded)) return "MALE";
  if (["انثى", "انثي", "f", "female"].includes(folded)) return "FEMALE";
  return undefined;
}

function readWhole(cell: Cell): number | null | undefined {
  const value = toLatinDigits(text(cell));
  if (value === "") return null;
  if (!/^\d{1,9}$/.test(value)) return undefined;
  const number = Number(value);
  return number > 0 ? number : undefined;
}

const iso = (y: number, m: number, d: number): string | undefined => {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return undefined;
  return date.toISOString().slice(0, 10);
};

export function readBirth(cell: Cell, today: string): string | null | undefined {
  let found: string | undefined;
  if (cell instanceof Date) found = cell.toISOString().slice(0, 10);
  else {
    const value = toLatinDigits(text(cell));
    if (value === "") return null;
    const year = Number(today.slice(0, 4));
    let match: RegExpMatchArray | null;
    if (/^\d{1,3}$/.test(value)) found = Number(value) <= 120 ? `${year - Number(value)}-01-01` : undefined;
    else if ((match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value)) !== null) found = iso(Number(match[3]), Number(match[2]), Number(match[1]));
    else if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value)) !== null) found = iso(Number(match[1]), Number(match[2]), Number(match[3]));
  }
  if (found === undefined || found > today || found < "1900-01-01") return undefined;
  return found;
}

const personKey = (phoneE164: string, fullName: string) => `${phoneE164}|${normaliseArabicName(fullName.toLowerCase())}`;

export function classify(parsed: ({ ok: ParsedRow } | { error: RowError; fullName: string; row: number })[], existing: readonly { phoneE164: string; fullName: string }[], takenFileNumbers: ReadonlySet<number>): Classified {
  const result: Classified = { create: [], skipped: [], errors: [] };
  const known = new Set(existing.map((patient) => personKey(patient.phoneE164, patient.fullName)));
  const households = new Set(existing.map((patient) => patient.phoneE164));
  const seen = new Map<string, number>();
  const claimed = new Set<number>();
  for (const entry of parsed) {
    if ("error" in entry) { result.errors.push({ row: entry.row, fullName: entry.fullName, reason: entry.error }); continue; }
    const row = entry.ok;
    const key = personKey(row.phoneE164, row.fullName);
    if (known.has(key)) { result.skipped.push({ row: row.row, fullName: row.fullName, reason: "EXISTING_PATIENT" }); continue; }
    const earlier = seen.get(key);
    if (earlier !== undefined) { result.skipped.push({ row: row.row, fullName: row.fullName, reason: "REPEATED_ROW", sameAsRow: earlier }); continue; }
    seen.set(key, row.row);
    let fileNumber: number | null = null;
    let fileNumberNote: FileNumberNote | null = null;
    if (row.oldFileNumber !== null) {
      if (takenFileNumbers.has(row.oldFileNumber)) fileNumberNote = "FILE_NUMBER_TAKEN";
      else if (claimed.has(row.oldFileNumber)) fileNumberNote = "FILE_NUMBER_REPEATED";
      else { fileNumber = row.oldFileNumber; claimed.add(fileNumber); }
    }
    result.create.push({ ...row, fileNumber, fileNumberNote, relationship: households.has(row.phoneE164) ? "OTHER" : "SELF" });
    households.add(row.phoneE164);
  }
  return result;
}
