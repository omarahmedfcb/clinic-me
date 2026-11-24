// ATTENDANCE-DESIGN v2 §2-3, §10.2: the admin issues a staff member's link (the old one revoked, the new token shown once), sends it on
// WhatsApp once its template is approved, clears an enrolled face, and reads the face and selfies, admin and owner only.
import { uuidv7 } from "uuidv7";
import { readBranchWhere } from "../../common/branch-read.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { StorageProvider } from "../attachments/storage/storage-provider.ts";
import { heldTemplateName } from "../whatsapp/held-templates.ts";
import { guarded, ok, outOfReach, refused, type AttendanceCaller, type AttendanceResult } from "./attendance-shared.ts";
import { newToken, sha256 } from "./staff-link.ts";

export async function issueLink(caller: AttendanceCaller, staffMemberId: string, now: Date): Promise<AttendanceResult<{ token: string; path: string }>> {
  return guarded(() => withTenant(caller.tenantId, caller.actor, async (tx) => {
    const staff = await tx.staffMember.findFirst({ where: { id: staffMemberId }, select: { id: true, branchId: true, active: true } });
    const out = await outOfReach(tx, caller, "staff_members", staff, "staffMember");
    if (out !== null || staff === null) return out ?? refused("NOT_FOUND", { resource: "staffMember" });
    if (!staff.active) return refused("ALREADY_IN_THAT_STATE");
    await tx.staffLink.updateMany({ where: { staffMemberId, revokedAt: null }, data: { revokedAt: now } });
    const token = newToken();
    await tx.staffLink.create({ data: injected({ id: uuidv7(), staffMemberId, tokenHash: sha256(token), issuedByUserId: caller.actor.userId }) });
    return ok({ token, path: `/w/${token}` });
  }));
}

export async function sendLink(caller: AttendanceCaller, staffMemberId: string): Promise<AttendanceResult<{ state: "HELD_TEMPLATE" | "NOT_BUILT" }>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const staff = await tx.staffMember.findFirst({ where: { id: staffMemberId }, select: { id: true, branchId: true } });
    const out = await outOfReach(tx, caller, "staff_members", staff, "staffMember");
    if (out !== null) return out;
    return ok({ state: heldTemplateName("STAFF_LINK") === null ? ("HELD_TEMPLATE" as const) : ("NOT_BUILT" as const) });
  });
}

export async function clearFace(caller: AttendanceCaller, staffMemberId: string): Promise<AttendanceResult<{ cleared: true }>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const staff = await tx.staffMember.findFirst({ where: { id: staffMemberId }, select: { id: true, branchId: true } });
    const out = await outOfReach(tx, caller, "staff_members", staff, "staffMember");
    if (out !== null) return out;
    await tx.staffMember.update({ where: { id: staffMemberId }, data: { faceDescriptor: [], facePhotoKey: null, enrolledAt: null } });
    return ok({ cleared: true as const });
  });
}

export async function readPhoto(caller: AttendanceCaller, target: { staffMemberId: string } | { sessionId: string; end: "in" | "out" }, storage: StorageProvider): Promise<Buffer | null> {
  const key = await withTenant(caller.tenantId, caller.actor, async (tx) => {
    if ("staffMemberId" in target) {
      return (await tx.staffMember.findFirst({ where: { id: target.staffMemberId, ...readBranchWhere("createdAt") }, select: { facePhotoKey: true } }))?.facePhotoKey ?? null;
    }
    const session = await tx.attendanceSession.findFirst({ where: { id: target.sessionId, ...readBranchWhere("createdAt") }, select: { inSelfieKey: true, outSelfieKey: true } });
    return (target.end === "in" ? session?.inSelfieKey : session?.outSelfieKey) ?? null;
  });
  if (key === null) return null;
  try {
    return await storage.get(key);
  } catch {
    return null;
  }
}
