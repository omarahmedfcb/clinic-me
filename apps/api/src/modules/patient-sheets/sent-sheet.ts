// CHARTS-DESIGN §17.1, §17.3: what a sent sheet's link opens: the stored content exactly as sent, under the clinic's letterhead read now.
// Nothing else of the visit is read, so nothing else can be shown.
import { createHash } from "node:crypto";
import { withTenant } from "../../prisma/with-tenant.ts";
import { systemActor } from "../audit/system-actor.ts";
import type { StorageProvider } from "../attachments/storage/storage-provider.ts";
import { loadPrintIdentity, type PrintIdentity } from "../visit-documents/print-identity.ts";
import type { SheetKind } from "./sheet-kinds.ts";

export type PublicSentSheet = Omit<PrintIdentity, "timezone"> & { kind: SheetKind; content: Record<string, unknown> };

export async function loadSentSheet(tenantId: string, sheetSendId: string, storage: StorageProvider): Promise<PublicSentSheet | null> {
  const actor = await systemActor();
  const send = await withTenant(tenantId, actor, (tx) =>
    tx.patientSheetSend.findFirst({ where: { id: sheetSendId }, select: { kind: true, content: true, doctorId: true } }));
  if (send === null) return null;
  const { timezone: _timezone, ...identity } = await loadPrintIdentity(tenantId, actor, send.doctorId, storage);
  return { ...identity, kind: send.kind as SheetKind, content: send.content as Record<string, unknown> };
}

export const sheetHash = (sheet: PublicSentSheet): string => createHash("sha256").update(JSON.stringify(sheet)).digest("hex");
