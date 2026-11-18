// CHARTS-DESIGN §5.6 (V), amended 2026-11-18 by §11.0: clinical content, read under visits.readContent and written under visits.write, only
// by a doctor (or admin or owner through their doctor record) assigned PAEDIATRICS. Reception sees no clinical record, this one included.
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from "@nestjs/common";
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, ValidateIf } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { recordError } from "../records/record-http.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { getVaccinationRecord, saveVaccinationEntry, type VaccinationRefusal } from "./vaccinations.ts";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export class VaccinationEntryDto {
  @IsString() @MaxLength(80)
  doseKey!: string;

  @IsOptional() @IsString() @MaxLength(120)
  vaccineName?: string;

  @IsOptional() @ValidateIf((_o, v) => v !== null) @Matches(ISO_DATE)
  dueOn?: string | null;

  @IsBoolean()
  given!: boolean;

  @IsOptional() @ValidateIf((_o, v) => v !== null) @Matches(ISO_DATE)
  givenOn?: string | null;

  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsIn(["THIS_CLINIC", "MOH_OFFICE", "ELSEWHERE"])
  givenAt?: "THIS_CLINIC" | "MOH_OFFICE" | "ELSEWHERE" | null;

  @IsOptional() @ValidateIf((_o, v) => v !== null) @Matches(ISO_DATE)
  nextDoseOn?: string | null;

  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(500)
  reason?: string | null;
}

const vaccinationRefusal = (refused: VaccinationRefusal) => recordError(refused.code, refused.params);

@Controller("patients/:id/vaccinations")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class VaccinationsController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  @Get()
  @RequirePermission("visits.readContent")
  async record(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) patientId: string) {
    const result = await getVaccinationRecord(this.caller(request), patientId, new Date());
    if (result.ok) return result.value;
    throw vaccinationRefusal(result.refusal);
  }

  @Post("entries")
  @RequirePermission("visits.write")
  async save(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) patientId: string, @Body() body: VaccinationEntryDto) {
    const result = await saveVaccinationEntry(this.caller(request), patientId, body, new Date());
    if (result.ok) return result.value;
    throw vaccinationRefusal(result.refusal);
  }
}
