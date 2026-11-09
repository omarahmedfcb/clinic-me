// «المستخدمون»: suspension and the password reset. Split from staff.service.ts (#280), unchanged.
import { withTenant } from "../../prisma/with-tenant.ts";
import { hashPassword } from "../auth/password.ts";
import { revokeAllForUser } from "../auth/refresh-tokens.ts";
import { generateTemporaryPassword, ROW, toMember, type Row, type StaffCaller, type StaffMember, type StaffResult } from "./staff.service.ts";

/**
 * Suspends or reactivates. **Never deletes** — `CLAUDE.md`, and a staff row is the actor on every
 * audit line that person ever wrote, so deleting one takes a foreign key with it.
 */
export async function setStaffStatus(
  caller: StaffCaller,
  membershipId: string,
  status: "ACTIVE" | "SUSPENDED",
): Promise<StaffResult<StaffMember>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const row = await tx.membership.findFirst({ where: { id: membershipId }, select: ROW });
    if (row === null) {
      return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "membership" as const } };
    }

    // **Nobody suspends themselves.** An admin who does it is locked out of the screen that would
    // undo it, and the database refuses this too — the trigger is what makes it true of a direct
    // UPDATE; this is what makes it a sentence rather than a 500.
    if (status === "SUSPENDED" && row.user.id === caller.actor.userId) {
      return { ok: false as const, code: "SELF_SUSPEND" as const, params: {} };
    }

    // **A clinic cannot suspend its way out of having an administrator.** The next person to need
    // an admin action would have nobody to ask and no screen to fix it from.
    if (status === "SUSPENDED" && (row.role === "ADMIN" || row.role === "OWNER")) {
      const others = await tx.membership.count({
        where: { id: { not: membershipId }, status: "ACTIVE", role: { in: ["ADMIN", "OWNER"] } },
      });
      if (others === 0) return { ok: false as const, code: "LAST_ADMIN" as const, params: {} };
    }

    await tx.membership.update({ where: { id: membershipId }, data: { status } });
    // Suspension takes effect now, not at the next login: the refresh family goes, and the
    // freshness interceptor turns the suspended holder's next request into a 401.
    if (status === "SUSPENDED") await revokeAllForUser(row.user.id, "membership suspended");
    const updated = await tx.membership.findFirstOrThrow({ where: { id: membershipId }, select: ROW });
    return { ok: true as const, value: toMember(updated as Row) };
  });
}

/**
 * Issues a new temporary password and forces a change at next login.
 *
 * The plaintext is returned here and nowhere else: it is hashed on the way in, so no later request
 * can read it back and no log line can carry it.
 */
export async function resetStaffPassword(
  caller: StaffCaller,
  membershipId: string,
): Promise<StaffResult<{ temporaryPassword: string }>> {
  const row = await withTenant(caller.tenantId, caller.actor, (tx) =>
    tx.membership.findFirst({ where: { id: membershipId }, select: { userId: true, role: true, user: { select: { fullName: true } } } }),
  );
  if (row === null) {
    return { ok: false, code: "NOT_FOUND", params: { resource: "membership" } };
  }
  // The bot has no password: a reset would set must-change-password on its user, which refuses every request it makes.
  if (row.role === "AI_AGENT") {
    return { ok: false, code: "NOT_EDITABLE_HERE", params: { name: row.user.fullName } };
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  await withTenant(caller.tenantId, caller.actor, (tx) =>
    tx.user.update({
      where: { id: row.userId },
      data: { passwordHash, mustChangePassword: true },
    }),
  );

  return { ok: true, value: { temporaryPassword } };
}
