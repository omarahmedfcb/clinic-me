import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { getVisitDetail } from "./visits.service.ts";

/**
 * `GET /visits/:id` — one past visit, opened on its own. `PHASE-4.md` Q18.
 *
 * Mapping only; the service is the interface.
 *
 * **The address a visit did not have.** Every other clinical read hangs off an appointment, which
 * was fine while the queue was the only way anyone reached clinical content. `ClinicalSection`
 * rendered history as a list nobody could open because there was nothing to open — this route is
 * that missing address, and the reason the history entries can now be clicked.
 *
 * `visits.readContent` is `DOCTOR`-only, so reception is refused by `PermissionGuard` before the
 * handler runs.
 */
@Controller("visits")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class VisitsController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return {
      tenantId: request.authClaims.tenantId,
      actor: actorContext.getOrThrow(),
      role: request.authClaims.role,
      membershipId: request.authClaims.membershipId,
    };
  }

  @Get(":id")
  @RequirePermission("visits.readContent")
  async detail(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    const result = await getVisitDetail(this.caller(request), id, new Date());
    if (result.ok) return result.value;

    if (result.reason === "NOT_PERMITTED" || result.reason === "NOT_A_DOCTOR") {
      // 403, not 404. The caller is a doctor in this tenant, so the visit's existence is not a
      // secret from them and pretending otherwise would be theatre — what is withheld is the
      // content. The tenant boundary is the one that returns 404, and the tenant-scoped query in
      // the service has already made a cross-tenant id indistinguishable from a missing one.
      throw new ForbiddenException({
        statusCode: 403,
        reason: result.reason,
        message: result.detail,
      });
    }
    throw new NotFoundException(result.detail);
  }
}
