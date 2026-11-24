import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { grantableFor, overridesFor } from "./capability-grants.ts";
import { permissionLevel, practisingLevel } from "./permissions.ts";
import { practisingDoctorId } from "./practising-doctor.ts";
import { PERMISSION_METADATA_KEY, type RequiredPermission } from "./require-permission.decorator.ts";
import type { AuthenticatedRequest } from "./auth.guard.ts";

/**
 * Enforces the §8 permission matrix (permissions.ts) against `@RequirePermission()`. A route with
 * no `@RequirePermission()` decorator has nothing to enforce and is allowed through -- absence of
 * the decorator is not a default-deny; it means this guard has no opinion, same as a route with
 * no guard applied at all.
 *
 * Must run after AuthGuard (reads request.authClaims.role, which AuthGuard sets).
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<RequiredPermission | undefined>(PERMISSION_METADATA_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const claims = request.authClaims;
    const refuse = () => new ForbiddenException(`Missing permission: ${required.capability} (${required.level})`);
    // "full" satisfies a route asking for "own"; "own" does not satisfy one asking for "full".
    const satisfies = (granted: string) => granted === "full" || (granted === "own" && required.level === "own");

    // ATTENDANCE-DESIGN §7: a whitelisted per-membership override decides first, read fresh, so a revocation holds from the next request.
    if (grantableFor(claims.role, required.capability) !== undefined) {
      const effect = (await overridesFor(claims.sub, claims.membershipId)).get(required.capability);
      if (effect === "REVOKE") throw refuse();
      if (effect === "GRANT") return true;
    }

    // Derived here, per request, from the role in the token -- never read from a claim.
    if (satisfies(permissionLevel(claims.role, required.capability))) return true;

    // Release D: an ADMIN or OWNER with an active doctor record holds the doctor's grants, decided from the database now.
    // A support session never does: it acts as the approving admin, not as whoever that admin may also be.
    if (claims.supportSessionId !== undefined || !satisfies(practisingLevel(claims.role, required.capability))) throw refuse();
    if ((await practisingDoctorId(claims.sub, claims.membershipId)) === null) throw refuse();
    return true;
  }
}
