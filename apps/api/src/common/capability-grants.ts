// ATTENDANCE-DESIGN §7 (approved, §9 Q6): the only per-membership overrides that exist, read fresh on every request through
// membership_capability_overrides(). The database's CHECK and role trigger hold the same whitelist; the client is imported on first use.
import type { MembershipRole } from "../generated/prisma/enums.ts";
import type { Capability, PermissionLevel } from "./permissions.ts";

export type GrantEffect = "GRANT" | "REVOKE";
export interface Grantable { role: MembershipRole; capability: Capability; effect: GrantEffect; setBy: readonly MembershipRole[] }

export const GRANTABLE: readonly Grantable[] = [
  { role: "ADMIN", capability: "salaries.pay", effect: "REVOKE", setBy: ["OWNER"] },
  { role: "RECEPTIONIST", capability: "inventory.purchase", effect: "GRANT", setBy: ["OWNER", "ADMIN"] },
];

export const grantableFor = (role: MembershipRole, capability: Capability): Grantable | undefined =>
  GRANTABLE.find((entry) => entry.role === role && entry.capability === capability);

export function withOverride(level: PermissionLevel, effect: GrantEffect | undefined): PermissionLevel {
  if (effect === "REVOKE") return "none";
  if (effect === "GRANT") return "full";
  return level;
}

export async function overridesFor(userId: string, membershipId: string): Promise<Map<string, GrantEffect>> {
  const { prisma } = await import("../prisma/client.ts");
  const rows = await prisma.$queryRaw<{ capability: string; effect: GrantEffect }[]>`
    SELECT capability, effect::text AS effect FROM membership_capability_overrides(${userId}::uuid, ${membershipId}::uuid)`;
  return new Map(rows.map((row) => [row.capability, row.effect]));
}
