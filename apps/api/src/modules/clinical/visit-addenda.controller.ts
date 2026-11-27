// Ruled 2026-11-26: a completed visit's addenda, read under visits.readContent and added under visits.write; reception is refused at the
// route, and a body that is blank or longer than 5,000 characters never reaches the service.
import { Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post, Req, UseGuards } from "@nestjs/common";
import { IsString, Matches, MaxLength } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal, type RefusalCode, type RefusalParams } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { addAddendum, listAddenda } from "./visit-addenda.ts";

export class AddAddendumDto {
  @IsString() @Matches(/\S/) @MaxLength(5000) body!: string;
}

function answer(refused: { code: string; params: RefusalParams }) {
  const body = refusal(refused.code as RefusalCode, refused.params);
  if (refused.code === "NOT_FOUND") return new NotFoundException(body);
  if (refused.code === "NOT_A_DOCTOR") return new ForbiddenException(body);
  return new ConflictException(body);
}

@Controller("appointments/:id/visit/:visitId/addenda")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class VisitAddendaController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  @Get()
  @RequirePermission("visits.readContent")
  async list(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string) {
    const result = await listAddenda(this.caller(request), appointmentId, visitId, new Date());
    if (result.ok) return result.value;
    throw answer(result.refusal);
  }

  @Post()
  @RequirePermission("visits.write")
  async add(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string, @Body() body: AddAddendumDto) {
    const result = await addAddendum(this.caller(request), appointmentId, visitId, body.body, new Date());
    if (result.ok) return result.value;
    throw answer(result.refusal);
  }
}
