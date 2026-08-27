import { SignJWT, errors as joseErrors, jwtVerify } from "jose";
import type { MembershipRole } from "../../generated/prisma/client.ts";

export interface AccessTokenClaims {
  sub: string;
  membershipId: string;
  tenantId: string;
  role: MembershipRole;
}

/**
 * There is deliberately no `permissions` claim, and that was a decision rather than an omission.
 *
 * Permissions are derived from `role` through the §8 matrix (common/permissions.ts), so putting the
 * derived list in the token would create a second copy of an answer the server can compute in a map
 * lookup -- with its own lifetime, and no way for a reader to tell that a token is describing an
 * older matrix than the one now in force. A permission change would take up to fifteen minutes to
 * take effect and would do so invisibly.
 *
 * The level that settles it is `own` (ARCHITECTURE.md §8). A doctor's access to schedules is
 * own-scoped, and a flat string list cannot say *whose* without encoding the scope into the text --
 * at which point `"schedules:own"` is a two-field record with a colon in it and every consumer
 * becomes a parser. `permissionLevel(role, capability)` returns `full | own | none` as a value, and
 * `@RequirePermission("schedules", "own")` asks for it directly.
 *
 * `GET /auth/me` returns the derived list for the UI to hide controls with. That is a display hint,
 * computed server-side per request, and it authorises nothing.
 */

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const ALGORITHM = "HS256";

function getSecretKey(): Uint8Array {
  const secret = process.env["JWT_SECRET"];
  if (!secret) {
    throw new Error("JWT_SECRET is not set. See .env.example.");
  }
  return new TextEncoder().encode(secret);
}

export class AccessTokenExpiredError extends Error {}
export class AccessTokenInvalidError extends Error {}

export async function issueAccessToken(claims: AccessTokenClaims): Promise<string> {
  return new SignJWT({
    membershipId: claims.membershipId,
    tenantId: claims.tenantId,
    role: claims.role,
  })
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(getSecretKey());
}

/**
 * Verifies signature, expiry, and algorithm (pinned to HS256 -- jose refuses to verify against
 * any other `alg`, closing the classic "attacker sets alg: none" class of JWT vulnerability by
 * construction rather than by remembering to check it here).
 */
export async function verifyAccessToken(token: string): Promise<AccessTokenClaims> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), { algorithms: [ALGORITHM] });
    return {
      sub: payload.sub as string,
      membershipId: payload["membershipId"] as string,
      tenantId: payload["tenantId"] as string,
      role: payload["role"] as MembershipRole,
    };
  } catch (err) {
    if (err instanceof joseErrors.JWTExpired) {
      throw new AccessTokenExpiredError("Access token has expired.");
    }
    throw new AccessTokenInvalidError("Access token is invalid.");
  }
}
