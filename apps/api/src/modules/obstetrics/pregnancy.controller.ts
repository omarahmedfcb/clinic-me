// CHARTS-DESIGN §11 (R1): the pregnancy record on patient-scoped routes. Clinical content: read under visits.readContent and written
// under visits.write, so reception and a non-practising owner or admin are refused at the route, reading as well as writing.
import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UnprocessableEntityException, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal, type RefusalCode } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { getPregnancyRecord, saveAntenatalEntry, saveEpisodeEntry, type PregnancyResult, type PregnancyRecord } from "./pregnancy-record.ts";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const nullable = (_o: unknown, value: unknown) => value !== null;
const DIPSTICK = ["NEGATIVE", "TRACE", "PLUS_1", "PLUS_2", "PLUS_3", "PLUS_4"];

export class EpisodeEntryDto {
  @IsOptional() @IsUUID() episodeId?: string;
  @IsOptional() @ValidateIf(nullable) @Matches(ISO_DATE) lmp?: string | null;
  @IsIn(["LMP", "ULTRASOUND"]) dating!: "LMP" | "ULTRASOUND";
  @IsOptional() @ValidateIf(nullable) @Matches(ISO_DATE) scanDate?: string | null;
  @IsOptional() @ValidateIf(nullable) @Type(() => Number) @IsInt() @Min(35) @Max(300) scanGestationalDays?: number | null;
  @Type(() => Number) @IsInt() @Min(1) @Max(30) gravida!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(29) para!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(29) abortions!: number;
  @IsOptional() @IsBoolean() closed?: boolean;
  @IsOptional() @ValidateIf(nullable) @IsIn(["LIVE_BIRTH", "STILLBIRTH", "MISCARRIAGE", "ECTOPIC", "TERMINATION"]) outcome?: string | null;
  @IsOptional() @ValidateIf(nullable) @Matches(ISO_DATE) outcomeOn?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsIn(["VAGINAL", "ASSISTED_VAGINAL", "CAESAREAN"]) deliveryMode?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(500) reason?: string | null;
}

export class AntenatalEntryDto {
  @IsUUID() episodeId!: string;
  @IsOptional() @IsUUID() appointmentId?: string;
  @IsOptional() @IsUUID() visitId?: string;
  @IsOptional() @ValidateIf(nullable) @IsNumber({ maxDecimalPlaces: 1 }) @Min(10) @Max(45) fundalHeightCm?: number | null;
  @IsOptional() @ValidateIf(nullable) @IsInt() @Min(60) @Max(220) fetalHeartBpm?: number | null;
  @IsOptional() @IsBoolean() fetalHeartNotHeard?: boolean;
  @IsOptional() @ValidateIf(nullable) @IsIn(["PRESENT", "REDUCED", "ABSENT", "NOT_ASSESSED"]) fetalMovement?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsIn(DIPSTICK) urineProtein?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsIn(DIPSTICK) urineGlucose?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsIn(["NONE", "PLUS_1", "PLUS_2", "PLUS_3"]) oedema?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(500) notes?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(500) reason?: string | null;
}

function answer(result: PregnancyResult<PregnancyRecord>): PregnancyRecord {
  if (result.ok) return result.value;
  const body = refusal(result.refusal.code as RefusalCode, result.refusal.params);
  throw result.refusal.code === "NOT_FOUND" ? new NotFoundException(body) : new UnprocessableEntityException(body);
}

@Controller("patients/:id/pregnancy")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class PregnancyController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  @Get()
  @RequirePermission("visits.readContent")
  async record(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) patientId: string, @Query("appointmentId") appointmentId?: string) {
    const appointment = appointmentId !== undefined && /^[0-9a-f-]{36}$/i.test(appointmentId) ? appointmentId : null;
    return answer(await getPregnancyRecord(this.caller(request), patientId, appointment, new Date()));
  }

  @Post("episodes")
  @RequirePermission("visits.write")
  async episode(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) patientId: string, @Body() body: EpisodeEntryDto) {
    return answer(await saveEpisodeEntry(this.caller(request), patientId, body, new Date()));
  }

  @Post("antenatal")
  @RequirePermission("visits.write")
  async antenatal(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) patientId: string, @Body() body: AntenatalEntryDto) {
    return answer(await saveAntenatalEntry(this.caller(request), patientId, body, new Date()));
  }
}
