// Ruled 2026-11-21: POST /appointments/:id/drugs adds a drug the public list lacks to the clinic's own list, under visits.write like the
// prescription it is written into. Its own controller so the clinical one does not grow; the list is clinic data, read beside the public one.
import { Body, Controller, Param, ParseUUIDPipe, Post, Req, UseGuards } from "@nestjs/common";
import { IsOptional, IsString, MaxLength, MinLength, ValidateIf } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { addClinicDrug } from "./clinic-drugs.ts";

export class AddClinicDrugDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsOptional() @ValidateIf((dto: AddClinicDrugDto) => dto.strength !== null) @IsString() @MaxLength(60) strength!: string | null;
}

@Controller("appointments/:id")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class ClinicDrugsController {
  @Post("drugs")
  @RequirePermission("visits.write")
  async add(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) _appointmentId: string, @Body() body: AddClinicDrugDto) {
    const caller = { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
    return addClinicDrug(caller, { name: body.name, strength: body.strength ?? null });
  }
}
