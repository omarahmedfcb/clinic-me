import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { type Capability, hasAnyAccess } from "./permissions.ts";
import { PERMISSION_METADATA_KEY } from "./require-permission.decorator.ts";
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

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Capability | undefined>(PERMISSION_METADATA_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!hasAnyAccess(request.authClaims.role, required)) {
      throw new ForbiddenException(`Missing permission: ${required}`);
    }

    return true;
  }
}
