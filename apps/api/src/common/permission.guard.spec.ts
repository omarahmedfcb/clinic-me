import type { ExecutionContext } from "@nestjs/common";
import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { AuthenticatedRequest } from "./auth.guard.ts";
import { PermissionGuard } from "./permission.guard.ts";

function fakeContext(role: "OWNER" | "ADMIN" | "DOCTOR" | "RECEPTIONIST"): ExecutionContext {
  const request: Partial<AuthenticatedRequest> = {
    authClaims: { sub: "user-1", membershipId: "m-1", tenantId: "t-1", role, permissions: [] },
  };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;
}

function guardWithRequiredCapability(capability: string | undefined): PermissionGuard {
  const reflector = { getAllAndOverride: () => capability } as unknown as Reflector;
  return new PermissionGuard(reflector);
}

describe("PermissionGuard", () => {
  test("allows the request through when no @RequirePermission() is present", () => {
    const guard = guardWithRequiredCapability(undefined);
    expect(guard.canActivate(fakeContext("RECEPTIONIST"))).toBe(true);
  });

  test("allows a role with full access to the required capability", () => {
    const guard = guardWithRequiredCapability("patients.write");
    expect(guard.canActivate(fakeContext("RECEPTIONIST"))).toBe(true);
  });

  test("allows a role with own-level access to the required capability", () => {
    const guard = guardWithRequiredCapability("doctorSchedules.manage");
    expect(guard.canActivate(fakeContext("DOCTOR"))).toBe(true);
  });

  test("denies a role with no access to the required capability", () => {
    const guard = guardWithRequiredCapability("visits.write");
    expect(() => guard.canActivate(fakeContext("RECEPTIONIST"))).toThrow(ForbiddenException);
  });
});
