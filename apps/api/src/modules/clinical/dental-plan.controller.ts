// CHARTS-DESIGN §4.6 (D2): the dental plan on its own endpoints and DTO. Tooth, procedure and price are clinical content: read under
// visits.readContent and written under visits.write, so reception is refused at the route and never sees the plan.
import { Body, ConflictException, Controller, Get, Param, ParseUUIDPipe, Post, Req, UnprocessableEntityException, UseGuards } from "@nestjs/common";
import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { clinicalRefusal } from "./clinical.controller.ts";
import { changePlan, getDentalPlan, type PlanRefusal } from "./dental-plan.ts";

export class PlanItemDto {
  @IsString() @Matches(/^([1-4][1-8]|[5-8][1-5])$/)
  tooth!: string;

  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(5) @IsIn(["M", "D", "O", "B", "L"], { each: true })
  surfaces?: string[];

  @IsUUID()
  serviceId!: string;
}

export class PlanReasonDto {
  @IsString() @MaxLength(500)
  reason!: string;
}

export class RepriceDto extends PlanReasonDto {
  @IsInt() @Min(0) @Max(100_000_000)
  priceMinor!: number;
}

function planRefusal(refused: PlanRefusal) {
  const body = refusal(refused.code, refused.params);
  if (refused.code === "TOOTH_NOT_IN_DENTITION" || refused.code === "REASON_REQUIRED") return new UnprocessableEntityException(body);
  if (refused.code === "NO_DENTAL_CHART" || refused.code === "PLAN_ITEM_MOVED_ON" || refused.code === "PLAN_ITEM_NOT_REVERSIBLE") return new ConflictException(body);
  return clinicalRefusal(refused);
}

@Controller("appointments/:id/visit/:visitId/dental-plan")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class DentalPlanController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  @Get()
  @RequirePermission("visits.readContent")
  async list(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string) {
    const result = await getDentalPlan(this.caller(request), appointmentId, visitId, new Date());
    if (result.ok) return result.value;
    throw planRefusal(result.refusal);
  }

  @Post("items")
  @RequirePermission("visits.write")
  async plan(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string, @Body() body: PlanItemDto) {
    const result = await changePlan(this.caller(request), appointmentId, visitId, { kind: "plan", tooth: body.tooth, surfaces: body.surfaces ?? [], serviceId: body.serviceId }, new Date());
    if (result.ok) return result.value;
    throw planRefusal(result.refusal);
  }

  @Post("items/:itemId/done")
  @RequirePermission("visits.write")
  async done(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string, @Param("itemId", ParseUUIDPipe) itemId: string) {
    const result = await changePlan(this.caller(request), appointmentId, visitId, { kind: "done", itemId }, new Date());
    if (result.ok) return result.value;
    throw planRefusal(result.refusal);
  }

  @Post("items/:itemId/cancel")
  @RequirePermission("visits.write")
  async cancel(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string, @Param("itemId", ParseUUIDPipe) itemId: string, @Body() body: PlanReasonDto) {
    const result = await changePlan(this.caller(request), appointmentId, visitId, { kind: "cancel", itemId, reason: body.reason }, new Date());
    if (result.ok) return result.value;
    throw planRefusal(result.refusal);
  }

  @Post("items/:itemId/revert")
  @RequirePermission("visits.write")
  async revert(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string, @Param("itemId", ParseUUIDPipe) itemId: string, @Body() body: PlanReasonDto) {
    const result = await changePlan(this.caller(request), appointmentId, visitId, { kind: "revert", itemId, reason: body.reason }, new Date());
    if (result.ok) return result.value;
    throw planRefusal(result.refusal);
  }

  @Post("items/:itemId/reprice")
  @RequirePermission("visits.write")
  async reprice(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string, @Param("itemId", ParseUUIDPipe) itemId: string, @Body() body: RepriceDto) {
    const result = await changePlan(this.caller(request), appointmentId, visitId, { kind: "reprice", itemId, priceMinor: body.priceMinor, reason: body.reason }, new Date());
    if (result.ok) return result.value;
    throw planRefusal(result.refusal);
  }
}
