// LOCAL-ARCHIVE-DESIGN §3-5, §12: a patient's device attachments for the doctor, with the device holding each, whether it is this one
// and whether the caller may still remove it; the record written after the bytes are on disk; removal; and the desk's metadata line.
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { checkRemovable, removalRefusal, withRemovable } from "../attachments/attachment-removal.ts";
import { visitScope } from "../clinical/visit-scope.ts";
import type { CreateEntryDto } from "./archive.dto.ts";
import { guardedArchive, ok, refused, type ArchiveCaller, type ArchiveResult } from "./archive-shared.ts";
import { deviceOf, touch } from "./devices.ts";

const ENTRY = {
  id: true, visitId: true, category: true, fileName: true, folderName: true, path: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true,
  uploadedByUserId: true, deviceId: true, device: { select: { label: true } },
} as const;

export async function listEntries(caller: ArchiveCaller, patientId: string, keyHash: string | null, now: Date) {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const patient = await tx.patient.findFirst({ where: { id: patientId }, select: { id: true } });
    if (patient === null) return refused("NOT_FOUND", { resource: "patient" });
    const [tenant, device, rows] = await Promise.all([
      tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { localArchiveThresholdBytes: true } }),
      deviceOf(tx, keyHash),
      tx.archiveEntry.findMany({ where: { patientId, removedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: ENTRY }),
    ]);
    await touch(tx, device, now);
    const marked = await withRemovable(tx, rows, caller.actor.userId);
    return ok({
      thresholdBytes: tenant.localArchiveThresholdBytes,
      device: device === null ? null : { id: device.id, label: device.label },
      entries: marked.map(({ device: holder, deviceId, uploadedByUserId, sizeBytes, createdAt, ...row }) => ({
        ...row, sizeBytes: Number(sizeBytes), createdAt: createdAt.toISOString(), deviceLabel: holder.label,
        onThisDevice: device !== null && device.id === deviceId, mine: uploadedByUserId === caller.actor.userId,
      })),
    });
  });
}

export async function createEntry(caller: ArchiveCaller, patientId: string, keyHash: string | null, input: CreateEntryDto) {
  return guardedArchive(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    const device = await deviceOf(tx, keyHash);
    if (device === null) return refused("NOT_FOUND", { resource: "archiveDevice" });
    const patient = await tx.patient.findFirst({ where: { id: patientId }, select: { id: true } });
    if (patient === null) return refused("NOT_FOUND", { resource: "patient" });
    const visit = input.visitId === undefined ? null : await tx.visit.findFirst({ where: { id: input.visitId, patientId, ...visitScope({ actor: { userId: caller.actor.userId } }) }, select: { id: true } });
    if (input.visitId !== undefined && visit === null) return refused("VISIT_MISMATCH");
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { localArchiveThresholdBytes: true } });
    if (input.sizeBytes <= tenant.localArchiveThresholdBytes) return refused("INVALID_FIELD");
    const made = await tx.archiveEntry.create({ data: injected({
      id: input.id, patientId, visitId: input.visitId ?? null, membershipId: caller.membershipId, uploadedByUserId: caller.actor.userId, deviceId: device.id,
      category: input.category, fileName: input.fileName, folderName: input.folderName, path: input.path, mimeType: input.mimeType,
      sizeBytes: BigInt(input.sizeBytes), sha256: input.sha256, createdAt: new Date(), removedAt: null, removedByUserId: null }), select: { id: true } });
    return ok(made);
  }));
}

export async function removeEntry(caller: ArchiveCaller, entryId: string, now: Date): Promise<ArchiveResult<{ id: string }>> {
  try {
    return await withTenant(caller.tenantId, caller.actor, async (tx) => {
      const row = await tx.archiveEntry.findFirst({ where: { id: entryId }, select: { visitId: true, uploadedByUserId: true, removedAt: true } });
      const refusal = await checkRemovable(tx, row, caller.actor.userId, "archiveEntry");
      if (refusal !== null) return refusal;
      await tx.archiveEntry.update({ where: { id: entryId }, data: { removedAt: now, removedByUserId: caller.actor.userId } });
      return ok({ id: entryId });
    });
  } catch (error) {
    const known = removalRefusal(error);
    if (known !== null) return known;
    throw error;
  }
}

export async function summariseEntries(caller: ArchiveCaller, patientId: string) {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const patient = await tx.patient.findFirst({ where: { id: patientId }, select: { id: true } });
    if (patient === null) return refused("NOT_FOUND", { resource: "patient" });
    const rows = await tx.archiveEntry.findMany({ where: { patientId, removedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { category: true, createdAt: true, device: { select: { label: true } } } });
    return ok({ count: rows.length, studies: rows.map((row) => ({ category: row.category, createdAt: row.createdAt.toISOString(), deviceLabel: row.device.label })) });
  });
}
