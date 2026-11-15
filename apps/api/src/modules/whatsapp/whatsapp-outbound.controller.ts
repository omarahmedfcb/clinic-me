// HOME-DESIGN Q1: the home screen's failed-message count. `appointments.read`, the desk's capability, as the handoff bell beside it.
import { Controller, Get, Req, UseGuards } from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { countFailedToday } from "./failed-today.ts";

@Controller("whatsapp/outbound")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class WhatsAppOutboundController {
  @Get("failed-today")
  @RequirePermission("appointments.read")
  async failedToday(@Req() request: AuthenticatedRequest) {
    return countFailedToday(request.authClaims.tenantId, actorContext.getOrThrow(), new Date());
  }
}
