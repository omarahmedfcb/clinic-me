// CHARTS-DESIGN §6 (T): GET /appointments/:id/trends, doctor-only by `visits.readContent` as the past visit is, refused the same way.
// Its own controller so the clinical one does not grow further; mounted at the same appointment path.
import { ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Req, UseGuards } from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { getAppointmentTrends } from "./visit-trends.ts";

@Controller("appointments/:id")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class VisitTrendsController {
  @Get("trends")
  @RequirePermission("visits.readContent")
  async trends(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    const caller: CallerContext = {
      tenantId: request.authClaims.tenantId,
      actor: actorContext.getOrThrow(),
      role: request.authClaims.role,
      membershipId: request.authClaims.membershipId,
    };
    const result = await getAppointmentTrends(caller, request.authClaims.role, id, new Date());
    if (result.ok) return result.value;
    const body = refusal(result.refusal.code, result.refusal.params);
    if (result.refusal.code === "NOT_PRESENT") throw new ConflictException(body);
    throw new NotFoundException(body);
  }
}
