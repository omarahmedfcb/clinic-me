// ATTENDANCE-DESIGN v2 §2: a staff member's link. The token is 256 random bits and only its SHA-256 is stored; the first device's key
// binds it, any other is refused; every refusal is recorded through record_staff_link_refusal(), as the system actor.
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../../prisma/client.ts";
import { type ActorContext, withTenant } from "../../prisma/with-tenant.ts";
import type { StaffLinkRefusalReason } from "../../generated/prisma/enums.ts";
import { systemActor } from "../audit/system-actor.ts";
import { refused, type AttendanceResult } from "./attendance-shared.ts";

export const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
export const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");
export const newToken = (): string => randomBytes(32).toString("base64url");

export interface Facts { ip: string; userAgent: string }
export interface Link { linkId: string; tenantId: string; staffMemberId: string; actor: ActorContext }

export async function recordLinkRefusal(tenantId: string | null, staffMemberId: string | null, reason: StaffLinkRefusalReason, facts: Facts): Promise<void> {
  await prisma.$executeRaw`SELECT record_staff_link_refusal(${tenantId}::uuid, ${staffMemberId}::uuid, ${reason}::"StaffLinkRefusalReason", ${facts.ip}, ${facts.userAgent})`;
}

export async function staffActor(facts: Facts): Promise<ActorContext> {
  return { ...(await systemActor()), ip: facts.ip.slice(0, 64), userAgent: facts.userAgent.slice(0, 300) };
}

export async function resolveLink(token: string, deviceKey: string | undefined, facts: Facts, now: Date): Promise<AttendanceResult<Link>> {
  if (!TOKEN_SHAPE.test(token)) {
    await recordLinkRefusal(null, null, "UNKNOWN_TOKEN", facts);
    return refused("STAFF_LINK_INVALID");
  }
  const [row] = await prisma.$queryRaw<{ link_id: string; tenant_id: string; staff_member_id: string; device_hash: string | null; revoked: boolean }[]>`
    SELECT link_id, tenant_id, staff_member_id, device_hash, revoked FROM resolve_staff_link(${sha256(token)})`;
  if (row === undefined) {
    await recordLinkRefusal(null, null, "UNKNOWN_TOKEN", facts);
    return refused("STAFF_LINK_INVALID");
  }
  if (row.revoked) {
    await recordLinkRefusal(row.tenant_id, row.staff_member_id, "REVOKED", facts);
    return refused("STAFF_LINK_INVALID");
  }
  const device = deviceKey !== undefined && TOKEN_SHAPE.test(deviceKey) ? sha256(deviceKey) : null;
  if (device === null || (row.device_hash !== null && row.device_hash !== device)) {
    await recordLinkRefusal(row.tenant_id, row.staff_member_id, "OTHER_DEVICE", facts);
    return refused("STAFF_LINK_OTHER_DEVICE");
  }
  const actor = await staffActor(facts);
  const outcome = await withTenant(row.tenant_id, actor, async (tx) => {
    const staff = await tx.staffMember.findFirst({ where: { id: row.staff_member_id }, select: { active: true } });
    if (staff === null || !staff.active) return "INACTIVE" as const;
    if (row.device_hash !== null) return "BOUND" as const;
    const bound = await tx.staffLink.updateMany({ where: { id: row.link_id, deviceHash: null }, data: { deviceHash: device, boundAt: now } });
    if (bound.count === 1) return "BOUND" as const;
    const again = await tx.staffLink.findFirstOrThrow({ where: { id: row.link_id }, select: { deviceHash: true } });
    return again.deviceHash === device ? ("BOUND" as const) : ("OTHER_DEVICE" as const);
  });
  if (outcome !== "BOUND") {
    await recordLinkRefusal(row.tenant_id, row.staff_member_id, outcome, facts);
    return refused(outcome === "INACTIVE" ? "STAFF_LINK_INVALID" : "STAFF_LINK_OTHER_DEVICE");
  }
  return { ok: true, value: { linkId: row.link_id, tenantId: row.tenant_id, staffMemberId: row.staff_member_id, actor } };
}
