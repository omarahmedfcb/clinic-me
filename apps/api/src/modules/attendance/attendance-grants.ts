// ATTENDANCE-DESIGN §7: the owner revokes an admin's salaries.pay, or restores it; each change is a new row, the latest deciding. The
// database refuses any other pair, and this refuses any setter but the owner, before either.
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { ok, refused, type AttendanceCaller, type AttendanceResult } from "./attendance-shared.ts";

export async function salaryRevocations(caller: AttendanceCaller): Promise<AttendanceResult<{ membershipId: string; fullName: string; revoked: boolean }[]>> {
  if (caller.role !== "OWNER") return refused("OWNER_ONLY");
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const admins = await tx.membership.findMany({ where: { role: "ADMIN", status: "ACTIVE" }, select: { id: true, user: { select: { fullName: true } },
      capabilityGrants: { where: { capability: "salaries.pay" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { withdrawn: true } } } });
    return ok(admins.map((admin) => ({ membershipId: admin.id, fullName: admin.user.fullName, revoked: admin.capabilityGrants[0] !== undefined && !admin.capabilityGrants[0].withdrawn })));
  });
}

export async function setSalaryRevocation(caller: AttendanceCaller, membershipId: string, revoked: boolean): Promise<AttendanceResult<{ revoked: boolean }>> {
  if (caller.role !== "OWNER") return refused("OWNER_ONLY");
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const admin = await tx.membership.findFirst({ where: { id: membershipId, role: "ADMIN" }, select: { id: true } });
    if (admin === null) return refused("NOT_FOUND", { resource: "membership" });
    await tx.membershipCapabilityGrant.create({ data: injected({ membershipId, capability: "salaries.pay", effect: "REVOKE", withdrawn: !revoked, setByUserId: caller.actor.userId }) });
    return ok({ revoked });
  });
}
