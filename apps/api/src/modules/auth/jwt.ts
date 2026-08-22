import { SignJWT, errors as joseErrors, jwtVerify } from "jose";
import type { MembershipRole } from "../../generated/prisma/client.ts";

export interface AccessTokenClaims {
  sub: string;
  membershipId: string;
  tenantId: string;
  role: MembershipRole;
  /** Computed by the permission matrix -- Checkpoint 3 step (c). Threaded through as a plain
   * value here so JWT mechanics stay decoupled from how permissions are derived. */
  permissions: string[];
}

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
    permissions: claims.permissions,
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
      permissions: payload["permissions"] as string[],
    };
  } catch (err) {
    if (err instanceof joseErrors.JWTExpired) {
      throw new AccessTokenExpiredError("Access token has expired.");
    }
    throw new AccessTokenInvalidError("Access token is invalid.");
  }
}
