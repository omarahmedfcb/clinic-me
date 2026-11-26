// LOCAL-ARCHIVE-DESIGN §2-3, §10.5: registering and naming this browser as a device, the reconnection that moves a device to a new key
// after its site data was cleared, matched by each sidecar's id and SHA-256, and the devices list for clinic settings, never a file.
import { injected } from "../../prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../prisma/with-tenant.ts";
import { guardedArchive, ok, refused, type ArchiveCaller, type ArchiveResult } from "./archive-shared.ts";

export interface DeviceView { id: string; label: string }
const live = (keyHash: string) => ({ keyHash, retiredAt: null });

export const deviceOf = (tx: TransactionClient, keyHash: string | null) =>
  keyHash === null ? Promise.resolve(null) : tx.archiveDevice.findFirst({ where: live(keyHash), select: { id: true, label: true, lastSeenAt: true } });

export async function touch(tx: TransactionClient, device: { id: string; lastSeenAt: Date } | null, now: Date): Promise<void> {
  if (device !== null && now.getTime() - device.lastSeenAt.getTime() > 60 * 60 * 1000) await tx.archiveDevice.update({ where: { id: device.id }, data: { lastSeenAt: now } });
}

export async function registerDevice(caller: ArchiveCaller, keyHash: string | null, label: string): Promise<ArchiveResult<DeviceView>> {
  if (keyHash === null) return refused("INVALID_FIELD");
  return guardedArchive(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    const existing = await deviceOf(tx, keyHash);
    if (existing !== null) return ok({ id: existing.id, label: existing.label });
    const made = await tx.archiveDevice.create({ data: injected({ keyHash, label, createdByMembershipId: caller.membershipId, retiredAt: null }), select: { id: true, label: true } });
    return ok(made);
  }));
}

export async function renameDevice(caller: ArchiveCaller, keyHash: string | null, label: string): Promise<ArchiveResult<DeviceView>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const device = await deviceOf(tx, keyHash);
    if (device === null) return refused("NOT_FOUND", { resource: "archiveDevice" });
    return ok(await tx.archiveDevice.update({ where: { id: device.id }, data: { label }, select: { id: true, label: true } }));
  });
}

export async function reconnect(caller: ArchiveCaller, keyHash: string | null, sidecars: { id: string; sha256: string }[], now: Date): Promise<ArchiveResult<{ reconnected: number; label: string | null }>> {
  if (keyHash === null) return refused("INVALID_FIELD");
  const wanted = new Map(sidecars.map((s) => [s.id, s.sha256]));
  return guardedArchive(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    const found = await tx.archiveEntry.findMany({ where: { id: { in: [...wanted.keys()] }, removedAt: null, device: { retiredAt: null } }, select: { id: true, sha256: true, deviceId: true } });
    const matched = found.filter((entry) => wanted.get(entry.id) === entry.sha256);
    const devices = [...new Set(matched.map((entry) => entry.deviceId))];
    if (devices.length === 0) return ok({ reconnected: 0, label: null as string | null });
    if (devices.length > 1) return refused("ARCHIVE_SEVERAL_DEVICES");
    const target = await tx.archiveDevice.findUniqueOrThrow({ where: { id: devices[0]! }, select: { id: true, label: true, keyHash: true } });
    if (target.keyHash !== keyHash) {
      const current = await tx.archiveDevice.findFirst({ where: live(keyHash), select: { id: true, _count: { select: { entries: true } } } });
      if (current !== null && current._count.entries > 0) return refused("ARCHIVE_DEVICE_IN_USE");
      if (current !== null) await tx.archiveDevice.update({ where: { id: current.id }, data: { retiredAt: now } });
      await tx.archiveDevice.update({ where: { id: target.id }, data: { keyHash, lastSeenAt: now } });
    }
    return ok({ reconnected: matched.length, label: target.label });
  }));
}

export async function listDevices(caller: ArchiveCaller) {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const rows = await tx.archiveDevice.findMany({ orderBy: [{ retiredAt: { sort: "desc", nulls: "first" } }, { lastSeenAt: "desc" }],
      select: { id: true, label: true, lastSeenAt: true, retiredAt: true, _count: { select: { entries: { where: { removedAt: null } } } } } });
    return rows.map((row) => ({ id: row.id, label: row.label, entryCount: row._count.entries, lastSeenAt: row.lastSeenAt.toISOString(), retired: row.retiredAt !== null }));
  });
}
