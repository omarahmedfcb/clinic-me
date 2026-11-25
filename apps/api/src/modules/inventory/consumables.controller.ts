// INVENTORY-DESIGN §5: the visit's «المستلزمات», beside the doctor's other visit endpoints and under visits.write; reception, holding
// no visits.write, never reaches a visit's consumables.
import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Req, UseGuards } from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { clinicalRefusal } from "../clinical/clinical.controller.ts";
import { ConsumablesDto } from "./inventory.dto.ts";
import { getConsumables, setConsumables } from "./visit-consumables.ts";

@Controller("appointments/:id")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class ConsumablesController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  @Get("visit/:visitId/consumables") @RequirePermission("visits.write")
  async list(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string) {
    const result = await getConsumables(this.caller(request), appointmentId, visitId, new Date());
    if (result.ok) return result.value;
    throw clinicalRefusal(result.refusal);
  }

  @Put("visit/:visitId/consumables") @RequirePermission("visits.write")
  async save(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string,
    @Body() body: ConsumablesDto) {
    const result = await setConsumables(this.caller(request), appointmentId, visitId, body.lines, new Date());
    if (result.ok) return result.value;
    throw clinicalRefusal(result.refusal);
  }
}
