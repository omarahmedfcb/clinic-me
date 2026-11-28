// PATIENT-IMPORT-DESIGN §3-6: preview reads and sorts a file and writes nothing; import does the same under a per-clinic lock and
// writes every patient in one transaction with the import's id, or answers a file already imported with its first summary.
import { createHash } from "node:crypto";
import { readSheet as readXlsx } from "read-excel-file/node";
import { uuidv7 } from "uuidv7";
import { injected } from "../../../prisma/injected.ts";
import { withTenant, type TransactionClient } from "../../../prisma/with-tenant.ts";
import { latinSearchKey } from "../domain/transliterate.ts";
import type { CallerContext } from "../patients.service.ts";
import { classify, parseRow, readSheet, type Classified, type SheetRefusal } from "./import-rows.ts";

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const IMPORT_TIMEOUT_MS = 120_000;

export interface ImportFile { fileName: string; bytes: Buffer }
export type FileRefusal = SheetRefusal | { refused: "FILE_TOO_LARGE" } | { refused: "UNREADABLE_FILE" };
export interface ImportReport {
  counts: { create: number; skipped: number; errors: number };
  create: { row: number; fullName: string; fileNumber: number | null; oldFileNumber: number | null; fileNumberNote: string | null }[];
  skipped: Classified["skipped"];
  errors: Classified["errors"];
}
export type PreviewResult = FileRefusal | { preview: ImportReport; alreadyImported: AlreadyImported | null };
export interface AlreadyImported { importId: string; importedAt: string; created: number; skipped: number; errors: number }
export type ImportResult = FileRefusal | { imported: ImportReport & { importId: string } } | { alreadyImported: AlreadyImported };

const report = (classified: Classified): ImportReport => ({
  counts: { create: classified.create.length, skipped: classified.skipped.length, errors: classified.errors.length },
  create: classified.create.map((row) => ({ row: row.row, fullName: row.fullName, fileNumber: row.fileNumber, oldFileNumber: row.oldFileNumber, fileNumberNote: row.fileNumberNote })),
  skipped: classified.skipped,
  errors: classified.errors,
});

type SheetRows = Parameters<typeof readSheet>[0];
type Rows = { row: number; cells: Parameters<typeof parseRow>[1] }[];
type Read = { refused: FileRefusal } | { sha256: string; rows: Rows };

async function readFile(file: ImportFile): Promise<Read> {
  if (file.bytes.length > MAX_IMPORT_BYTES) return { refused: { refused: "FILE_TOO_LARGE" } };
  let raw: SheetRows;
  try {
    raw = (await readXlsx(file.bytes)) as unknown as SheetRows;
  } catch {
    return { refused: { refused: "UNREADABLE_FILE" } };
  }
  const sheet = readSheet(raw);
  if ("refused" in sheet) return { refused: sheet.refused };
  return { sha256: createHash("sha256").update(file.bytes).digest("hex"), rows: sheet.rows };
}

async function classifyIn(tx: TransactionClient, tenantId: string, rows: Rows): Promise<Classified> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { country: true, timezone: true } });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tenant.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const parsed = rows.map(({ row, cells }) => ({ row, ...parseRow(row, cells, tenant.country as "EG" | "SA" | "AE", today) }));
  const phones = [...new Set(parsed.flatMap((entry) => ("ok" in entry ? [entry.ok.phoneE164] : [])))];
  const numbers = [...new Set(parsed.flatMap((entry) => ("ok" in entry && entry.ok.oldFileNumber !== null ? [entry.ok.oldFileNumber] : [])))];
  const existing = await tx.patient.findMany({ where: { phoneE164: { in: phones } }, select: { phoneE164: true, fullNameAr: true } });
  const taken = await tx.patient.findMany({ where: { fileNumber: { in: numbers } }, select: { fileNumber: true } });
  return classify(parsed, existing.map((p) => ({ phoneE164: p.phoneE164, fullName: p.fullNameAr })), new Set(taken.map((p) => p.fileNumber)));
}

async function earlier(tx: TransactionClient, sha256: string): Promise<AlreadyImported | null> {
  const found = await tx.patientImport.findFirst({ where: { fileSha256: sha256 } });
  return found === null ? null : { importId: found.id, importedAt: found.createdAt.toISOString(), created: found.createdCount, skipped: found.skippedCount, errors: found.errorCount };
}

export async function previewImport(ctx: CallerContext, file: ImportFile): Promise<PreviewResult> {
  const read = await readFile(file);
  if ("refused" in read) return read.refused;
  return withTenant(ctx.tenantId, ctx.actor, async (tx) => ({ preview: report(await classifyIn(tx, ctx.tenantId, read.rows)), alreadyImported: await earlier(tx, read.sha256) }));
}

export async function runImport(ctx: CallerContext, file: ImportFile): Promise<ImportResult> {
  const read = await readFile(file);
  if ("refused" in read) return read.refused;
  return withTenant(ctx.tenantId, ctx.actor, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('patient-import:' || ${ctx.tenantId}))`;
    const before = await earlier(tx, read.sha256);
    if (before !== null) return { alreadyImported: before };
    const classified = await classifyIn(tx, ctx.tenantId, read.rows);
    const importId = uuidv7();
    await tx.patientImport.create({ data: injected({ id: importId, fileSha256: read.sha256, fileName: file.fileName.slice(0, 255) || "patients.xlsx",
      createdCount: classified.create.length, skippedCount: classified.skipped.length, errorCount: classified.errors.length, importedByUserId: ctx.actor.userId }) });
    await writePatients(tx, ctx.tenantId, importId, classified.create);
    return { imported: { ...report(classified), importId } };
  }, { timeoutMs: IMPORT_TIMEOUT_MS });
}

async function writePatients(tx: TransactionClient, tenantId: string, importId: string, rows: Classified["create"]): Promise<void> {
  if (rows.length === 0) return;
  const kept = rows.flatMap((row) => (row.fileNumber === null ? [] : [row.fileNumber]));
  if (kept.length > 0) {
    await tx.$executeRaw`UPDATE tenants SET next_patient_file_number = GREATEST(next_patient_file_number, ${Math.max(...kept) + 1}) WHERE id = ${tenantId}::uuid`;
  }
  const phones = [...new Set(rows.map((row) => row.phoneE164))];
  await tx.contact.createMany({ data: phones.map((phoneE164) => injected({ id: uuidv7(), phoneE164 })), skipDuplicates: true });
  const contacts = new Map((await tx.contact.findMany({ where: { phoneE164: { in: phones } }, select: { id: true, phoneE164: true } })).map((c) => [c.phoneE164, c.id]));
  await tx.patient.createMany({
    data: rows.map((row) => injected({
      id: uuidv7(),
      contactId: contacts.get(row.phoneE164) ?? null,
      ...(row.fileNumber === null ? {} : { fileNumber: row.fileNumber }),
      fullNameAr: row.fullName,
      fullNameEn: null,
      nameSearchLatin: latinSearchKey(row.fullName, null),
      phoneE164: row.phoneE164,
      gender: row.gender,
      dateOfBirth: row.dateOfBirth === null ? null : new Date(`${row.dateOfBirth}T00:00:00.000Z`),
      dateOfBirthEstimated: row.dateOfBirthEstimated,
      notes: row.notes,
      relationshipToContact: row.relationship,
      status: "ACTIVE",
      importId,
    })),
  });
}
