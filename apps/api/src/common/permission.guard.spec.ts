import type { ExecutionContext } from "@nestjs/common";
import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { AuthenticatedRequest } from "./auth.guard.ts";
import { PermissionGuard } from "./permission.guard.ts";
import { practisingDoctorId } from "./practising-doctor.ts";

jest.mock("./practising-doctor.ts", () => ({ practisingDoctorId: jest.fn() }));
const lookup = practisingDoctorId as jest.MockedFunction<typeof practisingDoctorId>;

function fakeContext(role: "OWNER" | "ADMIN" | "DOCTOR" | "RECEPTIONIST", supportSessionId?: string): ExecutionContext {
  const request: Partial<AuthenticatedRequest> = {
    authClaims: { sub: "user-1", membershipId: "m-1", tenantId: "t-1", role, ...(supportSessionId === undefined ? {} : { supportSessionId }) },
  };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;
}

/**
 * The decorator now carries a level as well as a capability, because §8 has three levels and the
 * middle one is real. `guardRequiring("schedules", "own")` is what `@RequirePermission("schedules",
 * "own")` produces.
 */
function guardRequiring(capability: string | undefined, level: "full" | "own" = "own"): PermissionGuard {
  const required = capability === undefined ? undefined : { capability, level };
  const reflector = { getAllAndOverride: () => required } as unknown as Reflector;
  return new PermissionGuard(reflector);
}

beforeEach(() => lookup.mockReset());

describe("PermissionGuard", () => {
  test("allows the request through when no @RequirePermission() is present", async () => {
    await expect(guardRequiring(undefined).canActivate(fakeContext("RECEPTIONIST"))).resolves.toBe(true);
  });

  test("allows a role with full access to the required capability", async () => {
    await expect(guardRequiring("patients.write").canActivate(fakeContext("RECEPTIONIST"))).resolves.toBe(true);
  });

  test("allows a role with own-level access to a route that asks for own", async () => {
    await expect(guardRequiring("doctorSchedules.manage", "own").canActivate(fakeContext("DOCTOR"))).resolves.toBe(true);
  });

  test("full satisfies a route that asks for own", async () => {
    // The ordering that makes the two levels a hierarchy rather than two unrelated flags.
    await expect(guardRequiring("doctorSchedules.manage", "own").canActivate(fakeContext("OWNER"))).resolves.toBe(true);
  });

  test("OWN DOES NOT satisfy a route that asks for full", async () => {
    // The asymmetry, and the reason the level is on the decorator at all. A doctor may manage her
    // own schedule; a route that edits anyone's must not accept her on the strength of that.
    await expect(guardRequiring("doctorSchedules.manage", "full").canActivate(fakeContext("DOCTOR"))).rejects.toThrow(ForbiddenException);
  });

  test("denies a role with no access to the required capability", async () => {
    await expect(guardRequiring("visits.write").canActivate(fakeContext("RECEPTIONIST"))).rejects.toThrow(ForbiddenException);
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe("PermissionGuard, release D: an ADMIN or OWNER who is also a doctor", () => {
  test("an admin with an active doctor record holds the clinical capabilities", async () => {
    lookup.mockResolvedValue("doctor-1");
    await expect(guardRequiring("visits.readContent", "full").canActivate(fakeContext("ADMIN"))).resolves.toBe(true);
    expect(lookup).toHaveBeenCalledWith("user-1", "m-1");
  });

  test("an admin without one is refused clinical content, as before", async () => {
    lookup.mockResolvedValue(null);
    await expect(guardRequiring("visits.readContent", "full").canActivate(fakeContext("ADMIN"))).rejects.toThrow(ForbiddenException);
  });

  test("a support session never gains a doctor's capabilities, and the record is not even asked", async () => {
    lookup.mockResolvedValue("doctor-1");
    await expect(guardRequiring("visits.readContent", "full").canActivate(fakeContext("ADMIN", "session-1"))).rejects.toThrow(ForbiddenException);
    expect(lookup).not.toHaveBeenCalled();
  });

  test("an owner who practises books at own level (ruled 2026-11-19), never full; one who does not, not at all", async () => {
    lookup.mockResolvedValue("doctor-1");
    await expect(guardRequiring("appointments.write", "own").canActivate(fakeContext("OWNER"))).resolves.toBe(true);
    await expect(guardRequiring("appointments.write", "full").canActivate(fakeContext("OWNER"))).rejects.toThrow(ForbiddenException);
    lookup.mockResolvedValue(null);
    await expect(guardRequiring("appointments.write").canActivate(fakeContext("OWNER"))).rejects.toThrow(ForbiddenException);
  });

  test("the owner's grants from the record are own-level, never full", async () => {
    lookup.mockResolvedValue("doctor-1");
    await expect(guardRequiring("payments.record", "own").canActivate(fakeContext("OWNER"))).resolves.toBe(true);
    await expect(guardRequiring("payments.record", "full").canActivate(fakeContext("OWNER"))).rejects.toThrow(ForbiddenException);
  });
});
