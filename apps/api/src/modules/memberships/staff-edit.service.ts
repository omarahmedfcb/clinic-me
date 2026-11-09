// «المستخدمون»: editing an account (the admin's) and «بياناتي» (your own). Split from staff.service.ts (#280), unchanged.
import { prisma } from "../../prisma/client.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { normalisePhone } from "../auth/phone.ts";
import { revokeAllForUser } from "../auth/refresh-tokens.ts";
import { pinSoleReceptionist } from "./human-support.ts";
import { ROW, toMember, type Row, type StaffCaller, type StaffMember, type StaffResult, type StaffRole } from "./staff.service.ts";

/**
 * Edits a staff account: the name, the phone number, the role. Any subset.
 *
 * **A doctor's phone only.** Their record is a `Doctor` row the Doctors tab owns; the phone is the
 * login, which is this screen's subject, so it alone is changed here.
 *
 * **The phone is the login, and it is the person's, not the clinic's.** `users` is not tenant-scoped,
 * so changing it here changes how that human signs in to every clinic they work at. That is correct —
 * it is one person with one number — and it is why a number already belonging to somebody else is
 * refused rather than merged: two people cannot share a login.
 */
export async function updateStaff(
  caller: StaffCaller,
  membershipId: string,
  input: { fullName?: string; phone?: string; role?: StaffRole },
  country: "EG" | "SA" | "AE",
): Promise<StaffResult<StaffMember>> {
  // Re-validated as E.164 against the clinic's country, exactly as creating an account is: a number
  // that was typed once correctly can be retyped wrongly.
  const phoneE164 = input.phone === undefined ? undefined : normalisePhone(input.phone, country);
  if (phoneE164 === null) return { ok: false, code: "INVALID_PHONE", params: {} };

  const row = await withTenant(caller.tenantId, caller.actor, (tx) =>
    tx.membership.findFirst({ where: { id: membershipId }, select: ROW }),
  );
  if (row === null) {
    return { ok: false, code: "NOT_FOUND", params: { resource: "membership" } };
  }
  // G3: every person is edited here except the bot, whose identity is its credential, not a name, number or role.
  if (row.role === "AI_AGENT") {
    return { ok: false, code: "NOT_EDITABLE_HERE", params: { name: row.user.fullName } };
  }

  // ACCOUNTS-DESIGN rule 5: a phone that is also this person's login at another clinic is not this clinic's to change.
  if (phoneE164 !== undefined && phoneE164 !== row.user.phoneE164) {
    const [{ shared }] = await withTenant(caller.tenantId, caller.actor, (tx) =>
      tx.$queryRaw<[{ shared: boolean }]>`SELECT person_shared_beyond_clinic(${row.user.id}::uuid) AS shared`,
    );
    if (shared) return { ok: false, code: "PHONE_SHARED", params: {} };
  }

  // Platform-wide: `users.phone_e164` is unique across every clinic, so the clash may be with
  // somebody this caller cannot see. The sentence says the number is taken and nothing about whom.
  if (phoneE164 !== undefined && phoneE164 !== row.user.phoneE164) {
    const taken = await prisma.user.findFirst({
      where: { phoneE164, id: { not: row.user.id } },
      select: { id: true },
    });
    if (taken !== null) return { ok: false, code: "DUPLICATE_PHONE", params: {} };
  }

  const changesRole = input.role !== undefined && input.role !== row.role;

  // **Who owns a clinic is not a users-list decision.** This is the bug that demoted the owner: the
  // dialog offered two roles, OWNER was neither, and the save sent one of them.
  if (changesRole && row.role === "OWNER") {
    return { ok: false, code: "OWNER_ROLE_FIXED", params: {} };
  }

  // The founder's ruling, and the other half of self-suspension: a person who demotes themselves
  // loses the screen that would undo it.
  if (changesRole && row.user.id === caller.actor.userId) {
    return { ok: false, code: "SELF_ROLE_CHANGE", params: {} };
  }

  // Release D: a doctor record stays on a DOCTOR, ADMIN or OWNER membership, so a doctor becomes an admin and keeps it,
  // and nobody with one becomes reception. The trigger refuses it too; this is the sentence.
  if (changesRole && row.doctor !== null && input.role === "RECEPTIONIST") {
    return { ok: false, code: "MEMBERSHIP_CANNOT_PRACTISE", params: {} };
  }

  // The same rule suspension has, through the other door. The trigger refuses this too; the point
  // of checking here is that the screen gets a sentence instead of a failed write.
  const losesAdmin =
    input.role !== undefined &&
    (row.role === "OWNER" || row.role === "ADMIN") &&
    input.role !== "ADMIN" &&
    row.status === "ACTIVE";
  if (losesAdmin) {
    const others = await withTenant(caller.tenantId, caller.actor, (tx) =>
      tx.membership.count({
        where: { id: { not: membershipId }, status: "ACTIVE", role: { in: ["ADMIN", "OWNER"] } },
      }),
    );
    if (others === 0) return { ok: false, code: "LAST_ADMIN", params: {} };
  }

  if (input.fullName !== undefined || phoneE164 !== undefined) {
    // Through `withTenant`, which binds the actor `users_audit` requires. `users` is not
    // tenant-scoped, so the extension passes this through — the binding is why it goes this way.
    await withTenant(caller.tenantId, caller.actor, (tx) =>
      tx.user.update({
        where: { id: row.user.id },
        data: {
          ...(input.fullName === undefined ? {} : { fullName: input.fullName }),
          ...(phoneE164 === undefined ? {} : { phoneE164 }),
        },
      }),
    );
  }

  // **A changed phone number is a changed login.** Same reasoning as the role: the sessions that
  // exist were issued against the old identity, and the holder should sign in with the new one.
  if (phoneE164 !== undefined && phoneE164 !== row.user.phoneE164) {
    await revokeAllForUser(row.user.id, "phone changed");
  }

  const updated = await withTenant(caller.tenantId, caller.actor, async (tx) => {
    // The role goes through the tenant client, because a membership is the clinic's record. The
    // database refuses a change that would leave the clinic with no active administrator.
    if (changesRole && input.role !== undefined) {
      if (input.role === "RECEPTIONIST") await pinSoleReceptionist(tx, caller.tenantId);
      await tx.membership.update({ where: { id: membershipId }, data: { role: input.role } });
    }
    return tx.membership.findFirstOrThrow({ where: { id: membershipId }, select: ROW });
  });

  // **A changed role ends that person's sessions.** Their access token still carries the old role
  // until it expires, and `MembershipFreshnessInterceptor` is what turns the next request into a
  // 401 — but the refresh family has to go too, or the next refresh mints the old capabilities again.
  if (changesRole) await revokeAllForUser(row.user.id, "role changed");

  return { ok: true, value: toMember(updated as Row) };
}

