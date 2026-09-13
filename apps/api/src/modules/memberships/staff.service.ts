// «المستخدمون» — who has an account in this clinic. Phase 5, PR 10.
// Accounts and access, never employment: nothing here records a shift worked or a salary paid.

import { randomBytes, randomUUID } from "node:crypto";
import type { MembershipRole } from "../../generated/prisma/enums.ts";
import type { RefusalParams } from "../../common/refusals.ts";
import { prisma } from "../../prisma/client.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";
import { hashPassword } from "../auth/password.ts";
import { normalisePhone } from "../auth/phone.ts";

export interface StaffCaller {
  tenantId: string;
  actor: ActorContext;
}

export type StaffRefusalReason =
  | "NOT_FOUND"
  | "ALREADY_A_MEMBER"
  | "INVALID_PHONE"
  | "LAST_ADMIN"
  | "SELF_SUSPEND";

export type StaffResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: StaffRefusalReason; params: RefusalParams };

/** The two roles this screen creates. A doctor's account is made by the Doctors tab, with a `Doctor` row. */
export const STAFF_ROLES = ["RECEPTIONIST", "ADMIN"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export interface StaffMember {
  membershipId: string;
  userId: string;
  fullName: string;
  phoneE164: string;
  role: MembershipRole;
  status: string;
  lastLoginAt: string | null;
  /** True while a temporary password is outstanding — the account cannot do anything else yet. */
  mustChangePassword: boolean;
  /**
   * Doctors are listed so the answer to "who has an account here" is complete, and are not editable
   * here: their record is a `Doctor` row the Doctors tab owns, and a second place to edit one is a
   * second place for its rules to be forgotten.
   */
  editableHere: boolean;
  /** Set for a doctor, so the screen can link across rather than duplicate the form. */
  doctorId: string | null;
}

const ROW = {
  id: true,
  role: true,
  status: true,
  user: {
    select: { id: true, fullName: true, phoneE164: true, lastLoginAt: true, mustChangePassword: true },
  },
  doctor: { select: { id: true } },
} as const;

type Row = {
  id: string;
  role: MembershipRole;
  status: string;
  user: {
    id: string;
    fullName: string;
    phoneE164: string;
    lastLoginAt: Date | null;
    mustChangePassword: boolean;
  };
  doctor: { id: string } | null;
};

const toMember = (row: Row): StaffMember => ({
  membershipId: row.id,
  userId: row.user.id,
  fullName: row.user.fullName,
  phoneE164: row.user.phoneE164,
  role: row.role,
  status: row.status,
  lastLoginAt: row.user.lastLoginAt?.toISOString() ?? null,
  mustChangePassword: row.user.mustChangePassword,
  editableHere: row.doctor === null,
  doctorId: row.doctor?.id ?? null,
});

/** Everyone with a membership here, suspended accounts included: the screen has to reactivate one. */
export async function listStaff(caller: StaffCaller): Promise<StaffMember[]> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const rows = await tx.membership.findMany({ select: ROW, orderBy: { createdAt: "asc" } });
    return rows.map((row) => toMember(row as Row));
  });
}

/**
 * A temporary password: 12 characters from an unambiguous alphabet, read aloud once and hashed.
 *
 * No `l`, `1`, `O` or `0`. An admin reads this over a desk to somebody who then types it, and a
 * character pair nobody can tell apart turns a password reset into a support call.
 */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

export function generateTemporaryPassword(): string {
  const bytes = randomBytes(12);
  // Rejection-free modulo bias is irrelevant here — the alphabet is 56 long and this is a
  // short-lived credential the holder must replace before doing anything at all.
  return [...bytes].map((byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

/**
 * Creates a staff account, or attaches an existing person to this clinic.
 *
 * **A person can already exist**: a doctor working at two clinics is the case the membership table
 * was built for, and the same is true of a receptionist moving between them. So a phone number that
 * is already a user is not an error — it becomes a second membership, with its own role and status.
 * What is refused is a second membership *in this clinic*, which is the "one role per clinic" rule.
 */
export async function createStaff(
  caller: StaffCaller,
  input: { fullName: string; phone: string; role: StaffRole },
  country: "EG" | "SA" | "AE",
): Promise<StaffResult<{ member: StaffMember; temporaryPassword: string }>> {
  const phoneE164 = normalisePhone(input.phone, country);
  if (phoneE164 === null) {
    return { ok: false, code: "INVALID_PHONE", params: {} };
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  // `users` is not tenant-scoped — it is a person, not a clinic's record of one — so the lookup and
  // the create go through the base client, and only the membership is written inside the tenant.
  const existing = await prisma.user.findFirst({ where: { phoneE164 }, select: { id: true } });

  if (existing !== null) {
    const clash = await withTenant(caller.tenantId, caller.actor, (tx) =>
      tx.membership.findFirst({ where: { userId: existing.id }, select: { id: true } }),
    );
    if (clash !== null) {
      return { ok: false, code: "ALREADY_A_MEMBER", params: { name: input.fullName } };
    }
  }

  const userId =
    existing?.id ??
    (
      await prisma.user.create({
        data: {
          id: randomUUID(),
          phoneE164,
          fullName: input.fullName,
          passwordHash,
          status: "ACTIVE",
          mustChangePassword: true,
        },
        select: { id: true },
      })
    ).id;

  // An existing person keeps their own password: issuing one for an account they already use would
  // lock them out of the clinic they are already working in.
  const member = await withTenant(caller.tenantId, caller.actor, async (tx) => {
    const membershipId = randomUUID();
    await tx.membership.create({
      data: injected({ id: membershipId, userId, role: input.role, status: "ACTIVE" }),
    });
    return tx.membership.findFirstOrThrow({ where: { id: membershipId }, select: ROW });
  });

  return {
    ok: true,
    value: {
      member: toMember(member as Row),
      // Shown once. For somebody who already had an account this is not their password, and the
      // screen says so rather than printing a credential that does not work.
      temporaryPassword: existing === null ? temporaryPassword : "",
    },
  };
}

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
    tx.membership.findFirst({ where: { id: membershipId }, select: { userId: true } }),
  );
  if (row === null) {
    return { ok: false, code: "NOT_FOUND", params: { resource: "membership" } };
  }

  const temporaryPassword = generateTemporaryPassword();
  await prisma.user.update({
    where: { id: row.userId },
    data: { passwordHash: await hashPassword(temporaryPassword), mustChangePassword: true },
  });

  return { ok: true, value: { temporaryPassword } };
}
