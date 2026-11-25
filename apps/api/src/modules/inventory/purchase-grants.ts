// INVENTORY-DESIGN §7, ruling §9 Q6: the owner or an admin grants a receptionist inventory.purchase, or withdraws it, through the grant
// layer attendance built; each change is a new row, the latest deciding, read by the guard on the receptionist's next request.
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { ok, refused, type InventoryCaller, type InventoryResult } from "./inventory-shared.ts";

const mayGrant = (caller: InventoryCaller) => caller.role === "OWNER" || caller.role === "ADMIN";

export async function purchaseGrants(caller: InventoryCaller): Promise<InventoryResult<{ membershipId: string; fullName: string; granted: boolean }[]>> {
  if (!mayGrant(caller)) return refused("NOT_FOUND", { resource: "membership" });
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const desk = await tx.membership.findMany({ where: { role: "RECEPTIONIST", status: "ACTIVE" }, select: { id: true, user: { select: { fullName: true } },
      capabilityGrants: { where: { capability: "inventory.purchase" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { withdrawn: true } } } });
    return ok(desk.map((m) => ({ membershipId: m.id, fullName: m.user.fullName, granted: m.capabilityGrants[0] !== undefined && !m.capabilityGrants[0].withdrawn })));
  });
}

export async function setPurchaseGrant(caller: InventoryCaller, membershipId: string, granted: boolean): Promise<InventoryResult<{ granted: boolean }>> {
  if (!mayGrant(caller)) return refused("NOT_FOUND", { resource: "membership" });
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const desk = await tx.membership.findFirst({ where: { id: membershipId, role: "RECEPTIONIST" }, select: { id: true } });
    if (desk === null) return refused("NOT_FOUND", { resource: "membership" });
    await tx.membershipCapabilityGrant.create({ data: injected({ membershipId, capability: "inventory.purchase", effect: "GRANT", withdrawn: !granted, setByUserId: caller.actor.userId }) });
    return ok({ granted });
  });
}