/**
 * «بياناتي» — your own name and phone number, whatever your role. Ruled 2026-09-13.
 *
 * **The membership comes from the token, never from a path**, so there is nothing to scope: this
 * cannot reach another person's row. That is why it needs no `users.manage` — a receptionist
 * correcting the spelling of her own name has no authority over anybody else's account.
 *
 * **Not `updateStaff` with a different caller.** That one refuses a doctor outright, because the
 * Doctors tab owns a doctor's *record*; it does not own their name. And it takes a role, which this
 * deliberately cannot: nobody promotes themselves, and the screen does not offer it.
 */
export async function updateMyDetails(
  caller: StaffCaller,
  membershipId: string,
  input: { fullName?: string; phone?: string },
  country: "EG" | "SA" | "AE",
): Promise<StaffResult<StaffMember>> {
  const phoneE164 = input.phone === undefined ? undefined : normalisePhone(input.phone, country);
  if (phoneE164 === null) return { ok: false, code: "INVALID_PHONE", params: {} };

  const row = await withTenant(caller.tenantId, caller.actor, (tx) =>
    tx.membership.findFirst({ where: { id: membershipId }, select: ROW }),
  );
  if (row === null) {
    return { ok: false, code: "NOT_FOUND", params: { resource: "membership" } };
  }
  // The token said this membership; the token also said who the caller is. If those disagree the
  // claim is not about the caller, and "not found" is the answer a path cannot be probed with.
  if (row.user.id !== caller.actor.userId) {
    return { ok: false, code: "NOT_FOUND", params: { resource: "membership" } };
  }

  if (phoneE164 !== undefined && phoneE164 !== row.user.phoneE164) {
    const taken = await prisma.user.findFirst({
      where: { phoneE164, id: { not: row.user.id } },
      select: { id: true },
    });
    if (taken !== null) return { ok: false, code: "DUPLICATE_PHONE", params: {} };
  }

  if (input.fullName !== undefined || phoneE164 !== undefined) {
    await withTenant(caller.tenantId, caller.actor, (tx) =>
      tx.user.update({
        where: { id: row.user.id },
        data: {
          ...(input.fullName === undefined ? {} : { fullName: input.fullName }),
          ...(phoneE164 === undefined ? {} : { phoneE164 }),
        },
      }),
    );
  }

  // The phone is the login. Changing your own ends your own sessions, which is the honest
  // consequence rather than a surprise at the next refresh.
  if (phoneE164 !== undefined && phoneE164 !== row.user.phoneE164) {
    await revokeAllForUser(row.user.id, "phone changed");
  }

  const updated = await withTenant(caller.tenantId, caller.actor, (tx) =>
    tx.membership.findFirstOrThrow({ where: { id: membershipId }, select: ROW }),
  );
  return { ok: true, value: toMember(updated as Row) };
}
