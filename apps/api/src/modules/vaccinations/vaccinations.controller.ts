// CHARTS-DESIGN §5.6 (V): the vaccination record on patient-scoped routes. Read under patients.read (reception included), written under
// visits.write (doctors), so reception is refused at the route when it tries to save.
import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Req, UnprocessableEntityException, UseGuards } from "@nestjs/common";
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, ValidateIf } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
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

function vaccinationRefusal(refused: VaccinationRefusal) {
  const body = refusal(refused.code, refused.params);
  return refused.code === "NOT_FOUND" ? new NotFoundException(body) : new UnprocessableEntityException(body);
}

@Controller("patients/:id/vaccinations")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class VaccinationsController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  @Get()
  @RequirePermission("patients.read")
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
