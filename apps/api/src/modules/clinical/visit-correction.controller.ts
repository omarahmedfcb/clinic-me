// F4's correction screen: whether this caller may correct this visit now, and the one-save correction. Clinical content, so
// read under visits.readContent and written under visits.write; reception is refused at the route.
import { Body, Controller, ConflictException, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post, Req, UnprocessableEntityException, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsObject, IsOptional, IsString, MaxLength, ValidateNested } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal, type RefusalCode } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { correctionStatus, correctVisit, type CorrectionRefusal } from "./visit-correction.ts";
import { NumericValues } from "./visit-draft.dto.ts";

const TEXT_MAX = 20_000;

export class CorrectionChangesDto {
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) complaint?: string;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) medicalHistory?: string;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) examination?: string;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) diagnosis?: string;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) treatmentPlan?: string;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) doctorNotes?: string;
}

export class CorrectVisitDto {
  @IsString() @MaxLength(500) reason!: string;
  @ValidateNested() @Type(() => CorrectionChangesDto) changes!: CorrectionChangesDto;
  @IsObject() sections!: Record<string, Record<string, unknown>>;
  @IsOptional() @IsObject() @NumericValues() vitals?: Record<string, number>;
}

function answer(refused: CorrectionRefusal) {
  const body = refusal(refused.code as RefusalCode, refused.params);
  if (refused.code === "NOT_FOUND") return new NotFoundException(body);
  if (refused.code === "NOT_A_DOCTOR" || refused.code === "NOT_YOUR_VISIT") return new ForbiddenException(body);
  if (refused.code === "NOT_PRESENT" || refused.code === "NOT_COMPLETED") return new ConflictException(body);
  return new UnprocessableEntityException(body);
}

@Controller("appointments/:id/visit/:visitId/correction")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class VisitCorrectionController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  @Get()
  @RequirePermission("visits.readContent")
  async status(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string) {
    const result = await correctionStatus(this.caller(request), appointmentId, visitId, new Date());
    if (result.ok) return result.value;
    throw answer(result.refusal);
  }

  @Post()
  @RequirePermission("visits.write")
  async correct(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string, @Body() body: CorrectVisitDto) {
    const changes = Object.fromEntries(Object.entries(body.changes).filter(([, value]) => value !== undefined)) as Record<string, string>;
    const result = await correctVisit(this.caller(request), appointmentId, visitId, { reason: body.reason, changes, sections: body.sections, vitals: body.vitals }, new Date());
    if (result.ok) return result.value;
    throw answer(result.refusal);
  }
}
