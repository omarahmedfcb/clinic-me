// CHARTS-DESIGN §12 (R2): the eye record on patient-scoped routes. Clinical content: read under visits.readContent and written under
// visits.write, so reception and a non-practising owner or admin are refused at the route, reading as well as writing.
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsIn, IsNumber, IsOptional, IsString, IsUUID, MaxLength, ValidateIf, ValidateNested } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { recordError } from "../records/record-http.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { VISUAL_ACUITY } from "./eye-exam.ts";
import { getEyeRecord, saveEyeEntry, type EyeRecord, type EyeResult } from "./eye-record.ts";

const nullable = (_o: unknown, value: unknown) => value !== null;

export class EyeSideDto {
  @IsOptional() @ValidateIf(nullable) @IsIn([...VISUAL_ACUITY]) vaUnaided: string | null = null;
  @IsOptional() @ValidateIf(nullable) @IsIn([...VISUAL_ACUITY]) vaCorrected: string | null = null;
  @IsOptional() @ValidateIf(nullable) @IsIn([...VISUAL_ACUITY]) vaPinhole: string | null = null;
  // Numbers only here: ranges and steps are eye-exam.ts's, so a value out of range is refused with the range it must fall in.
  @IsOptional() @ValidateIf(nullable) @IsNumber() iop: number | null = null;
  @IsOptional() @ValidateIf(nullable) @IsNumber() sphere: number | null = null;
  @IsOptional() @ValidateIf(nullable) @IsNumber() cylinder: number | null = null;
  @IsOptional() @ValidateIf(nullable) @IsNumber() axis: number | null = null;
  @IsOptional() @ValidateIf(nullable) @IsNumber() add: number | null = null;
}

export class EyeEntryDto {
  @IsOptional() @IsUUID() appointmentId?: string;
  @IsOptional() @IsUUID() visitId?: string;
  @ValidateNested() @Type(() => EyeSideDto) od!: EyeSideDto;
  @ValidateNested() @Type(() => EyeSideDto) os!: EyeSideDto;
  @IsOptional() @ValidateIf(nullable) @IsNumber() pd: number | null = null;
  @IsOptional() @ValidateIf(nullable) @IsNumber() nearPd: number | null = null;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(500) reason?: string | null;
}

function answer(result: EyeResult<EyeRecord>): EyeRecord {
  if (result.ok) return result.value;
  throw recordError(result.refusal.code, result.refusal.params);
}

@Controller("patients/:id/eyes")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class EyeController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  @Get()
  @RequirePermission("visits.readContent")
  async record(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) patientId: string, @Query("appointmentId") appointmentId?: string) {
    const appointment = appointmentId !== undefined && /^[0-9a-f-]{36}$/i.test(appointmentId) ? appointmentId : null;
    return answer(await getEyeRecord(this.caller(request), patientId, appointment, new Date()));
  }

  @Post()
  @RequirePermission("visits.write")
  async save(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) patientId: string, @Body() body: EyeEntryDto) {
    return answer(await saveEyeEntry(this.caller(request), patientId, body, new Date()));
  }
}
