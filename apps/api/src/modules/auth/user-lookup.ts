import { randomUUID } from "node:crypto";
import type { MembershipRole } from "../../generated/prisma/client.ts";
import { prisma } from "../../prisma/client.ts";
import { hashPassword, verifyPasswordHash } from "./password.ts";

export interface AuthenticatedUser {
  id: string;
  fullName: string;
  phoneE164: string;
  email: string | null;
  isPlatformAdmin: boolean;
}

export interface ActiveMembership {
  membershipId: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  role: MembershipRole;
}

/**
 * Argon2 hashing is deliberately slow, so "user not found" (fast) and "user found, wrong
 * password" (slow -- a real hash verify) would otherwise be distinguishable by response time,
 * letting an attacker enumerate valid phone numbers/emails without ever guessing a password.
 * verifyCredentials() always performs a real verify() call against SOME hash, computed once and
 * cached here, so the two cases take the same time. The password is thrown away; only the
 * argon2id string shape needs to look real to the verify() call.
 */
let dummyHash: Promise<string> | undefined;
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(randomUUID());
  return dummyHash;
}

/**
 * Verifies a login identifier (phone or email) + password against `users`. Returns null for
 * "no such user", "wrong password", and "user not ACTIVE" alike -- the caller must not
 * distinguish these in any response, or the same enumeration problem the timing-safety above
 * guards against reopens at the response-content layer instead.
 */
export async function verifyCredentials(identifier: string, password: string): Promise<AuthenticatedUser | null> {
  const user = await prisma.user.findFirst({
    where: { OR: [{ phoneE164: identifier }, { email: identifier }] },
  });

  const hashToVerify = user?.passwordHash ?? (await getDummyHash());
  const passwordValid = await verifyPasswordHash(hashToVerify, password);

  if (!user || !passwordValid || user.status !== "ACTIVE") return null;

  return {
    id: user.id,
    fullName: user.fullName,
    phoneE164: user.phoneE164,
    email: user.email,
    isPlatformAdmin: user.isPlatformAdmin,
  };
}

/**
 * Lists the tenants a user can log into -- membership ACTIVE, tenant ACTIVE. This is inherently a
 * cross-tenant query: the whole point is discovering which tenant(s) a user belongs to *before*
 * any tenant is known, which is exactly the operation the tenant-scoping extension's `Membership:
 * "scoped"` classification (tenant-scoped-models.ts) exists to forbid everywhere else. Raw SQL is
 * a deliberate, narrow escape hatch here, not a workaround -- $allOperations never sees this
 * query, so there is nothing to bypass so much as a different, legitimate operation the extension
 * was never meant to cover. It must only ever be called with a userId that has already been
 * authenticated by verifyCredentials() above, never with unverified caller input -- there is no
 * tenant filter to fall back on if that invariant is broken.
 */
export async function listActiveMemberships(userId: string): Promise<ActiveMembership[]> {
  return prisma.$queryRaw<ActiveMembership[]>`
    SELECT
      m.id AS "membershipId",
      m.tenant_id AS "tenantId",
      t.name AS "tenantName",
      t.slug AS "tenantSlug",
      m.role AS "role"
    FROM memberships m
    JOIN tenants t ON t.id = m.tenant_id
    WHERE m.user_id = ${userId}::uuid
      AND m.status = 'ACTIVE'
      AND t.status = 'ACTIVE'
    ORDER BY t.name
  `;
}
