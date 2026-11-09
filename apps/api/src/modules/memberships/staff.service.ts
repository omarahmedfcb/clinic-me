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
import { pickHumanSupport, pinSoleReceptionist } from "./human-support.ts";

export interface StaffCaller {
  tenantId: string;
  actor: ActorContext;
}

export type StaffRefusalReason =
  | "NOT_FOUND"
  | "ALREADY_A_MEMBER"
  | "INVALID_PHONE"
  | "LAST_ADMIN"
  | "SELF_SUSPEND"
  | "DUPLICATE_PHONE"
  | "NOT_EDITABLE_HERE"
  | "OWNER_ROLE_FIXED"
  | "SELF_ROLE_CHANGE"
  | "PHONE_SHARED"
  | "NOT_A_RECEPTIONIST"
  | "MEMBERSHIP_CANNOT_PRACTISE";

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
  /** False for the bot (AI_AGENT): it signs in with its credential, never a password. */
  canResetPassword: boolean;
  /** Set when this membership carries a doctor record: a doctor, or a practising admin or owner. */
  doctorId: string | null;
  /** Whether a photo is stored. The bytes come from the route, never a URL — see photo-key.ts. */
  hasPhoto: boolean;
  /** True for the one receptionist patients are sent to when they ask for a person on WhatsApp. */
  isHumanSupport: boolean;
}

export const ROW = {
  id: true,
  role: true,
  status: true,
  user: {
    select: {
      id: true,
      fullName: true,
      phoneE164: true,
      lastLoginAt: true,
      mustChangePassword: true,
      photoStorageKey: true,
    },
  },
  doctor: { select: { id: true } },
} as const;

export type Row = {
  id: string;
  role: MembershipRole;
  status: string;
  user: {
    id: string;
    fullName: string;
    phoneE164: string;
    lastLoginAt: Date | null;
    mustChangePassword: boolean;
    photoStorageKey: string | null;
  };
  doctor: { id: string } | null;
};

export const toMember = (row: Row, humanSupportMembershipId: string | null = null): StaffMember => ({
  membershipId: row.id,
  userId: row.user.id,
  fullName: row.user.fullName,
  phoneE164: row.user.phoneE164,
  role: row.role,
  status: row.status,
  lastLoginAt: row.user.lastLoginAt?.toISOString() ?? null,
  mustChangePassword: row.user.mustChangePassword,
  canResetPassword: row.role !== "AI_AGENT",
  doctorId: row.doctor?.id ?? null,
  hasPhoto: row.user.photoStorageKey !== null,
  isHumanSupport: humanSupportMembershipId !== null && row.id === humanSupportMembershipId,
});

/** Everyone with a membership here, suspended accounts included: the screen has to reactivate one. */
export async function listStaff(caller: StaffCaller): Promise<StaffMember[]> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const rows = (await tx.membership.findMany({ select: ROW, orderBy: { createdAt: "asc" } })) as Row[];
    const tenant = await tx.tenant.findUniqueOrThrow({
      where: { id: caller.tenantId },
      select: { humanSupportMembershipId: true },
    });
    // The same rule the bot applies (human-support.ts), so the badge on a row is exactly who a patient
    // would be sent to right now -- including the "only receptionist" default nobody has chosen.
    const support = pickHumanSupport(
      tenant.humanSupportMembershipId,
      rows.filter((row) => row.role === "RECEPTIONIST" && row.status === "ACTIVE").map((row) => ({ membershipId: row.id })),
    );
    return rows.map((row) => toMember(row, support?.membershipId ?? null));
  });
}

/**
 * Chooses the receptionist patients are sent to when they ask for a person on WhatsApp.
 *
 * Only an ACTIVE receptionist of this clinic qualifies. A doctor or an admin is refused, and so is a
 * suspended account: the number would be given to patients and nobody would be answering it. A
 * membership of another clinic is `NOT_FOUND`, never a 403 (CLAUDE.md).
 */
export async function setHumanSupport(caller: StaffCaller, membershipId: string): Promise<StaffResult<StaffMember>> {
  return withTenant(caller.tenantId, caller.actor, async (tx): Promise<StaffResult<StaffMember>> => {
    const row = await tx.membership.findFirst({ where: { id: membershipId }, select: ROW });
    if (row === null) return { ok: false, code: "NOT_FOUND", params: { resource: "membership" } };
    if (row.role !== "RECEPTIONIST" || row.status !== "ACTIVE") {
      return { ok: false, code: "NOT_A_RECEPTIONIST", params: { name: row.user.fullName } };
    }
    await tx.tenant.update({ where: { id: caller.tenantId }, data: { humanSupportMembershipId: membershipId } });
    return { ok: true, value: toMember(row as Row, membershipId) };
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
    // A clinic that has been relying on its only receptionist keeps them as human support when a
    // colleague joins (human-support.ts).
    if (input.role === "RECEPTIONIST") await pinSoleReceptionist(tx, caller.tenantId);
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
